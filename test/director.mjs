// The guide's head alone, with simulated people who do what they are told (or not).
// Usage: node test/director.mjs
import assert from 'node:assert/strict';
import { apart, createDirector } from '../js/director.js';

const mod = (v) => ((v % 360) + 360) % 360;

// person: { answers: { question part: key }, speed: degrees per second, sensor, ... }
// photo(shot): what is seen on a picture; walk(view, state): moves the phone
function play({ answers = {}, speed = 25, sensor = true, delay = 1500, lag = 3, photo = () => ({}), place = () => true, plain = false, joined = true, hand = () => false, stop = 600, drift = 0, move = null, skip = false }) {
  const d = createDirector({ now: 0 });
  d.greet();
  const log = { said: [], shots: [], dropped: new Set(), asked: [], events: [], stages: [] };
  let now = 0;
  let turned = 0; // of the newspaper
  const state = { heading: 200, tilt: 30, hand: 0 };
  const later = []; // what is still being looked at
  let seen = [];
  let glimpse = 0;
  let quiet = 0;
  const heed = () => {
    for (const e of d.heed()) {
      if (e.say) log.said.push(`${(now / 1000).toFixed(1)} ${e.say}`);
      else log.events.push(e);
      if (e.drop) for (const id of e.drop) log.dropped.add(id);
      if (e.drop) seen = seen.filter((s) => !log.dropped.has(s.id));
      if (e.restart) (seen = []), (later.length = 0), log.shots.splice(0);
    }
  };
  while (d.mode !== 'done' && now < stop * 1000) {
    now += 80;
    const view = d.view();
    if (view.stage && log.stages.at(-1) !== view.stage) log.stages.push(view.stage);
    if (view.mode === 'ask') {
      log.asked.push(view.question.text);
      const found = Object.entries(answers).find(([part]) => view.question.text.includes(part));
      const key = found?.[1] ?? view.question.answers.at(-1)[0];
      if (/im Schatten/.test(view.question.text) && key === 'yes') turned = 173; // "half around"
      d.answer(key);
      continue;
    }
    if (move) move(view, state, now);
    else if (view.to) {
      const step = speed * 0.08;
      state.heading += Math.max(-step, Math.min(step, view.to.by || 0));
      const aim = (Math.max(view.to.low, 0) + Math.min(view.to.high, 85)) / 2;
      state.tilt += Math.max(-2, Math.min(2, view.stage === 'ring' && state.tilt < view.to.high ? 0 : aim - state.tilt));
    }
    const change = move && state.change !== undefined ? state.change : 5;
    const shot = d.sense({ now, heading: sensor ? mod(state.heading + (drift * now) / 1000) : null, tilt: state.tilt, sharp: 100 + 10 * Math.sin(now), change });
    if (shot) {
      state.change = 0;
      const s = { id: shot.id, heading: state.heading, tilt: state.tilt, turned, at: now, lying: d.view().lying, stage: d.view().stage, angle: mod(state.heading + turned) };
      log.shots.push(s);
      later.push({ at: now + delay, s });
    }
    if (d.mode === 'look' || (now / 80) % 9 === 0) {
      if (now - glimpse > 700) {
        glimpse = now;
        d.glimpsed({ hand: hand(now, state), light: 140 });
      }
    }
    while (later[0]?.at <= now) {
      const { s } = later.shift();
      d.judged(s.id, { light: 140, crisp: 100, inner: 0.6, hand: hand(now, state), ...photo(s, log) });
      if (!log.dropped.has(s.id)) seen.push(s);
      const all = seen.slice(0, -lag || undefined).concat(later.length ? [] : seen.slice(-lag));
      d.calculated({ plain, joined, shots: [...new Set(all)].map((o) => {
        const fine = place(o);
        return { id: o.id, lying: o.lying, spots: 300, linked: fine, placed: fine, around: fine ? apart(77 - o.angle + 3 * Math.sin(o.id * 7), 0) : null, height: o.tilt };
      }) });
    }
    if (skip && now - quiet > 30000 && log.shots.length && now - log.shots.at(-1).at > 30000) (quiet = now), d.skip();
    heed();
  }
  heed();
  log.seconds = now / 1000;
  log.kept = log.shots.filter((s) => !log.dropped.has(s.id));
  log.done = d.mode === 'done';
  return log;
}

const largestGap = (shots) => {
  const at = shots.map((s) => s.angle).sort((a, b) => a - b);
  return Math.max(...at.map((a, i) => mod((at[i + 1] ?? at[0] + 360) - a) || 360));
};
const ring = (log, stage = 'ring') => log.kept.filter((s) => s.stage === stage && s.lying === 0);
const heard = (log, words) => log.said.some((s) => s.includes(words));
const show = (name, log) => console.log(`${name}: ${log.kept.length} pictures of ${log.shots.length} in ${log.seconds.toFixed(0)} s, ${log.stages.join(' > ')}`);

{
  const log = play({});
  show('obedient', log);
  assert.ok(log.done);
  assert.deepEqual(log.stages, ['ring', 'high', 'top']);
  assert.ok(ring(log).length >= 24 && largestGap(ring(log)) < 27);
  assert.ok(log.seconds < 90 && log.said.length < 16, `talks too much: ${log.said.length}`);
  assert.equal(log.events.filter((e) => e.done).length, 1);
}
{
  // Every fifth picture is blurred, others cut or with a hand: taken again.
  let n = 0;
  const log = play({ photo: () => (++n % 7 === 5 ? { crisp: 10 } : n % 11 === 3 ? { cut: true } : {}) });
  show('blurred and cut', log);
  assert.ok(log.done && log.dropped.size > 4);
  // Three bad pictures of one place in a row: then it is left out.
  assert.ok(largestGap(ring(log)) < 32);
}
{
  // Pictures from one side never find a place: asked for again, but not for ever.
  const log = play({ place: (s) => apart(s.angle, 90) < -20 || apart(s.angle, 90) > 20 });
  show('one side hopeless', log);
  assert.ok(log.done && log.seconds < 200);
}
{
  // Dark on one side: the newspaper is turned, and better pictures replace those.
  const lit = (s) => ({ light: Math.cos(((s.heading - 200) * Math.PI) / 180) < -0.3 ? 40 : 150 });
  const log = play({ photo: lit, answers: { Schatten: 'yes' } });
  show('dark side', log);
  assert.ok(log.done && log.stages.includes('light'));
  assert.ok(ring(log).filter((s) => lit(s).light < 100).length <= 2, 'the dark ones were replaced');
  const both = log.kept.filter((s) => ['ring', 'light'].includes(s.stage));
  assert.ok(largestGap(both) < 28, `gap ${largestGap(both)}`);
}
{
  const log = play({ answers: { hohl: 'yes', einfarbig: 'yes' }, photo: () => ({ inner: 0.05 }) });
  show('plain cup', log);
  assert.ok(log.stages.includes('inside'));
  assert.deepEqual(log.events.flatMap((e) => ('lined' in e ? [e.lined] : [])), [true, false]);
  assert.ok(log.events.some((e) => e.hollow === true));
}
{
  const log = play({ answers: { hohl: 'yes' } });
  show('patterned cup', log);
  assert.ok(log.stages.includes('inside') && !heard(log, 'einfarbig'));
}
{
  const log = play({ answers: { Unterseite: 'yes', Kopf: 'yes' } });
  show('underside', log);
  assert.ok(log.stages.includes('under') && log.kept.filter((s) => s.lying === 1).length >= 14);
  const odd = play({ answers: { Unterseite: 'yes', Kopf: 'yes' }, joined: false });
  assert.equal(odd.kept.filter((s) => s.lying === 1).length, 0);
  assert.ok(heard(odd, 'passt leider nicht'));
  assert.ok(!play({ plain: true }).asked.some((t) => t.includes('Unterseite')), 'without pattern this cannot work');
}
{
  // Nothing fits: newspaper, and then once more from the start.
  let laid = false;
  const log = play({ place: () => laid, answers: { 'zu wenig Muster': 'yes' }, photo: (s, l) => ((laid ||= l.events.some((e) => e.restart)), {}) });
  show('newspaper', log);
  assert.equal(log.events.filter((e) => e.restart).length, 1);
  assert.ok(log.done && log.kept.length >= 30);
}
{
  // Someone who goes too far now and then, the wrong way, and much too fast.
  const log = play({ move: (view, state, now) => {
    const t = now / 1000;
    state.change = 5;
    state.heading += 0.08 * (t < 20 ? -70 : t % 40 < 25 ? -22 : 30);
    if (view.to && t > 60) state.heading += Math.max(-1.5, Math.min(1.5, view.to.by)) - 0.08 * (t % 40 < 25 ? -22 : 30);
    if (view.to && view.stage !== 'ring') state.tilt += Math.max(-1, Math.min(1, (view.to.low + view.to.high) / 2 - state.tilt));
  } });
  show('clumsy', log);
  assert.ok(heard(log, 'langsamer'));
  assert.ok(log.done && largestGap(ring(log)) < 27, `gap ${largestGap(ring(log))}`);
}
{
  // The sensor drifts by 48 degrees a minute: the calculation notices the hole.
  const log = play({ drift: 0.8 });
  show('drifting sensor', log);
  assert.ok(log.done && largestGap(ring(log)) < 34, `gap ${largestGap(ring(log))}`);
}
for (const sensor of [true, false]) {
  // Held in the hand and turned; the phone stays where it is.
  const log = play({ sensor, hand: () => true, move: (view, state) => (state.change = (state.change ?? 0) + 0.4) });
  show(`in the hand, sensor ${sensor}`, log);
  assert.ok(log.done && heard(log, 'in der Hand') && log.kept.length >= 34);
  assert.equal(log.asked.length, 1);
}
{
  // The same, but the hand is not recognised.
  const log = play({ answers: { Drehst: 'yes' }, move: (view, state) => (state.change = (state.change ?? 0) + 0.4) });
  show('hand not seen', log);
  assert.ok(log.done && log.kept.length >= 34 && log.asked[0].includes('Drehst'));
}
{
  // Does not go anywhere and leaves out everything.
  const log = play({ move: () => {}, skip: true });
  show('stands still', log);
  assert.ok(log.done && heard(log, 'Auslassen'));
}
console.log('ok');
