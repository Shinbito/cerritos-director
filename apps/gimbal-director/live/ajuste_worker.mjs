// Hilo para el ajuste de la calibracion automatica (barrido_gimbal.mjs -> ajustarEnHilo).
import {parentPort,workerData} from 'node:worker_threads';
import {ajustarConVistas} from './lineas_cancha.mjs';
parentPort.postMessage(ajustarConVistas(workerData.modelo0,workerData.vistas,workerData.opciones));
