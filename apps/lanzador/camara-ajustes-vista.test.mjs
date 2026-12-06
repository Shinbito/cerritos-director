// Cuentas del menú de ajustes de la cámara nativa.
import test from 'node:test';
import assert from 'node:assert/strict';
import {gbPorHora,mbpsAuto} from './camara-ajustes-vista.mjs';
test('tasa automática igual que el puente (H.264 15/20 Mbps, HEVC 60 %)',()=>{
 assert.equal(mbpsAuto({fps:30,codec:'h264',resolucion:'1920x1080'}),15);
 assert.equal(mbpsAuto({fps:60,codec:'h264',resolucion:'1920x1080'}),20);
 assert.equal(mbpsAuto({fps:50,codec:'hevc',resolucion:'1920x1080'}),12);
 assert.equal(mbpsAuto({fps:30,codec:'h264',resolucion:'1280x720'}),7);
});
test('disco por hora',()=>{assert.equal(gbPorHora(15),6.8);assert.equal(gbPorHora(20),9);});
