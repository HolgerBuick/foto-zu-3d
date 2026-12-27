// The guide's head alone, with simulated people who do what they are told (or not).
// Usage: node test/director.mjs
import assert from 'node:assert/strict';
import { apart, createDirector } from '../js/director.js';

const mod = (v) => ((v % 360) + 360) % 360;

// person: { answers: { question part: key }, speed: degrees per second, sensor, ... }
// photo(shot): what is seen on a picture; walk(view, state): moves the phone
function play({ answers = {}, speed = 25, sensor = true, delay = 1500, each = 0, lag = 3, photo = () => ({}), place = () => true, plain = false, joined = true, hand = () => false, stop = 600, drift = 0, move = null, skip = false, ground = () => ({ spots: 700, fits: true }), stand = () => null, sees = () => ({}), during = null }) {
  const d = createDirector({ now: 0 });
  d.greet();
  const log = { said: [], shots: [], dropped: new Set(), asked: [], events: [], stages: [], views: [], ways: [], empties: 0 };
  let now = 0;
  let turned = 0; // of the newspaper
  const state = { heading: 200, tilt: 30, hand: 0 };
  const later = []; // what is still being looked at
  let free = 0; // when the phone has time for the next picture
  let seen = [];
  let glimpse = 0;
  let quiet = 0;
  let mark = 0;
  const heed = () => {
    for (const e of d.heed()) {
      if (e.say) log.said.push(`${(now / 1000).toFixed(1)} ${e.say}`);
      else log.events.push(e);
      if (e.drop) for (const id of e.drop) log.dropped.add(id);
      if (e.drop) seen = seen.filter((s) => !log.dropped.has(s.id));
      if ('lying' in e) mark = e.lying;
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
      if (key === 'wait') {
        const s = stand(state, now, log);
        d.glimpsed({ hand: false, light: 140, stand: s });
        log.ways.push(d.view().way);
      } else d.answer(key);
      continue;
    }
    log.views.push({ ...view, now });
    if (view.mode === 'ground') state.tilt += Math.sign((log.empties ? 30 : 60) - state.tilt);
    if (move) move(view, state, now);
    else if (view.to) {
      const step = speed * 0.08;
      state.heading += Math.max(-step, Math.min(step, view.to.by || 0));
      const aim = (Math.max(view.to.low, 0) + Math.min(view.to.high, 85)) / 2;
      state.tilt += Math.max(-2, Math.min(2, view.stage === 'ring' && state.tilt < view.to.high ? 0 : aim - state.tilt));
    }
    const change = move && state.change !== undefined ? state.change : 5;
    during?.(d, now, log);
    const shot = d.sense({ ...sees(now), now, heading: sensor ? mod(state.heading + (drift * now) / 1000) : null, tilt: state.tilt, sharp: 100 + 10 * Math.sin(now), change });
    if (shot?.empty) {
      log.empties = shot.empty;
      log.shown = now;
      d.grounded(ground(shot.empty));
    } else if (shot) {
      state.change = 0;
      const s = { id: shot.id, heading: state.heading, tilt: state.tilt, turned, at: now, lying: d.view().lying, mark, stage: d.view().stage, angle: mod(state.heading + turned) };
      log.shots.push(s);
      assert.equal(view.rest, null, 'nothing is taken during a rest');
      free = Math.max(now, free) + each;
      later.push({ at: Math.max(now + delay, free), s });
    }
    if (['look', 'ask'].includes(d.mode) || (now / 80) % 9 === 0) {
      if (now - glimpse > 700) {
        glimpse = now;
        d.glimpsed({ hand: hand(now, state), light: 140, missing: sees(now).known === false, stand: stand(state, now, log) });
      }
    }
    while (later[0]?.at <= now) {
      const { s } = later.shift();
      d.judged(s.id, { light: 140, crisp: 100, inner: 0.6, hand: hand(now, state), stand: stand(s, now, log), ...photo(s, log) });
      if (!log.dropped.has(s.id)) seen.push(s);
      const all = seen.slice(0, -lag || undefined).concat(later.length ? [] : seen.slice(-lag));
      d.calculated({ plain, joined, shots: [...new Set(all)].map((o) => {
        const fine = place(o);
        return { id: o.id, lying: o.mark, spots: 300, linked: fine, placed: fine, around: fine ? apart(77 - o.angle + 3 * Math.sin(o.id * 7), 0) : null, height: o.tilt };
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
  assert.deepEqual([...new Set(log.stages)].sort(), ['high', 'ring', 'top']);
  assert.equal(log.stages[0], 'ring');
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
  const log = play({ answers: { Unterseite: 'yes', bewegen: 'yes' } });
  show('underside', log);
  assert.ok(log.stages.includes('under') && log.kept.filter((s) => s.lying === 1).length >= 14);
  const odd = play({ answers: { Unterseite: 'yes', bewegen: 'yes' }, joined: false });
  assert.equal(odd.kept.filter((s) => s.lying === 1).length, 0);
  assert.ok(heard(odd, 'passt leider nicht') && odd.asked.filter((t) => t.includes('noch einmal versuchen')).length === 1);
  // Another try is offered, and it lies another way once more.
  const again = play({ answers: { Unterseite: 'yes', bewegen: 'yes', 'noch einmal versuchen': 'yes' }, joined: false });
  assert.deepEqual([...new Set(again.shots.map((s) => s.lying))], [0, 1, 2]);
  const twice = play({ answers: { Unterseite: 'yes', bewegen: 'yes', 'anderen Lage': 'yes' } });
  show('three ways', twice);
  assert.deepEqual([...new Set(twice.kept.map((s) => s.lying))], [0, 1, 2, 3]);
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
    if (view.to && (view.stage !== 'ring' || state.tilt > view.to.high || state.tilt < view.to.low)) state.tilt += Math.max(-1, Math.min(1, (view.to.low + view.to.high) / 2 - state.tilt));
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
  assert.equal(log.asked.length, 2); // about the underlay, and whether it is hollow
}
{
  // The same, but the hand is not recognised.
  const log = play({ answers: { Drehst: 'yes' }, move: (view, state) => (state.change = (state.change ?? 0) + 0.4) });
  show('hand not seen', log);
  assert.ok(log.done && log.kept.length >= 34 && log.asked[1].includes('Drehst'));
}
{
  // Does not go anywhere and leaves out everything.
  const log = play({ move: () => {}, skip: true });
  show('stands still', log);
  assert.ok(log.done && heard(log, 'Auslassen'));
}
// How the thing is seen standing at x, y: as sight() in stand.js would say.
const seenAt = (x, y, { heading }) => {
  const a = (heading * Math.PI) / 180;
  const eye = [-5 * Math.cos(a), -5 * Math.sin(a)];
  const l = Math.hypot(x - eye[0], y - eye[1]);
  return { eye, to: [(x - eye[0]) / l, (y - eye[1]) / l], near: l - 1, half: 1 };
};
{
  const log = play({ answers: { leer: 'yes' }, stand: (s) => seenAt(0, 0, s) });
  show('empty underlay first', log);
  assert.ok(log.done && log.empties === 2 && heard(log, 'Stell jetzt den Gegenstand'));
  assert.ok(!heard(log, 'Halt,') && log.kept.length >= 37);
  // Whether it may be moved is always said.
  assert.ok(log.views.filter((v) => v.mode === 'walk').every((v) => v.move === null));
  assert.ok(log.views.filter((v) => v.mode === 'look').every((v) => v.move === 'put'));
  const bland = play({ answers: { leer: 'yes' }, ground: () => ({ spots: 20, fits: true }) });
  assert.ok(bland.done && bland.asked.some((t) => t.includes('zu wenig Muster')) && bland.events.some((e) => e.underlay === false));
}
{
  // A slow phone: a few long rests, not many short ones, and it says when it goes on.
  const log = play({ answers: { leer: 'yes' }, each: 2500, stand: (s) => seenAt(0, 0, s) });
  show('slow phone', log);
  const starts = log.views.filter((v, i) => v.rest !== null && !(log.views[i - 1]?.rest >= 0 && log.views[i - 1]?.rest !== null));
  const length = (0.08 * log.views.filter((v) => v.rest !== null).length) / starts.length;
  console.log(`  ${starts.length} rests of ${length.toFixed(1)} s`);
  assert.ok(log.done && starts.length >= 4 && starts.length <= 14 && length > 4);
  assert.ok(heard(log, 'Kurze Pause') && heard(log, 'Weiter geht es') && log.views.every((v) => v.rest === null || v.off === null));
  assert.ok(largestGap(ring(log)) < 27);
}
{
  // Pushed after a while, and pushed back when told: noticed by itself.
  let told = 0;
  const log = play({ answers: { leer: 'yes', 'wurde bewegt': 'wait' }, stand: (s, now, l) => {
    const t = s.at ?? now;
    if (l.asked.some((q) => q.includes('wurde bewegt'))) told ||= now;
    return seenAt(t > 16000 && !(told && now > told + 3000) ? 1.2 : 0, 0, s);
  } });
  show('pushed and put back', log);
  assert.ok(log.done && log.dropped.size >= 1 && !log.events.some((e) => e.lying > 0));
  assert.ok(log.ways.some((w) => w && Math.abs(Math.hypot(...w) - 0.6) < 0.15), JSON.stringify(log.ways.slice(0, 5)));
  assert.ok(largestGap(ring(log)) < 27);
}
{
  // Stays where it was pushed to: from then on it counts as lying another way.
  const log = play({ answers: { leer: 'yes', 'wurde bewegt': 'no' }, stand: (s, now) => seenAt((s.at ?? now) > 16000 ? 1.2 : 0, 0, s) });
  show('pushed and left', log);
  assert.ok(log.done && log.asked.filter((q) => q.includes('wurde bewegt')).length === 1);
  assert.deepEqual([...new Set(log.kept.map((s) => s.mark))], [0, 1]);
}
{
  // Holds the phone high while the ring below is asked for: those pictures are taken, too.
  const log = play({ move: (view, state, now) => {
    state.change = 5;
    if (!view.to) return;
    state.heading += 1.5;
    state.tilt = now < 12000 ? 30 : now < 30000 ? 56 : 30;
  }, skip: true, stop: 60 });
  show('elsewhere', log);
  assert.ok(log.shots.filter((s) => s.tilt === 56).length >= 11);
}
{
  // The phone is put down for a while, or points elsewhere, at the same angle as before.
  const down = (now) => now > 12000 && now < 32000;
  const log = play({ sees: (now) => ({ known: !down(now), blank: down(now) }) });
  show('put down', log);
  assert.ok(log.done && !log.shots.some((s) => down(s.at)), 'no pictures of something else');
  assert.equal(log.said.filter((s) => s.includes('Ich sehe den Gegenstand nicht')).length, 1);
  assert.ok(heard(log, 'sehe ihn wieder') && !heard(log, 'Auslassen') && largestGap(ring(log)) < 27);
  assert.ok(log.views.filter((v) => v.away).every((v) => v.off === null && v.question.answers[0][0] === 'here'));
}
{
  // Only the recognition notices; and it looks strange although it is there: a tap helps.
  let there = false;
  const log = play({ photo: (s) => ({ strange: s.id === 10 }), sees: (now) => ({ known: now > 15000 && !there ? false : undefined }), during: (d, now) => now > 25000 && d.away && (there = true) && d.answer('here') });
  show('strange', log);
  assert.ok(log.done && log.dropped.has(10) && log.events.some((e) => e.trust));
}
{
  // Pause: nothing is taken or said until people go on.
  const log = play({ answers: { leer: 'yes' }, each: 1500, during: (d, now) => [16000, 50000].includes(now) && d.pause(now === 16000) });
  show('pause', log);
  const at = log.said.map((s) => [parseFloat(s), s]);
  assert.ok(log.done && !log.shots.some((s) => s.at >= 16000 && s.at < 50000));
  assert.ok(!at.some(([t]) => t > 16.1 && t < 49.9) && at.some(([t, s]) => t >= 49.9 && t < 53 && s.includes('Weiter geht es')));
  assert.ok(log.views.filter((v) => v.paused).every((v) => v.rest !== null && v.question === null));
}
{
  // Looked at during a rest: nothing sounds like advice about the view now.
  let n = 0;
  const log = play({ answers: { leer: 'yes' }, each: 2500, stand: (s) => seenAt(0, 0, s), photo: () => (++n % 6 === 3 ? { cut: true } : {}) });
  show('slow and cut', log);
  assert.ok(log.done && log.said.some((s) => /unbrauchbar/.test(s)));
  assert.ok(!log.said.some((s) => /Geh etwas weiter weg\.|Bitte langsamer|Halte ihn in die Mitte/.test(s)));
}
console.log('ok');
