// The calculation that runs along while pictures are taken: does it know from where?
// Usage: node test/early.mjs [plain]
import assert from 'node:assert/strict';
import { address, chromium, server } from './serve.mjs';

const plain = process.argv[2] === 'plain';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => assert.fail(e.message));
  await page.goto(address);
  const out = await page.evaluate(async (plain) => {
    const { world } = await import('./test/world.js');
    const { shrink } = await import('./js/photos.js');
    const { canvas, look, only } = world({ plain });
    const worker = new Worker('js/worker.js', { type: 'module' });
    const ask = (job) => new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : 'done' in data && resolve(data.done));
      worker.postMessage({ name: 'early', job });
    });
    const picture = () => {
      const { canvas: c, context } = shrink(canvas, canvas.width, canvas.height, 640);
      return { width: c.width, height: c.height, rgba: context.getImageData(0, 0, c.width, c.height).data };
    };
    const list = [];
    for (let k = 0; k < 24; k++) list.push([k * 15 + 3 * Math.sin(k * 5), 28 + 4 * Math.sin(k * 2)]);
    for (let k = 0; k < 12; k++) list.push([k * 30 + 7, 55]);
    list.push([0, 78]);
    const times = [];
    const placed = [];
    let result = null;
    for (const [id, [around, height]] of list.entries()) {
      look({ around, height });
      const photo = picture();
      const mask = only(() => picture().rgba);
      const at = performance.now();
      result = await ask({ restart: id === 0, shape: id % 6 === 5, add: { id, ...photo, mask, hand: null, fov: 67 } });
      times.push(Math.round(performance.now() - at));
      placed.push(result.shots.filter((s) => s.placed).length);
    }
    const dropped = await ask({ drop: [3, 4], shape: true });
    // `around` begins somewhere: compare differences.
    const wrong = (a) => ((a % 360) + 540) % 360 - 180;
    const offs = result.shots.filter((s) => s.around !== null && s.height < 70).map((s) => wrong(s.around - list[s.id][0]));
    const first = offs[0];
    return { times, placed, spots: result.shots.map((s) => s.spots), plain: result.plain, off: Math.max(...offs.map((o) => Math.abs(wrong(o - first)))), high: result.shots.at(-1).height, low: result.shots[0].height, left: dropped.shots.length, model: dropped.model && { corners: dropped.model.positions.length / 3 } };
  }, plain);
  console.log(JSON.stringify(out));
  assert.ok(out.placed.at(-1) >= 34, `${out.placed.at(-1)} of 37 placed`);
  assert.ok(out.off < 6, `${out.off} degrees off`);
  assert.equal(out.left, 35);
  assert.ok(out.model?.corners > 200);
  assert.equal(out.plain, plain);
  console.log('ok');
} finally {
  await browser.close();
  server.close();
}
