// Is it noticed at once when the camera points elsewhere, and never while it is carried
// around the thing? Usage: node test/memory.mjs
import assert from 'node:assert/strict';
import { address, chromium, server } from './serve.mjs';

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => assert.fail(e.message));
  await page.goto(address);
  const results = await page.evaluate(async () => {
    const { world } = await import('./test/world.js');
    const { glance } = await import('./js/frames.js');
    const { alike, createMemory, impression } = await import('./js/memory.js');
    const all = {};
    for (const [name, how] of Object.entries({ paper: {}, plain: { plain: true }, towel: { towel: true }, folded: { towel: 'folded' } })) {
      const w = world({ ...how, width: 360, height: 480 });
      const see = (at) => (w.look(at), impression(glance(w.canvas, 360, 480)));
      const memory = createMemory();
      const views = [];
      const result = { least: 1, at: null, wrong: [], missed: [] };
      const visit = (height, from, to, step) => {
        for (let around = from; around < to; around += step) {
          // On the way to the next picture, and trembling a little nearer and further away.
          const view = see({ around, height, far: 0.55 + 0.06 * Math.sin(around) });
          if (views.length) {
            const share = Math.max(...views.map((v) => alike(v, view)));
            if (share < result.least) [result.least, result.at] = [share, [height, around]];
            if (memory.knows(view) === false) result.wrong.push([height, around, share]);
          }
          if (around % 15 === 0) (memory.add(view), views.push(view));
        }
      };
      visit(30, 0, 360, 5);
      for (const around of [0, 90, 200, 310]) for (const height of [15, 30, 60]) if (memory.knows(see({ around, height, away: true })) !== false) result.missed.push([height, around]);
      visit(56, 0, 360, 5);
      visit(80, 0, 360, 45);
      visit(9, 0, 360, 5);
      w.light(0.6); // a cloud
      visit(30, 0, 360, 5);
      w.flip(true);
      visit(30, 0, 360, 5);
      visit(80, 0, 360, 45);
      if (memory.knows({ ...views[0], blank: true }) !== false) result.missed.push('dark');
      all[name] = result;
    }
    return all;
  });
  for (const [name, { least, at, wrong, missed }] of Object.entries(results)) console.log(`${name}: least in common ${least.toFixed(2)} at ${at}, wrong ${JSON.stringify(wrong)}, missed ${JSON.stringify(missed)}`);
  for (const { wrong, missed } of Object.values(results)) assert.ok(!wrong.length && !missed.length);
  console.log('ok');
} finally {
  await browser.close();
  server.close();
}
