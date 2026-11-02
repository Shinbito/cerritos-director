import {runTests} from './tests.mjs';
import {runLiveTests} from './tests_vivo.mjs';
console.log((runTests()+await runLiveTests())+' comprobaciones correctas');
