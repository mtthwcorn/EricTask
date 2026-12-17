// Checks that catch common mistakes before anything is published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

const read = (f) => readFile(new URL(`../${f}`, import.meta.url), 'utf8');
const sw = await read('sw.js');
const files = [...sw.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('every file listed in sw.js exists (otherwise offline install fails)', async () => {
  for (const f of files.filter((f) => f !== './')) await access(new URL(`../${f}`, import.meta.url));
});

test('every script, stylesheet, manifest and icon the page uses is cached for offline', async () => {
  const html = await read('index.html');
  const refs = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => './' + m[1].replace(/^\.\//, ''));
  for (const r of refs) assert.ok(files.includes(r), `${r} is used by index.html but missing from FILES in sw.js`);
  for (const f of ['./ble.mjs', './rewards.mjs']) assert.ok(files.includes(f), `${f} missing from FILES in sw.js`);
});

test('CACHE_VERSION in sw.js matches appVersion in config.js', async () => {
  const config = await read('config.js');
  const cacheVersion = sw.match(/const CACHE_VERSION = 'v([^']+)'/)[1];
  const appVersion = config.match(/appVersion: '([^']+)'/)[1];
  assert.equal(cacheVersion, appVersion, 'bump both together');
});

test('every element task.js looks up exists in index.html', async () => {
  const [html, js] = await Promise.all([read('index.html'), read('task.js')]);
  for (const [, id] of js.matchAll(/\$\('([^']+)'\)/g)) assert.ok(html.includes(`id="${id}"`), `#${id} is used by task.js but missing from index.html`);
});

test('every training level in config.js is well-formed', async () => {
  const { runInNewContext } = await import('node:vm');
  const CONFIG = runInNewContext((await read('config.js')) + '\nCONFIG');
  assert.ok(CONFIG.levels.length >= 1);
  for (const [i, lv] of CONFIG.levels.entries()) {
    const at = `level ${i + 1} (${lv.name})`;
    assert.ok(lv.name, `${at}: needs a name`);
    assert.ok(['touchAnywhere', 'lateralTouch'].includes(lv.taskMode), `${at}: taskMode`);
    assert.ok(['none', 'quick', 'any'].includes(lv.releaseMode), `${at}: releaseMode`);
    if (lv.taskMode === 'lateralTouch') assert.ok(['left', 'right', 'blocked', 'random'].includes(lv.sideType), `${at}: sideType`);
    if (lv.sideType === 'blocked') assert.ok(Number.isInteger(lv.blockTrials) && lv.blockTrials >= 1, `${at}: blockTrials`);
    if (lv.releaseMode !== 'none') {
      const [lo, hi] = lv.minHoldMs;
      assert.ok(Number.isInteger(lo) && Number.isInteger(hi) && lo >= 0 && hi >= lo && hi <= 10000, `${at}: minHoldMs [lo, hi]`);
    }
  }
});
