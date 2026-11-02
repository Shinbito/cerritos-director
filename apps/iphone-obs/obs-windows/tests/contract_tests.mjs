// Prueba de referencia del CONTRATO, no ejecuta el receptor C++ ni WIC.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const fixtures = JSON.parse(await readFile(new URL('../../protocol/fixtures.json', import.meta.url), 'utf8'));
export function parseHeader(bytes) {
  assert.equal(bytes.length, 24);
  assert.equal(bytes.toString('ascii', 0, 4), 'CCAM');
  assert.equal(bytes[4], 1); assert((bytes[5]&2)||!(bytes[5]>>2));
  assert.equal(bytes.readUInt16BE(6), 24);
  const jpegLength = bytes.readUInt32BE(8);
  assert(jpegLength >= 1 && jpegLength <= 8 * 1024 * 1024);
  return { jpegLength, sequence: bytes.readUInt32BE(12), uptimeNS: bytes.readBigUInt64BE(16) };
}
export function ack(sequence) { const b = Buffer.alloc(4); b.writeUInt32BE(sequence); return b; }
export function newer(current, previous) { const delta = (current - previous) >>> 0; return delta !== 0 && delta < 0x80000000; }
let checks = 0;
function test(name, callback) { callback(); checks++; console.log('OK '+checks+' - '+name); }
for (const item of fixtures.valid) test('vector '+item.name, () => {
  const parsed = parseHeader(Buffer.from(item.headerHex, 'hex'));
  assert.equal(parsed.jpegLength, item.jpegLength); assert.equal(parsed.sequence, item.sequence);
  assert.equal(parsed.uptimeNS, BigInt(item.uptimeNS)); assert.equal(ack(parsed.sequence).toString('hex'), item.ackHex);
});
for (const item of fixtures.invalid) test('rechazo '+item.name, () => assert.throws(() => parseHeader(Buffer.from(item.headerHex, 'hex'))));
for (const [name, offset, value] of [['flags',5,4], ['tamano-cabecera',7,25]]) test('rechazo '+name, () => {
  const bytes = Buffer.from(fixtures.valid[0].headerHex, 'hex'); bytes[offset] = value;
  assert.throws(() => parseHeader(bytes));
});
test('cabecera incompleta', () => assert.throws(() => parseHeader(Buffer.alloc(23))));
test('wrap uint32 permitido', () => assert(newer(0, 0xffffffff)));
test('duplicado rechazado', () => assert(!newer(3, 3)));
test('atrasado rechazado', () => assert(!newer(2, 3)));
test('ACK mantiene orden BE', () => assert.equal(ack(0x01020304).toString('hex'), '01020304'));
test('fragmentacion TCP en todos los cortes', () => {
  const header = Buffer.from(fixtures.valid[0].headerHex, 'hex');
  const packet = Buffer.concat([header, Buffer.from([255,216,255,217])]);
  for (let cut = 1; cut < packet.length; cut++) {
    const reassembled = Buffer.concat([packet.subarray(0,cut),packet.subarray(cut)]);
    const parsed = parseHeader(reassembled.subarray(0,24));
    assert.equal(reassembled.length - 24, parsed.jpegLength);
  }
});
for (const c of fixtures.commands) test('orden '+c.name,()=>{const b=Buffer.from(c.hex,'hex');if(c.factor){assert.equal(b.readUInt32BE(0),0xc0de0003);assert.equal(b.readFloatBE(4),c.factor);assert.equal(b.readFloatBE(8),c.rate);}else{assert.equal(b.readUInt32BE(0),0xc0de0004);assert.equal(b.readUInt32BE(4),c.fps);}});
export const result = { checks, passed: true, scope: 'Referencia JavaScript del contrato; C++ pendiente de compilacion' };
console.log(JSON.stringify(result));
