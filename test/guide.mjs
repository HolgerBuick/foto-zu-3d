// The talking guide from the first tap to the finished model, with a simulated person who
// does what the display says: walks to where the arrow points, answers the questions, lays
// newspaper into the cup and turns it upside down.
// Usage: node test/guide.mjs mug|plain|hand|towel|away [folder for pictures] [photos]; photos: ends
// before the model is made; hand: the thing is
// turned in front of a resting background; towel: the empty towel is shown
// first, and after a while the thing is pushed aside and put back;
// away: the phone points elsewhere for a while, lies on the table, and there is a pause;
// hand: (the hand itself is not drawn, so the app has to ask)
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { address, chromium, server } from './serve.mjs';

const way = process.argv[2] ?? 'mug';
const folder = process.argv[3];
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.on('pageerror', (e) => assert.fail(e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|XNNPACK|gl_context|GL Driver|W0000|I0000/.test(m.text()) && console.log('console:', m.text().slice(0, 200)));
  await page.goto(address);
  await page.evaluate(async (way) => {
    const { world } = await import('./test/world.js');
    const w = world({ plain: way === 'plain', towel: way === 'towel', width: 720, height: 960 });
    const me = { around: 20, height: 12, turn: 0, said: [], asked: [], dropped: 0, wrong: {}, trips: [], now: null, beeps: 0 };
    // Every picture lights the screen up.
    new MutationObserver(() => me.beeps += document.getElementById('flash').classList.contains('on')).observe(document.getElementById('flash'), { attributes: true });
    window.me = me;
    // The empty underlay first; with `hand` there is none.
    w.thing.visible = way === 'hand';
    let pushed = 0;
    window.speechSynthesis.speak = (s) => s.text.trim() && me.said.push(s.text);
    navigator.mediaDevices.getUserMedia = async () => w.canvas.captureStream(15);
    const near = (want, have, most) => have + Math.max(-most, Math.min(most, want - have));
    let last = performance.now();
    // During a rest the camera picture stands still, the compass is gone and nothing is taken.
    me.rests = [];
    let during = null;
    setInterval(() => {
      const rest = document.getElementById('rest');
      const view = JSON.parse(document.getElementById('map').dataset.view ?? '{}');
      if (rest.hidden || !document.getElementById('capture').open) return void (during = null);
      if (!during) me.rests.push((during = { text: rest.textContent, from: performance.now(), taken: view.taken, fine: true }));
      during.long = performance.now() - during.from;
      if (!document.getElementById('video').paused || !document.getElementById('map').hidden || view.taken > during.taken) during.fine = false;
    }, 50);
    const step = () => {
      const now = performance.now();
      const t = Math.min(0.3, (now - last) / 1000);
      last = now;
      const view = JSON.parse(document.getElementById('map').dataset.view ?? '{}');
      if (way === 'away' && view.mode === 'walk' && !me.now && me.trips.length < 3 && view.taken >= 7 * (me.trips.length + 1) && view.rest === null) {
        me.now = { kind: ['beside', 'down', 'pause'][me.trips.length], from: now, shots: null, hints: [] };
        me.trips.push(me.now);
        if (me.now.kind === 'pause') document.getElementById('pause').click();
      }
      if (me.now) {
        const { kind, from, hints } = me.now;
        if (now - from > 1500) me.now.shots ??= me.beeps;
        me.now.end = me.beeps;
        hints.push(kind === 'pause' ? document.getElementById('rest').textContent : document.getElementById('hint').textContent);
        if (now - from > 9000) {
          if (kind === 'pause') document.getElementById('pause').click();
          me.now = null;
        }
      } else if (way === 'hand') w.thing.rotation.set(0.5 * Math.sin(me.turn / 90), (me.turn += 14 * t) / 57.3, 0);
      else if (view.to) {
        // The heading is measured the other way round.
        me.around = near(me.around - view.to.by, me.around, 14 * t);
        const { low, high } = view.to;
        if (view.stage !== 'ring' || me.height < low || me.height > high) me.height = near((low + Math.min(high, 86)) / 2, me.height, 25 * t);
      } else if (view.mode === 'look') me.height = near(28, me.height, 25 * t);
      else if (view.mode === 'ground') me.height = near(/tiefer/.test(document.getElementById('hint').textContent) ? 28 : 60, me.height, 25 * t);
      if (view.mode === 'look' && !w.thing.visible) setTimeout(() => (w.thing.visible = true), 1500);
      if (way === 'towel' && view.taken === 9 && !pushed) {
        w.thing.position.x += 0.09;
        pushed = 1;
      }
      if (me.now?.kind === 'down') {
        me.dark ??= w.thing.parent.children.filter((o) => o.visible);
        for (const o of me.dark) o.visible = false;
        me.back ??= w.thing.parent.background;
        w.thing.parent.background = null;
      } else if (me.dark) {
        for (const o of me.dark) o.visible = true;
        w.thing.parent.background = me.back;
        me.dark = null;
      }
      // The camera is closed: drawing on would only keep the graphics from everything else.
      if (view.mode === 'done' && !document.getElementById('capture').open) return;
      w.look({ around: me.around, height: me.height, away: me.now?.kind === 'beside' });
      // The hand of someone who stands there and shivers a little.
      const alpha = ((me.around + 0.4 * Math.sin(now / 90)) % 360 + 360) % 360;
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', way === 'hand' ? { alpha: 10, beta: 65, gamma: 0 } : { alpha, beta: 90 - me.height, gamma: 0 }));
      const question = view.question?.text;
      if (view.away && !me.now) me.wrong[`${view.taken} ${view.away}`] = (me.wrong[`${view.taken} ${view.away}`] ?? 0) + 1;
      if (question && !view.away && question !== me.question) {
        me.question = question;
        me.asked.push(question);
        const yes = way === 'hand' ? /hohl|Drehst/.test(question) : way === 'plain' ? /leer|hohl|einfarbig|heraus/.test(question) : /leer|hohl|einfarbig|heraus|Unterseite|Kopf/.test(question);
        if (/wurde bewegt/.test(question)) {
          // Nothing is tapped: that it is back must be noticed.
          me.way = [];
          const tell = setInterval(() => me.way.push(JSON.parse(document.getElementById('map').dataset.view).way), 300);
          setTimeout(() => (clearInterval(tell), (w.thing.position.x -= 0.09)), 4000);
        } else setTimeout(() => {
          if (/einfarbig/.test(question) && yes) w.lining(true);
          if (/heraus\.$/.test(question)) w.lining(false);
          if (/Kopf/.test(question)) w.flip(true);
          const buttons = [...document.querySelectorAll('#answers button')];
          (yes ? buttons[0] : buttons.at(-1)).click();
        }, 700);
      }
      setTimeout(step, 40);
    };
    step();
  }, way);
  const started = Date.now();
  const gone = () => ((Date.now() - started) / 1000).toFixed(0);
  await page.click('#cameraGuide');
  await page.waitForSelector('#capture[open]');
  let shots = 0;
  const looks = setInterval(async () => {
    const v = await page.evaluate(() => [document.getElementById('hint').textContent, JSON.parse(document.getElementById('map').dataset.view ?? '{}')]).catch(() => null);
    if (v) console.log(gone(), v[1].mode, v[1].stage, `${v[1].placed}/${v[1].taken}`, v[0].slice(0, 90));
    if (folder && shots < 40) await page.screenshot({ path: `${folder}/${way}-${String(shots++).padStart(2, '0')}.png` }).catch(() => {});
  }, 6000);
  await page.waitForSelector('#making[open]', { timeout: 480000 });
  clearInterval(looks);
  console.log(`all pictures after ${gone()} s`);
  const recorded = await page.evaluate(() => ({ said: me.said, asked: me.asked, way: me.way?.at(-1), wrong: me.wrong, trips: me.trips.map(({ kind, shots, end, hints }) => ({ kind, shots, end, hint: hints.at(-5) })), rests: me.rests, thumbs: document.querySelectorAll('#thumbs img').length, hollow: document.getElementById('hollow').value }));
  console.log(recorded);
  if (folder) {
    // To try the calculation again with exactly these pictures.
    const work = await page.evaluate(async () => {
      const store = await import('./js/store.js');
      const { rounds, settings } = await store.readWork();
      const base = (a) => a && btoa(Array.from(new Uint8Array(a.buffer ?? a), (v) => String.fromCharCode(v)).join(''));
      const photos = [];
      for (const id of rounds[0].photos) {
        const p = await store.readPhoto(id);
        photos.push({ ...p, jpeg: base(p.jpeg), sure: base(p.sure), hand: base(p.hand) });
      }
      return { round: rounds[0], settings, photos };
    });
    await writeFile(`${folder}/${way}.json`, JSON.stringify(work));
  }
  if (way === 'away') {
    assert.deepEqual(recorded.trips.map((t) => t.kind), ['beside', 'down', 'pause']);
    for (const { kind, shots, end, hint } of recorded.trips) {
      assert.equal(end, shots, `${kind}: no pictures meanwhile`);
      assert.match(hint, kind === 'pause' ? /Handy darfst du ablegen/ : /sehe den Gegenstand nicht/);
    }
  }
  if (process.argv[4]) process.exit(console.log('ok'));
  let phase = '';
  const steps = setInterval(async () => {
    const now = await page.textContent('#phase').catch(() => phase);
    if (now !== phase) console.log(gone(), (phase = now));
  }, 500);
  await page.waitForSelector('#making:not([data-state=busy])', { timeout: 480000, state: 'attached' });
  clearInterval(steps);
  const [title, text, report] = await page.evaluate(() => [document.getElementById('makingTitle').textContent, document.getElementById('outcome').textContent, document.getElementById('report').dataset.report]);
  const { cameras, focal, ...rest } = JSON.parse(report ?? '{}');
  console.log(`model after ${gone()} s:`, title, text, rest);
  if (folder && report) {
    await page.click('#see');
    await page.waitForTimeout(1000);
    await page.locator('#viewer').screenshot({ path: `${folder}/${way}-model.png` });
  }
  if (way === 'towel') assert.ok(recorded.asked.some((q) => /wurde bewegt/.test(q)) && Math.hypot(...recorded.way) > 0.25);
  else assert.ok(!recorded.asked.some((q) => /wurde bewegt/.test(q)), 'nothing was moved');
  assert.ok(recorded.rests.every((r) => r.fine), 'the camera rests, too');
  if (way === 'towel') assert.ok(recorded.rests.length, 'it had to calculate at some point');
  assert.ok(recorded.thumbs >= 30);
  assert.ok(recorded.said.length > 4);
  assert.match(title, /ist fertig/);
  console.log('ok');
} finally {
  await browser.close();
  server.close();
}
