// The phone closes the app near the end of a long calculation: opened again, it must
// not start over. Usage: node test/notes.mjs
import assert from 'node:assert/strict';
import { address, chromium, server } from './serve.mjs';
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const start = async () => { const p = await context.newPage(); p.on('pageerror', (e) => console.log('page error', e.message)); await p.goto(address); return p; };
  let page = await start();
  const urls = await page.evaluate(async () => {
    const { tumble } = await import('./test/tumble.js');
    const { canvas, draw } = tumble();
    return Array.from({ length: 32 }, (_, i) => (draw(i, 32), canvas.toDataURL('image/jpeg', 0.92)));
  });
  await page.setInputFiles('#files', urls.map((u, i) => ({ name: `${i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(u.split(',')[1], 'base64') })));
  await page.waitForFunction(() => document.querySelectorAll('#thumbs img').length === 32, null, { timeout: 30000 });
  const notes = (p) => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('photo-to-3d-notes'); r.onsuccess = () => { const q = r.result.transaction('notes').objectStore('notes').getAllKeys(); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }));
  const done = (p) => p.waitForFunction(() => document.getElementById('report').dataset.report, null, { timeout: 300000 });
  let from = Date.now();
  await page.click('#build');
  // Leave just before the end, as when another app is used.
  await page.waitForFunction(() => /Schritt .*: (Vertiefungen|Fotos auf)/.test(document.getElementById('phase').textContent), null, { timeout: 300000, polling: 20 });
  const before = (Date.now() - from) / 1000;
  assert.ok((await notes(page)).length > 5, 'results are noted');
  console.log('closed after', before, 's');
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.close();
  from = Date.now();
  page = await start();
  await done(page);
  const after = (Date.now() - from) / 1000;
  console.log('finished after another', after, 's');
  assert.ok(after < before / 2, 'what was calculated is not calculated again');
  assert.doesNotMatch(await page.textContent('#staying'), /Versuch/, 'closed in the background: does not count');
  const r = JSON.parse(await page.getAttribute('#report', 'data-report'));
  assert.ok(r.fit > 0.9 && r.placed >= 28, 'as good a model');
  await page.waitForTimeout(500);
  assert.deepEqual(await notes(page), [], 'notes are thrown away');
  console.log('ok');
} finally { await browser.close(); server.close(); }
