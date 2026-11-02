import {createRequire} from 'node:module';
import {navegadorInstalado} from './diseno.mjs';
export async function abrirNavegadorQA() {
 let puppeteer;
 try {puppeteer=createRequire(new URL('./qa/package.json',import.meta.url))('puppeteer');}
 catch {throw Error('Instala el navegador de QA: npm install --prefix apps/lanzador/qa');}
 const browser=await puppeteer.launch({headless:true,executablePath:process.env.CERRITOS_CHROME||puppeteer.executablePath()||navegadorInstalado(),args:['--disable-gpu']});
 return browser;
}
