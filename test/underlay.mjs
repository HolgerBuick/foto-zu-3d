// What it stands on: is the empty underlay told from the thing, and is it noticed when
// the thing is moved? Usage: node test/underlay.mjs towel|plain|news|folded [folder for pictures]
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { address, chromium, server } from './serve.mjs';

const way = process.argv[2] ?? 'towel'; // plain: a plain thing on a towel; news: on a newspaper; folded: on a folded towel with rows of dots
const folder = process.argv[3];
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  if (process.env.LOG) page.on('console', (m) => console.log(m.text()));
  page.on('pageerror', (e) => assert.fail(e.message));
  await page.goto(address);
  for (const [towel, plain] of [[way === 'folded' ? way : way !== 'news', way !== 'towel' && way !== 'folded']]) {
    const out = await page.evaluate(async ([towel, plain]) => {
      const { world } = await import('./test/world.js');
      const { shrink } = await import('./js/photos.js');
      const { createStand, sight } = await import('./js/stand.js');
      const { canvas, look, only, thing } = world({ plain, towel });
      const worker = new Worker('js/worker.js', { type: 'module' });
      const ask = (job) => new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : 'done' in data && resolve(data.done));
        worker.postMessage({ name: 'underlay', job });
      });
      const picture = () => {
        const { canvas: c, context } = shrink(canvas, canvas.width, canvas.height, 640);
        return { width: c.width, height: c.height, rgba: context.getImageData(0, 0, c.width, c.height).data };
      };
      const shoot = (around, height, far) => {
        look({ around, height, far });
        // The camera of world.js looks at a place 0.1 above the table.
        const t = height / 57.2958;
        return { ...picture(), fov: 65, down: [0, Math.cos(t), Math.sin(t)] };
      };
      thing.visible = false;
      const start = [await ask({ restart: true, empty: shoot(5, 62) }), await ask({ empty: shoot(-8, 34) })];
      thing.visible = true;
      const stand = createStand();
      const list = [];
      const result = [];
      const pictures = [];
      for (let k = 0; k < 24; k++) list.push([k * 15 + 4 * Math.sin(k * 5), 28 + 6 * Math.sin(k * 2), 0.55 + 0.06 * Math.sin(k * 3)]);
      for (let k = 0; k < 6; k++) list.push([k * 60, 56]);
      const go = async (id, [around, height, far]) => {
        const photo = shoot(around, height, far);
        const mask = only(() => picture().rgba);
        const at = performance.now();
        const found = await ask({ photo });
        const time = Math.round(performance.now() - at);
        if (!found) return { time };
        let [thingSeen, thingBare, ground, bare] = [0, 0, 0, 0];
        mask.forEach((m, p) => {
          const b = found.bare[p] === 1 || found.bare[p] === 2;
          if (m) thingSeen++, (thingBare += b);
          else if (found.bare[p] !== 3) ground++, (bare += b);
        });
        if (id % 5 === 0) {
          const c = Object.assign(document.createElement('canvas'), { width: photo.width, height: photo.height });
          const image = new ImageData(photo.rgba.slice(), photo.width, photo.height);
          found.bare.forEach((b, p) => b && (image.data[p * 4 + (b === 3 ? 2 : b === 2 ? 1 : 0)] = 255));
          c.getContext('2d').putImageData(image, 0, 0);
          pictures.push(c.toDataURL('image/jpeg'));
        }
        const s = sight(photo, mask, found.H);
        const moved = stand.see(id, s);
        const { point } = found.odd ?? {};
        return { time, lost: thingBare / thingSeen, clean: bare / ground, moved, way: stand.way(s)?.map((v) => +v.toFixed(2)), hit: point && mask[Math.floor(point[1] * photo.height) * photo.width + Math.floor(point[0] * photo.width)] };
      };
      for (const [id, one] of list.entries()) result.push(await go(id, one));
      // Pushed to the side by a third of its width.
      thing.position.x += 0.07;
      const pushed = [];
      for (const [k, a] of [20, 35, 50].entries()) pushed.push(await go(100 + k, [a, 30]));
      return { start, result, pushed, pictures };
    }, [towel, plain]);
    for (const [k, p] of (folder ? out.pictures : []).entries()) await writeFile(`${folder}/under-${towel}-${plain}-${k}.jpg`, Buffer.from(p.split(',')[1], 'base64'));
    const fine = out.result.filter((r) => r.clean !== undefined);
    const mean = (name) => fine.reduce((s, r) => s + r[name], 0) / fine.length;
    console.log(JSON.stringify({ towel, plain, start: out.start, found: `${fine.length}/${out.result.length}`, clean: mean('clean'), worst: Math.min(...fine.map((r) => r.clean)), lost: mean('lost'), most: Math.max(...fine.map((r) => r.lost)), hits: mean('hit'), ms: mean('time'), falsely: fine.filter((r) => r.moved).length, pushed: out.pushed }));
    assert.ok(fine.length >= 28);
    assert.ok(mean('clean') > 0.9 && mean('lost') < 0.05 && mean('hit') > 0.9);
    assert.equal(fine.filter((r) => r.moved).length, 0);
    assert.ok(out.pushed.some((r) => r.moved));
  }
  console.log('ok');
} finally {
  await browser.close();
  server.close();
}
