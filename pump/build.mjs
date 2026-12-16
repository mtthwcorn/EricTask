import {readFile, writeFile, mkdir, rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {zip} from './zip.mjs';

const root = new URL('../', import.meta.url);
const out = new URL('dist/pump/', root);
await rm(out, {recursive:true, force:true});
await mkdir(out, {recursive:true});
const hash = createHash('sha256');
const files = ['index.html','style.css','app.mjs','button-link.mjs','setup.html','ble.mjs'];
for (const name of files) {
  let contents = await readFile(new URL(name === 'ble.mjs' ? 'game/ble.mjs' : `pump/${name}`, root), 'utf8');
  if (name === 'button-link.mjs') contents = contents.replace("'../game/ble.mjs'", "'./ble.mjs'");
  hash.update(contents);
  await writeFile(new URL(name, out), contents);
}

const firmware = ['pump_ble.ino','PumpControl.h','ButtonControl.h'].map(file => [`firmware/pump_ble/${file}`, file]);
const archive = zip(await Promise.all([...firmware, ['firmware/README.md', 'README.md']].map(
  async ([source, file]) => ({name: `pump_ble/${file}`, bytes: await readFile(new URL(source, root))}))));
await writeFile(new URL('pump-button-firmware.zip',out),archive);
hash.update(archive);
files.push('pump-button-firmware.zip');
const version = hash.digest('hex').slice(0,12);
await writeFile(new URL('sw.js',out), `const CACHE='eric-button-${version}';
const FILES=${JSON.stringify(['./',...files.map(f=>'./'+f)])};
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('eric-button-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const url=new URL(e.request.url);
if(e.request.method!=='GET'||url.origin!==self.location.origin||!url.pathname.startsWith(new URL('./',self.location).pathname))return;
e.respondWith(fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put(e.request,copy)));}return r;}).catch(async()=>await caches.match(e.request)||(e.request.mode==='navigate'?await caches.match('./index.html'):Response.error())));});
`);
console.log('Built juice button at /pump/ with firmware download and offline support.');
