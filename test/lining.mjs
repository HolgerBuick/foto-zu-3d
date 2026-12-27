// How deep is a plain cup? Seen from above, its inside shows nothing to go by. Photos
// with a piece of newspaper laid into it, which nestles against the wall, tell.
// Usage: node test/lining.mjs none|lined|guess [picture.png]
import assert from 'node:assert/strict';
import { address, chromium, server } from './serve.mjs';

const way = process.argv[2] ?? 'lined';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', (e) => console.log('page error', e.message));
  await page.goto(address);
  const photos = await page.evaluate(async (lined) => {
    const { world } = await import('./test/world.js');
    const { canvas, thing, look, lining } = world({ plain: true });
    const list = [];
    const shoot = (count, height, from = 0) => {
      for (let k = 0; k < count; k++) {
        look({ around: from + (360 * k) / count + 4 * Math.sin(k * 5), height: height + 3 * Math.sin(k * 3) });
        list.push(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]);
      }
    };
    shoot(18, 28);
    shoot(9, 55, 10);
    lining(lined);
    shoot(8, 60, 5);
    return list;
  }, way === 'lined');
  await page.setInputFiles('#files', photos.map((p, i) => ({ name: `${String(i).padStart(2, '0')}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(p, 'base64') })));
  await page.waitForFunction((n) => document.querySelectorAll('#thumbs img').length === n, photos.length, { timeout: 30000 });
  if (way === 'guess') await page.selectOption('#hollow', '0.045');
  if (way === 'lined') {
    // The guide notes with every photo whether something was in the cup.
    await page.waitForFunction(async (n) => (await (await import('./js/store.js')).readWork())?.rounds[0]?.photos.length === n, photos.length);
    await page.waitForTimeout(1500);
    await page.evaluate(async () => {
      const store = await import('./js/store.js');
      const work = await store.readWork();
      work.rounds[0].marks.forEach((mark, k, all) => (mark.lined = k >= all.length - 8));
      await store.saveWork(work);
    });
    await page.reload();
    await page.waitForFunction((n) => document.querySelectorAll('#thumbs img').length === n, photos.length, { timeout: 30000 });
    assert.equal(await page.evaluate(async () => (await (await import('./js/store.js')).readWork()).rounds[0].marks.filter((m) => m.lined).length), 8);
  }
  const started = Date.now();
  await page.click('#build');
  await page.waitForSelector('#making:not([data-state=busy])', { timeout: 200000, state: 'attached' });
  const text = await page.getAttribute('#report', 'data-report');
  if (!text) throw new Error(await page.textContent('#outcome'));
  const { cameras, focal, ...report } = JSON.parse(text);
  const depth = await page.evaluate(async () => {
    const THREE = await import('three');
    const { GLTFLoader } = await import('./vendor/loaders/GLTFLoader.js');
    const { glb } = (await (await import('./js/store.js')).listModels()).at(-1);
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(glb).buffer, '');
    scene.updateMatrixWorld(true);
    scene.traverse((o) => o.material && (o.material.side = THREE.DoubleSide));
    const box = new THREE.Box3().setFromObject(scene);
    // The handle is on one side, so the middle of the opening is looked for.
    const drops = [];
    for (let x = 0.1; x < 0.9; x += 0.04) for (let z = 0.1; z < 0.9; z += 0.04) {
      const from = new THREE.Vector3(box.min.x + x * (box.max.x - box.min.x), box.max.y + 1, box.min.z + z * (box.max.z - box.min.z));
      const [hit] = new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0)).intersectObject(scene, true);
      if (hit) drops.push((box.max.y - hit.point.y) / (box.max.y - box.min.y));
    }
    drops.sort((a, b) => a - b);
    return { middle: drops[drops.length >> 1], deep: drops[Math.floor(drops.length * 0.8)] };
  });
  console.log(way, { seconds: (Date.now() - started) / 1000, ...report, depth });
  if (process.argv[3]) {
    await page.click('#see');
    await page.waitForTimeout(800);
    const area = await page.locator('#viewer').boundingBox();
    await page.mouse.move(area.x + 150, area.y + 150);
    await page.mouse.down();
    await page.mouse.move(area.x + 150, area.y + 330, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    await page.locator('#viewer').screenshot({ path: process.argv[3] });
  }
  // 0.93 of its height in truth.
  if (way === 'lined') assert.ok(depth.middle > 0.6, 'the inside was measured');
  console.log('ok');
} finally {
  await browser.close();
  server.close();
}
