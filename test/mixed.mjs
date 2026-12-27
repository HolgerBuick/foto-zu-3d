// A cup on a folded towel: in half of the photos the recognition takes the towel for a part
// of the cup, and does so again whenever it is asked. In the other half the empty underlay
// was recognised, so those outlines are right. Is it the cup that comes out?
// Usage: node test/mixed.mjs [share of photos with the towel, 0..1]
import assert from 'node:assert/strict';
import { address, chromium, server } from './serve.mjs';

const share = Number(process.argv[2] ?? 0.5);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => assert.fail(e.message));
  page.on('console', (m) => process.env.LOG && console.log(m.text().slice(0, 300)));
  await page.goto(address);
  const out = await page.evaluate(async (share) => {
    const { world } = await import('./test/world.js');
    const { shrink } = await import('./js/photos.js');
    const { canvas, look, only } = world({ towel: 'folded', width: 720, height: 960 });
    const picture = () => {
      const { canvas: c, context } = shrink(canvas, 720, 960, 480);
      return { width: c.width, height: c.height, rgba: context.getImageData(0, 0, c.width, c.height).data };
    };
    const [photos, wrong] = [[], []];
    const count = 30;
    for (let k = 0; k < count; k++) {
      look({ around: k * 15.7, height: k < 22 ? 26 + 6 * Math.sin(k * 2) : 55, far: 0.75 });
      const photo = picture();
      const mask = only(() => picture().rgba);
      const bad = (k * 0.618) % 1 < share;
      // The towel is far brighter than the floor.
      const whole = mask.map((m, p) => (m || photo.rgba[p * 4] + photo.rgba[p * 4 + 1] + photo.rgba[p * 4 + 2] > 190 || photo.rgba[p * 4 + 2] > 1.4 * photo.rgba[p * 4] + 20 ? 1 : 0));
      const own = bad ? whole : mask;
      if (bad) wrong.push(k + 1);
      photos.push({ ...photo, number: k + 1, whole, mask: own, unsure: bad, tex: { x: 0, y: 0, scale: 1, ...photo } });
    }
    const at = performance.now();
    const worker = new Worker('js/worker.js', { type: 'module' });
    try {
      const { report, positions } = await new Promise((resolve, reject) => {
        worker.onmessage = ({ data: { question, model, error, clues } }) => {
          if (error) reject(Object.assign(new Error(error), { clues }));
          if (model) resolve(model);
          if (question) worker.postMessage({ answer: question.points ? [photos[question.number - 1].whole] : photos[question.number - 1].tex });
        };
        worker.postMessage({ rounds: [{ photos, first: 1, free: true, fovLong: 65 }], options: { again: true, helpers: 3, resolution: 90, deepen: false, hollow: 0, direction: 0 } });
      });
      // Which way the handle points is open: height, and least and greatest width seen from
      // the side, whatever the direction.
      const span = (f) => { let [lo, hi] = [Infinity, -Infinity]; for (let i = 0; i < positions.length; i += 3) { const v = f(positions[i], positions[i + 1], positions[i + 2]); lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };
      const widths = Array.from({ length: 60 }, (_, k) => (k * Math.PI) / 60).map((w) => span((x, y, z) => x * Math.cos(w) + z * Math.sin(w)));
      const high = span((x, y) => y);
      const size = [Math.min(...widths) / high, Math.max(...widths) / high].map((v) => +v.toFixed(2));
      const { cameras, focal, ...rest } = report;
      return { wrong, seconds: (performance.now() - at) / 1000, size, ...rest, outlines: rest.outlines.length };
    } catch (error) {
      return { wrong, seconds: (performance.now() - at) / 1000, failed: error.message, clues: error.clues };
    }
  }, share);
  console.log(out);
  assert.ok(!out.failed, out.failed);
  // From right outlines only (share 0), 0.84 and 1.14 come out; with the towel it is a slab.
  const [least, most] = out.size;
  assert.ok(Math.abs(least - 0.84) < 0.08 && Math.abs(most - 1.14) < 0.08, 'only the cup');
  console.log('ok');
} finally {
  await browser.close();
  server.close();
}
