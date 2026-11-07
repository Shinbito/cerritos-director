// Pedido del usuario (02-11-2026): la ventana Cerritos NO tiene pestaña Gimbal; el control manual queda en TOKQI.
// El seguimiento automático sí debe seguir arrancando (cerritos.mjs lanza prueba_gimbal.mjs sin ventana).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const leer = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');

test('la barra de vistas de la cabina no tiene pestaña Gimbal', () => {
  const html = leer('./director.html');
  const nav = html.match(/<nav aria-label="Vistas de la cabina">([\s\S]*?)<\/nav>/);
  assert.ok(nav, 'falta la barra de vistas');
  const botones = [...nav[1].matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map(m => m[1].replace(/<[^>]+>/g, '').trim());
  assert.ok(botones.includes('Director') && botones.includes('YouTube'), 'faltan las vistas base: ' + botones.join(', '));
  assert.ok(!botones.some(b => /gimbal/i.test(b)), 'hay una pestaña Gimbal: ' + botones.join(', '));
  assert.ok(!/id="verGimbal"/.test(html), 'quedó el botón verGimbal');
});

test('el seguimiento del gimbal sigue arrancando sin ventana', () => {
  const src = leer('./cerritos.mjs');
  assert.match(src, /function lanzarGimbal\(/);
  assert.match(src, /prueba_gimbal\.mjs/);
});
