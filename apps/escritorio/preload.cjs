// Puente mínimo para la interfaz: la ruta en disco de un archivo elegido o arrastrado (editor con línea de tiempo).
// Así un video de varios GB se usa en su lugar, sin copiarlo por HTTP. No expone nada más de Node ni de Electron.
'use strict';
const {contextBridge,webUtils}=require('electron');
contextBridge.exposeInMainWorld('cerritosEscritorio',{ruta:archivo=>{try{return webUtils.getPathForFile(archivo)||null;}catch{return null;}}});
