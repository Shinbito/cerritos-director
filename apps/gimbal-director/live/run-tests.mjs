import {runTests} from './tests.mjs';
import {runLiveTests} from './tests_vivo.mjs';
import {runSecondTests} from './tests_vivo_2.mjs';
import {runThirdTests} from './tests_vivo_3.mjs';
console.log((runTests()+await runLiveTests()+await runSecondTests()+await runThirdTests())+' comprobaciones correctas');
