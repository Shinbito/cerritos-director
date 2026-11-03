import {runTests} from './tests.mjs';
import {runLiveTests} from './tests_vivo.mjs';
import {runSecondTests} from './tests_vivo_2.mjs';
import {runThirdTests} from './tests_vivo_3.mjs';
import {runCamaraFijaTests} from './tests_camara_fija.mjs';
import {runPruebaVideoTests} from './prueba_video/tests_prueba_video.mjs';
console.log((runTests()+await runLiveTests()+await runSecondTests()+await runThirdTests()+await runCamaraFijaTests()+await runPruebaVideoTests())+' comprobaciones correctas');
