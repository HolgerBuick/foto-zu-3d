// What the guide thinks, without camera, sound or display (those are in guide.js): from
// where a picture is still missing, when to take it, which ones have to be taken again,
// and what to tell the person who holds the phone.
//
// The object lies still and the phone is carried around it. The phone's motion sensor
// then says from where it is looking: `heading`, the direction it looks in, degrees
// clockwise from above, and `tilt`, how steeply down. Around the object lie rings of
// cells; each cell wants one good picture. Without a sensor, or if people turn the
// object in their hand instead, pictures are taken as the view changes, and the
// calculation that runs along (sfm/early.js) tells how far around they have come.

//
// First the empty underlay is shown, if there is one: then what the thing stands on is
// never taken for a part of it (sfm/underlay.js), and it shows if the thing was moved.
import { createStand } from './stand.js';

const RING = 24; // pictures of the main ring
const TRIES = 3; // so often a cell is asked for again
const FAST = 38; // degrees per second at which pictures blur
const BLUR = 0.35; // of the usual sharpness; less is a blurred picture
const DARK = 45; // of 255; an object darker than this shows little
const IDLE = 7000; // ms without getting on
const STUCK = 25000; // ms after which it is offered to leave something out
const LOST = 4; // pictures later a picture still has no place: then it is of no use
const TURNS = 34; // pictures when the object is turned in the hand
const BLAND = 150; // spots; an underlay with fewer has too little pattern
const NOTHING = 30; // glimpses without anything on the underlay before asking about it
const NEARBY = 10; // degrees another ring must be nearer to be gone for first
const AHEAD = 5; // pictures waiting to be looked at: then a rest
const CAUGHT = 0; // so many may still wait when it goes on: none, or the number said would be wrong
const POSES = 3; // so often it may be laid down another way
// What was wrong with a picture. It is looked at later than it was taken, so these say
// which picture is meant and never sound like advice about the view right now.
export const WRONG = {
  missing: ['war der Gegenstand nicht zu sehen', 'Nicht zu sehen'],
  blurred: ['war alles verwackelt', 'Verwackelt'],
  cut: ['war er angeschnitten', 'Angeschnitten'],
  hand: ['war eine Hand zu sehen', 'Hand im Bild'],
  moved: ['stand er woanders', 'Verschoben'],
};
const PATIENCE = 25000; // ms to wait for what the latest pictures show

const mod = (v, n) => ((v % n) + n) % n;
// The way from b to a, -180..180.
export const apart = (a, b) => mod(a - b + 180, 360) - 180;
const median = (list) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : 0);
function middleAngle(list) {
  const sum = list.reduce(([x, y], a) => [x + Math.cos((a * Math.PI) / 180), y + Math.sin((a * Math.PI) / 180)], [0, 0]);
  const rough = (Math.atan2(sum[1], sum[0]) * 180) / Math.PI;
  return rough + median(list.map((a) => apart(a, rough))); // a few may be quite wrong
}

// name; cells: how many around; low, high: how steeply down the phone may look.
const ring = (name, cells, low, high, extra = {}) => ({
  name, low, high, step: 360 / cells, closed: false, ...extra,
  // angle: degrees of heading from the first picture; shot: the picture that fills the
  // cell; given: given up, no picture is wanted any more.
  cells: Array.from({ length: cells }, (_, k) => ({ angle: (360 * k) / cells, shot: null, tries: 0, given: false })),
});

const REST = 'Kurze Pause. Ich schaue mir erst die letzten Bilder an und sage dir, wenn es weitergeht.';

const ON = 'Weiter geht es. Richte das Handy auf den Gegenstand.';
const DOUBT = 400; // ms the camera must show something else

const AWAY = {
  text: 'Ich sehe den Gegenstand nicht und mache keine Bilder. Richte das Handy wieder auf ihn.',
  answers: [['here', 'Er ist im Bild']],
};

const TEXT = {
  ring: 'Geh jetzt langsam um den Gegenstand herum. Ich mache die Bilder selbst.',
  high: 'Jetzt noch einmal herum, aber von weiter oben. Halte das Handy höher und schräg nach unten.',
  top: 'Jetzt von ganz oben. Halte das Handy über den Gegenstand und schau gerade hinunter.',
  low: 'Jetzt einmal herum mit dem Handy tief unten, fast auf Höhe der Tischplatte.',
  inside: 'Schau jetzt steil von oben hinein, und geh dabei einmal herum.',
  light: 'Geh jetzt noch einmal zu der Seite, die im Schatten lag.',
  under: 'Gut. Jetzt noch einmal langsam herum.',
  underTop: 'Und jetzt noch von ganz oben auf die Unterseite schauen.',
};

// move: how the thing, or something with it, may be moved while this is asked: 'put',
// 'under' (something under it), 'in', 'out', 'round' (with what it lies on), 'over', 'back'.
const QUESTIONS = {
  empty: {
    text: 'Zuerst nur die Unterlage, noch ohne den Gegenstand. Am besten ein buntes Tuch oder eine Zeitung. Geh so weit weg, dass sie ganz im Bild ist. Ist sie leer?',
    answers: [['yes', 'Ja, sie ist leer'], ['no', 'Ohne Unterlage']],
    move: 'out',
  },
  bland: {
    text: 'Diese Unterlage hat zu wenig Muster. Nimm lieber eine Zeitung oder ein buntes Tuch, noch ohne den Gegenstand.',
    answers: [['yes', 'Liegt da, leer'], ['no', 'Geht nicht, weiter']],
    move: 'under',
  },
  already: {
    text: 'Ich sehe auf der Unterlage nichts Neues. Stand der Gegenstand schon auf den ersten Bildern? Dann nimm ihn weg, und wir fangen noch einmal an.',
    answers: [['yes', 'Ist weggenommen'], ['no', 'Er kommt noch']],
    move: 'out',
  },
  moved: {
    text: 'Halt, der Gegenstand wurde bewegt. Schieb ihn zurück, der Pfeil in der Mitte zeigt wohin.',
    answers: [['yes', 'Steht wieder dort'], ['no', 'Er bleibt so']],
    move: 'back',
  },
  movedPlain: {
    text: 'Halt, der Gegenstand wurde bewegt. Schieb ihn zurück, der Pfeil in der Mitte zeigt wohin.',
    answers: [['yes', 'Steht wieder dort'], ['again', 'Von vorn anfangen']],
    move: 'back',
  },
  more: { text: 'Soll ich ihn noch in einer anderen Lage aufnehmen? Dann werden auch die Kanten genauer.', answers: [['yes', 'Ja, noch eine Lage'], ['no', 'Nein, fertig']] },
  how: { text: 'Drehst du ihn in der Hand, oder gehst du um ihn herum?', answers: [['yes', 'Ich drehe ihn'], ['no', 'Ich gehe herum']] },
  pattern: {
    text: 'Hier ist zu wenig Muster, an dem ich mich orientieren kann. Leg eine bunte Zeitung unter den Gegenstand. Dann fangen wir noch einmal an.',
    answers: [['yes', 'Zeitung liegt darunter'], ['no', 'Geht nicht, weiter']],
    move: 'under',
  },
  hollow: { text: 'Ist der Gegenstand innen hohl, wie eine Tasse oder Schale?', answers: [['yes', 'Ja, hohl'], ['no', 'Nein']] },
  lining: {
    text: 'Innen ist alles einfarbig, da sehe ich nicht, wie tief es ist. Leg ein Stück Zeitung hinein und drück es an Wand und Boden. Es soll oben nicht herausschauen.',
    answers: [['yes', 'Liegt drin'], ['no', 'Ohne weiter']],
    move: 'in',
  },
  unlined: { text: 'Danke, jetzt weiß ich, wie es innen aussieht. Nimm die Zeitung wieder heraus.', answers: [['yes', 'Ist heraus']], move: 'out' },
  light: {
    text: 'Eine Seite liegt im Schatten. Dreh die Unterlage mitsamt dem Gegenstand halb herum, sodass diese Seite ins Licht kommt. Der Gegenstand darf dabei nicht verrutschen.',
    answers: [['yes', 'Ist gedreht'], ['no', 'So lassen']],
    move: 'round',
  },
  under: { text: 'Soll auch die Unterseite ins Modell?', answers: [['yes', 'Ja'], ['no', 'Nein, fertig']] },
  retry: {
    text: 'Die Bilder von unten passen noch nicht zu den anderen. Soll ich es noch einmal versuchen? Am besten klappt es, wenn er auf der Seite liegt.',
    answers: [['yes', 'Noch einmal versuchen'], ['no', 'Ohne Unterseite fertig']],
  },
  side: { text: 'Jetzt darfst du ihn bewegen: Leg ihn auf die Seite, sodass man die Unterseite und auch etwas von den Seiten sieht. Nimm die Hand weg, und tippe auf Weiter.', answers: [['yes', 'Weiter']], move: 'over' },
  turnover: { text: 'Jetzt darfst du ihn bewegen: Stell ihn auf den Kopf oder leg ihn auf die Seite. Nimm die Hand weg, und tippe auf Weiter.', answers: [['yes', 'Weiter']], move: 'over' },
  another: { text: 'Jetzt darfst du ihn bewegen: Leg ihn auf eine andere Seite. Nimm die Hand weg, und tippe auf Weiter.', answers: [['yes', 'Weiter']], move: 'over' },
};

// Returns the guide's head. Times are in ms.
//   sense({ now, heading, tilt, sharp, change, known, blank }): called several times a
//     second; change: how much the view differs from the last picture; known: false if it
//     looks like something else than the thing and its surroundings, true if like them;
//     blank: nothing to be seen, as when the phone lies on the table. Returns the shot to take now,
//     { id }, or { id: null, empty: 1 or 2 } for a picture of the empty underlay, or null.
//   grounded(result): what the latter showed, { spots, fits }; null: it did not work
//   judged(id, { missing, strange, cut, small, hand, light, crisp, inner }): what a picture shows;
//     strange: something else was recognised; size: share of the picture it takes up, in its longer direction; stand: where it
//     stands, from sight() in stand.js; crisp: how sharp it is; inner: how much pattern there is in the middle, 0..1
//   glimpsed(same): what the camera shows between pictures; only then hands and light count
//   calculated(result): from early()
//   answer(key), skip(), pause(yes): what people tap; during a pause nothing is taken or said
//   heed(): what has happened since the last call: [{ say, urgent }, { show }, only on
//     display, { drop: [id] },
//     { underlay: false }, forget it, { trust: true }, it is what the camera shows, { lying }, { lined }, { hollow }, { restart: true }, { done: true }]
//   view(): what to display
export function createDirector({ now: start = 0 } = {}) {
  let news = [];
  let shots = new Map(); // id: { id, stage, cell, heading, tilt, turn, at, sharp, light, ok, placed, after }
  let count = 0;
  let mode = 'look'; // ground: the empty underlay, look: is everything ready? walk, turn (in the hand), ask, wait, done
  let stages = [];
  let stage = null;
  let zero = null; // heading of the first picture of this way of lying
  let shift = 0; // by how much the object, or what the sensor calls north, was turned
  let turn = 0; // how often that was done
  let lying = 0;
  let question = null;
  let asked = new Set();
  let hollow = false;
  let lined = false;
  let light = null; // cells in the shade: { cell: photo id }
  let known = null; // latest result of the calculation
  let past = []; // latest senses, for the speed
  let way = 0; // -1: heading gets smaller (walking to the right), 1: larger
  let lastShot = start;
  let moved = start; // when they last got on
  let spoken = { text: '', at: -1e9 };
  let good = 0; // glimpses in a row that were fine
  let seenHand = 0;
  let cuts = 0; // glimpses at the beginning with the object cut off
  let half = false;
  let current = null; // latest sense
  let stuck = false;
  let byHand = null; // 'hand' or 'view': pictures are taken as the view changes
  let waiting = 0; // since when the latest pictures are waited for
  let from = null; // heading when they last got on
  let resting = false; // too far ahead of what has been looked at
  let spoiled = 0; // pictures found to be of no use during a rest
  let paused = false; // people want to put the phone down
  // The camera points elsewhere: 'view' if it looks like that, 'look' if the recognition
  // says so; then only that can say it is back.
  let away = null;
  let doubt = 0; // since when it looks like that
  let misses = 0; // pictures in a row without the thing

  let grounded = false; // the empty underlay is known
  let empties = 0; // pictures of it
  let nothing = 0; // glimpses in a row with nothing on it
  let mark = 0; // changes whenever the thing was moved, with or without being asked to
  const stand = createStand();
  let spot = null; // where it stands now, while it is not where it was
  let back = 0;
  let until = 0; // the last picture taken before it was put back
  let reach = { value: 0, at: -1e9 }; // 1: go further away, -1: nearer
  let switched = start;

  const all = () => [...shots.values()];
  const alive = () => all().filter((s) => s.ok !== false);
  const unseen = () => all().filter((s) => s.ok === null && s.lying === lying).length;
  const say = (text, { urgent = false, again = 6000 } = {}) => {
    const at = current?.now ?? start;
    if (spoken.text === text && at - spoken.at < again) return;
    spoken = { text, at };
    if (!paused) news.push({ say: text, urgent });
  };
  const ask = (name) => {
    question = name;
    away = null;
    asked.add(name);
    mode = 'ask';
    say(QUESTIONS[name].text, { urgent: true, again: 0 });
  };
  const enter = (next, text = TEXT[next.name]) => {
    stage = next;
    mode = 'walk';
    half = stuck = resting = false;
    moved = current?.now ?? start;
    say(text, { urgent: true, again: 0 });
  };

  // Said with "it goes on": what the rest has shown.
  const found = () => {
    const n = spoiled;
    spoiled = 0;
    return !n ? '' : n === 1 ? ' Eins der angeschauten Bilder war unbrauchbar, das mache ich noch einmal.' : ` ${n} der angeschauten Bilder waren unbrauchbar, die mache ich noch einmal.`;
  };

  // ---------- Cells ----------

  // Where the phone is, measured from where this way of lying began.
  const relative = (heading) => mod(heading + shift - zero, 360);
  const open = (s) => s.cells.flatMap((c, i) => (c.shot === null && !c.given ? [i] : []));
  const complete = (s) => !open(s).length;
  function free(id) {
    const shot = shots.get(id);
    const cell = shot?.stage?.cells[shot.cell];
    if (!cell || cell.shot !== id) return;
    cell.shot = null;
    if (cell.tries >= TRIES) cell.given = true;
  }
  function reject(id, why) {
    const shot = shots.get(id);
    if (!shot || shot.ok === false) return;
    shot.ok = false;
    shot.why = why;
    free(id);
    news.push({ drop: [id] });
  }

  const outside = (s) => Math.max(0, s.low - current.tilt, current.tilt - s.high);
  const single = (s) => s.cells.length === 1;
  // How far it is to the nearest open cell of a ring, in degrees.
  function distance(s) {
    const here = relative(current.heading);
    const by = single(s) ? 0 : Math.min(...open(s).map((i) => Math.abs(apart(s.cells[i].angle, here))));
    return Math.hypot(by, 1.5 * outside(s));
  }
  // The rings pictures may be taken for right now.
  const pool = () => (stage.name === 'light' || stage.name === 'inside' ? [stage] : stages.filter((s) => s.lying === lying && !s.closed && s.name !== 'light' && s.name !== 'inside'));

  // The open cell to go to: the nearest one, and of two about as near the one onwards.
  // { cell, by: degrees of heading }
  function target() {
    if (!stage || mode !== 'walk') return null;
    const list = open(stage);
    if (!list.length || current?.heading == null) return null;
    if (zero === null) return { cell: 0, by: 0 };
    const here = relative(current.heading);
    const ways = list.map((cell) => ({ cell, by: apart(stage.cells[cell].angle, here) }));
    const cost = ({ by }) => Math.abs(by) + (way && Math.sign(by) !== way && Math.abs(by) > stage.step / 2 ? 12 : 0);
    return ways.sort((a, b) => cost(a) - cost(b))[0];
  }

  // ---------- What comes next ----------

  const dark = () => {
    const main = stages.find((s) => s.name === 'ring');
    const list = main?.cells.map((c) => shots.get(c.shot)).filter((s) => s?.light !== undefined) ?? [];
    if (list.length < RING / 2) return [];
    const bright = list.map((s) => s.light).sort((a, b) => a - b)[Math.floor(list.length * 0.8)];
    return list.filter((s) => s.light < 75 && s.light < 0.45 * bright);
  };
  const patterned = () => !known?.plain;

  // Has everything been looked at, and (thoroughly) has the calculation come to the latest
  // picture?
  const settled = (thoroughly) => {
    if (all().some((s) => s.ok === null)) return false;
    if (!thoroughly) return true;
    const latest = alive().at(-1);
    return !latest || !known || known.shots.some((s) => s.id >= latest.id);
  };
  // Waits for that; true if there is nothing to wait for (any more).
  function ready(thoroughly = true) {
    const now = current?.now ?? start;
    if (settled(thoroughly) || (waiting && now - waiting > PATIENCE)) {
      waiting = 0;
      return true;
    }
    if (!waiting) {
      waiting = now;
      say(REST, { urgent: true });
    }
    mode = 'wait';
    return false;
  }

  function proceed() {
    if (byHand) {
      if (!asked.has('hollow')) return ask('hollow');
      return finish();
    }
    // Pictures that turned out to be of no use since: those first.
    const missing = stages.filter((s) => s.lying === lying && s.name !== 'light' && !s.closed && open(s).length);
    if (missing.length) {
      if (current?.heading != null && zero !== null) missing.sort((a, b) => distance(a) - distance(b));
      const n = open(missing[0]).length;
      const some = n === 1 ? 'Ein Bild fehlt noch. Folge dem Pfeil.' : `${n} Bilder fehlen noch. Folge dem Pfeil.`;
      return enter(missing[0], n === missing[0].cells.length ? undefined : some);
    }
    const has = (name) => stages.some((s) => s.name === name && s.lying === lying);
    const add = (...args) => {
      const next = { ...ring(...args), lying };
      stages.push(next);
      enter(next);
    };
    if (lying === 0) {
      const main = stages.find((s) => s.name === 'ring');
      if (!asked.has('light')) {
        if (!ready(false)) return;
        if (dark().length >= 3) return ask('light');
      }
      if (light && !has('light')) {
        const next = { ...ring('light', RING, main.low - 6, main.high + 6), lying };
        next.cells = main.cells.map(({ angle }, i) => ({ angle, shot: null, tries: 0, given: !light.has(i) }));
        stages.push(next);
        return enter(next);
      }
      if (!asked.has('hollow')) return ask('hollow');
      if (hollow && !asked.has('lining') && inside() < 0.35) return ask('lining');
      if (hollow && !has('inside')) {
        if (lined) news.push({ lined: true });
        return add('inside', 8, 52, 80);
      }
      if (lined && !asked.has('unlined')) {
        news.push({ lined: false });
        return ask('unlined');
      }
      if (!ready()) return;
      // Lying another way, only the object's own pattern tells how things fit together.
      if (!asked.has('under') && patterned()) return ask('under');
    } else {
      if (!ready()) return;
      if (lying < POSES && !fits(mark) && !asked.has('retry')) return ask('retry');
      if (lying < POSES && fits(mark) && !asked.has(`more${lying}`)) {
        asked.add(`more${lying}`);
        return ask('more');
      }
    }
    finish();
  }
  const inside = () => median(all().filter((s) => s.inner !== undefined && s.tilt > 44).map((s) => s.inner));

  // Do pictures of it lying that way go together with those from before?
  const fits = (m) => !known || (known.joins ? known.joins[m] : known.joined);

  function finish() {
    if (mode === 'done') return;
    paused = false;
    away = null;
    mode = 'done';
    const odd = all().filter((s) => s.lying > 0 && s.ok !== false && !fits(s.mark)).map((s) => s.id);
    if (odd.length) {
      for (const id of odd) shots.get(id).ok = false;
      news.push({ drop: odd });
      say('Die Unterseite passt leider nicht zu den anderen Bildern, ich lasse sie weg.', { urgent: true });
    }
    say('Fertig, ich habe alles. Jetzt rechne ich das Modell zu Ende.', { urgent: !odd.length });
    news.push({ done: true });
  }

  function shifted() {
    mark++;
    stand.restart();
    news.push({ lying: mark });
  }

  // The empty underlay comes first.
  function showEmpty() {
    mode = 'ground';
    grounded = false;
    empties = 0;
    moved = current?.now ?? start;
    say('Halte das Handy hoch und schräg über die Unterlage, und kurz ruhig.', { urgent: true, again: 0 });
  }
  function putThere(text) {
    mode = 'look';
    good = nothing = cuts = 0;
    say(text, { urgent: true, again: 0 });
  }
  const PUT = 'Gut. Stell jetzt den Gegenstand mitten auf die Unterlage und nimm die Hand weg. Danach nicht mehr bewegen.';
  const FREE = 'Stell den Gegenstand frei auf den Tisch, am besten auf eine bunte Zeitung. Dann richte das Handy darauf.';

  function restart(text) {
    news.push({ restart: true });
    mark = 0;
    news.push({ lying: 0 });
    stand.restart();
    shots = new Map();
    [stages, stage, zero, shift, turn, known, good, light, byHand] = [[], null, null, 0, 0, null, 0, null, null];
    mode = 'look';
    away = null;
    say(text, { urgent: true });
  }

  // ---------- Does the camera point there? ----------

  function leave(why) {
    if (away === 'look') return;
    if (!away) say(AWAY.text, { again: 0 });
    away = why;
  }
  function comeBack() {
    away = null;
    doubt = misses = 0;
    moved = lastShot = switched = current.now;
    from = current.heading;
    past = [];
    // The old advice must not stay on display.
    say(mode === 'walk' ? 'Gut, ich sehe ihn wieder. Folge dem Pfeil.' : 'Gut, ich sehe ihn wieder.', { again: 0 });
  }
  // True while no picture may be taken because of that.
  function elsewhere({ now, known }) {
    if (away === 'view' && known) comeBack();
    if (away) return true;
    if (known !== false) return (doubt = 0), false;
    doubt ||= now;
    if (now - doubt >= DOUBT) leave('view');
    return true;
  }

  // ---------- Taking pictures ----------

  function shoot(now, cell, stage = null) {
    const id = ++count;
    const { heading, tilt, sharp } = current;
    shots.set(id, { id, stage, cell, heading, tilt, turn, lying, mark, sharp, at: now, ok: null, placed: false, after: 0, angle: heading == null ? null : relative(heading) });
    if (stage && cell !== null) {
      stage.cells[cell].shot = id;
      stage.cells[cell].tries++;
    }
    lastShot = moved = now;
    from = heading;
    stuck = false;
    // What was wrong is right again: do not leave the old advice on display.
    if (stage && now - spoken.at > 2500 && spoken.text !== TEXT[stage.name]) {
      spoken = { text: TEXT[stage.name], at: now };
      news.push({ show: spoken.text });
    }
    return { id };
  }

  function speed() {
    if (past.length < 3) return 0;
    const [a, b] = [past[0], past.at(-1)];
    return Math.abs(apart(b.heading, a.heading)) / Math.max(0.05, (b.now - a.now) / 1000);
  }

  function walk({ now, heading, tilt, sharp }) {
    // Not too far ahead: if the thing was moved, all pictures since are lost.
    // Then a real rest, long enough to be worth it, not a halt after every picture.
    if (grounded && unseen() >= (resting ? CAUGHT + 1 : AHEAD)) {
      if (!resting) say(REST, { urgent: true, again: 0 });
      resting = true;
      moved = now;
      return;
    }
    if (resting) {
      // Nothing is taken yet: the camera has to come back first.
      resting = false;
      moved = lastShot = now;
      return say(ON + found(), { urgent: true, again: 0 });
    }
    const main = stage.name === 'ring';
    // The first picture says where this round begins.
    if (!alive().some((s) => s.lying === lying)) {
      if (tilt > 44) return say('Halte das Handy tiefer, sodass du schräg von der Seite auf den Gegenstand schaust.', { again: 9000 });
      // As steep as feels natural; the ring stays about there.
      if (main) [stage.low, stage.high] = [Math.max(0, tilt - 15), Math.min(48, tilt + 15)];
      zero = mod(heading + shift, 360);
      // All rings from the start: wherever people happen to be, a picture is taken.
      const more = main ? [['high', 12, 44, 68], ['top', 1, 70, 90], ...(stage.low > 24 ? [['low', 12, 0, 18]] : [])] : [['underTop', 1, 66, 90]];
      for (const one of more) if (!stages.some((s) => s.name === one[0] && s.lying === lying)) stages.push({ ...ring(...one), lying });
    }
    // Somewhere else than asked, but good for another picture that is wanted?
    const fast = speed();
    const usual = median(past.map((p) => p.sharp));
    if (now - lastShot > 350 && sharp >= 0.8 * usual) {
      const here = relative(heading);
      for (const s of pool()) {
        if (s === stage || outside(s) || (fast > FAST && !single(s))) continue;
        const cell = open(s).find((i) => single(s) || Math.abs(apart(s.cells[i].angle, here)) < 0.36 * s.step);
        if (cell !== undefined && target()) return shoot(now, cell, s);
      }
    }
    // What is asked for is what is nearest.
    if (open(stage).length && now - switched > 3000) {
      const own = distance(stage);
      const nearer = pool().filter((s) => s !== stage && open(s).length && distance(s) + NEARBY < own).sort((a, b) => distance(a) - distance(b))[0];
      if (nearer) {
        switched = now;
        stage = nearer;
        half = true;
      }
    }
    const to = target();
    if (!to) return proceed();
    if (tilt < stage.low - 3 || tilt > stage.high + 3) {
      if (now - moved > 2500) say(tilt < stage.low ? 'Das Handy höher halten und mehr nach unten schauen.' : 'Das Handy tiefer halten, mehr von der Seite.', { again: 6000 });
      return remind(now, to);
    }
    const alone = single(stage);
    const near = alone || Math.abs(to.by) < 0.36 * stage.step;
    if (near && now - lastShot > 350) {
      if (fast > FAST && !alone) return say('Etwas langsamer, bitte.', { urgent: true, again: 5000 });
      if (sharp >= 0.8 * usual) return shoot(now, to.cell, stage);
    }
    if (stage.cells.length > 10 && !half && open(stage).length <= stage.cells.length / 2) {
      half = true;
      say('Sehr gut, die Hälfte ist geschafft.', { again: 60000 });
    }
    remind(now, to);
  }

  function remind(now, { by }) {
    if (Math.abs(by) > 50 && now - moved > 2500) say(`Da fehlt noch etwas. Geh ein Stück nach ${by < 0 ? 'rechts' : 'links'}.`, { again: 7000 });
    else if (now - moved > IDLE) say(Math.abs(by) < 6 ? 'Halte das Handy kurz ruhig.' : `Geh langsam weiter nach ${by < 0 ? 'rechts' : 'links'}.`, { again: 8000 });
    if (now - moved > STUCK && !stuck) {
      stuck = true;
      say('Kommst du dort nicht hin? Dann tippe auf Auslassen.', { urgent: true });
    }
  }

  // The object is turned in the hand, or there is no sensor.
  function follow({ now, change, sharp }) {
    const usual = median(past.map((p) => p.sharp));
    const n = alive().length;
    if (!half && n >= TURNS / 2) {
      half = true;
      say('Gut. Kipp ihn jetzt etwas, damit ich auch oben und unten sehe, und dreh weiter.', { urgent: true });
    }
    if (n >= TURNS) return proceed();
    if (change > 3.5 && now - lastShot > 650 && sharp >= 0.7 * usual) return shoot(now, null);
    if (now - lastShot > IDLE) say(byHand === 'hand' ? 'Dreh ihn langsam weiter.' : 'Geh langsam weiter um ihn herum.', { again: 8000 });
  }

  function byView(hand) {
    mode = 'turn';
    byHand = hand ? 'hand' : 'view';
    seenHand = hand ? 1 : 0;
    stage = null;
    half = false;
    lastShot = moved = current?.now ?? start;
    say(hand ? 'Du drehst ihn in der Hand, das geht auch. Dreh ihn langsam und zeig mir alle Seiten.' : 'Geh jetzt langsam um den Gegenstand herum. Ich mache die Bilder selbst.', { urgent: true, again: 0 });
  }

  // A picture of the empty underlay: one from above, one as the thing will be looked at.
  function empty({ now, heading, tilt, sharp, blank }) {
    if (blank) {
      if (now - moved > IDLE) say('Ich sehe nichts. Richte das Handy auf die leere Unterlage.', { again: 30000 });
      return null;
    }
    if (now - moved < 1500 || past.length < 5) return null;
    const low = empties === 1;
    if (tilt != null && (low ? tilt < 14 || tilt > 44 : tilt < 45)) {
      say(low ? 'Jetzt das Handy tiefer, so wie du den Gegenstand gleich ansehen willst.' : 'Halte das Handy höher und mehr nach unten.', { again: 6000 });
      return null;
    }
    const calm = heading == null || past.every((p) => Math.abs(apart(p.heading, heading)) < 3 && Math.abs(p.tilt - tilt) < 3);
    if (!calm || sharp < 0.8 * median(past.map((p) => p.sharp))) {
      if (now - moved > IDLE) say('Halte das Handy kurz ruhig.', { again: 6000 });
      return null;
    }
    mode = 'learn';
    return { id: null, empty: ++empties };
  }

  // Remembers whether it is too large or too small in the picture; that shows at once.
  function reached({ missing, cut, size }) {
    if (missing || (size === undefined && !cut)) return;
    reach = { value: cut ? 1 : size < 0.3 ? -1 : 0, at: current?.now ?? start };
  }

  // True if the thing is not where it was.
  function strayed(id, s) {
    if (byHand) return false;
    // Taken before it was noticed, but only looked at now.
    if (id !== null && stand.back(s) === false && ((mode === 'ask' && question.startsWith('moved')) || id <= until)) {
      if (mode === 'ask') spot = s;
      reject(id, 'moved');
      return true;
    }
    if (mode !== 'walk' || (id !== null && id <= until)) return false;
    const gone = stand.see(id, s);
    if (!gone) return false;
    spot = s;
    back = 0;
    for (const one of gone) if (one !== null) reject(one, 'moved');
    ask(patterned() ? 'moved' : 'movedPlain');
    return true;
  }

  return {
    greet() {
      ask('empty');
    },
    grounded(result) {
      if (mode !== 'learn') return;
      if (!result) {
        news.push({ underlay: false });
        return putThere(FREE);
      }
      if (empties === 1 && result.spots < BLAND) return ask('bland');
      grounded = true;
      moved = current.now;
      if (empties === 1 && current.tilt != null) {
        mode = 'ground';
        return say('Gut. Jetzt das Handy tiefer, so wie du den Gegenstand gleich ansehen willst.', { urgent: true, again: 0 });
      }
      putThere(PUT);
    },
    sense(sense) {
      const { now, heading, change } = sense;
      if (current?.heading != null && heading != null) {
        const step = apart(heading, current.heading);
        if (Math.abs(step) > 0.25) way = Math.abs(way) < 1 || Math.sign(step) === Math.sign(way) ? Math.sign(step) : way + 0.2 * Math.sign(step);
      }
      current = sense;
      past = [...past.filter((p) => now - p.now < 700), sense];
      from ??= heading;
      if (paused) {
        moved = lastShot = switched = now;
        return null;
      }
      if (['walk', 'turn'].includes(mode) && !resting && elsewhere(sense)) return null;
      if (mode === 'ground') return empty(sense);
      if (mode === 'wait') {
        proceed();
        return null; // the camera rested, see view()
      }
      if (mode === 'turn') return follow(sense) ?? null;
      if (mode !== 'walk') return null;
      // The view changes although the phone stays: it is the object that moves.
      if (!grounded && lying === 0 && stage.name === 'ring' && seenHand >= 2 && now - moved > 5000 && still() && change > 6) {
        byView(true);
        return null;
      }
      // No hand to be seen, or it was not recognised: better ask.
      if (!grounded && lying === 0 && stage.name === 'ring' && !asked.has('how') && now - moved > 9000 && still() && change > 6) {
        ask('how');
        return null;
      }
      return walk(sense) ?? null;
    },
    glimpsed({ missing, strange, cut, small, hand, light: bright, size, stand: where }) {
      if (paused) return;
      if (away && mode !== 'ask') {
        if (!missing && !strange) comeBack();
        return;
      }
      if (strange && mode === 'walk') return leave('look');
      seenHand = hand ? seenHand + 1 : 0;
      reached({ missing, cut, size });
      if (mode === 'ask' && question.startsWith('moved')) {
        if (where) spot = where;
        back = !hand && stand.back(where) ? back + 1 : 0;
        if (back >= 2) this.answer('yes');
        return;
      }
      if (mode === 'walk' && !hand && !missing) strayed(null, where);
      if (mode === 'ask' && ['turnover', 'another', 'side'].includes(question)) {
        // The hand came and went: it is done.
        if (hand) good = -1;
        else if (good === -1 && !missing) this.answer('yes');
        return;
      }
      if (mode !== 'look') return;
      // Is it held in the hand? Or has it just been put there?
      const held = seenHand >= 3 && !grounded;
      nothing = missing && grounded ? nothing + 1 : 0;
      if (nothing >= NOTHING) return ask('already');
      good = missing || cut || small || bright < DARK / 2 || (hand && !held) ? 0 : good + 1;
      if (good && spoken.text.startsWith('Ich sehe noch keinen')) say('Gut, ich sehe ihn. Halte das Handy so.', { again: 0 });
      if (missing) say('Ich sehe noch keinen Gegenstand. Er gehört in die Mitte.', { again: 12000 });
      else if (cut) {
        // Perhaps it is not the object that is too large.
        if (++cuts % 9 === 8 && !grounded) say('Passt er schon ganz ins Bild? Dann halte ich die Unterlage für einen Teil von ihm. Nimm eine andere, oder tippe auf Auslassen.', { urgent: true });
        else if (cuts % 9 < 6) say('Geh etwas weiter weg, er passt nicht ganz ins Bild.', { again: 9000 });
      }
      else if (small) say('Geh näher heran.', { again: 7000 });
      else if (bright < DARK / 2) say('Es ist zu dunkel. Mach mehr Licht an.', { again: 9000 });
      if (good < 2 && !held) return;
      if (missing || cut || small) return;
      from = null;
      if (current?.heading == null || held) return byView(held);
      const next = { ...ring('ring', RING, 0, 44), lying };
      stages.push(next);
      enter(next);
    },
    judged(id, { missing, strange, cut, small, hand, light: bright, crisp, inner, size, stand: where }) {
      const shot = shots.get(id);
      if (!shot || shot.ok === false) return;
      Object.assign(shot, { light: bright, inner });
      // Looked at during a rest, or after others were taken: the view now is another.
      const resolved = resting || mode === 'wait' || paused;
      const latest = !resolved && id === count;
      if (latest) reached({ missing, cut, size });
      if (hand) seenHand++;
      else seenHand = 0;
      const usual = all().filter((s) => s.ok && s.crisp).slice(-8).map((s) => s.crisp);
      const blurred = usual.length >= 4 && crisp < BLUR * median(usual);
      shot.crisp = crisp;
      const why = missing || strange ? 'missing' : blurred ? 'blurred' : cut ? 'cut' : hand && !byHand ? 'hand' : null;
      if (why) {
        reject(id, why);
        if (mode === 'done' || mode === 'ask') return;
        // Once may be a mistake of the recognition.
        misses = why === 'missing' ? misses + 1 : 0;
        // While the camera rests, nobody can point it anywhere.
        if (!resolved && (strange || misses > 1) && ['walk', 'turn'].includes(mode)) return leave('look');
        // Hands all the time, and the phone stays: people turn the object instead.
        if (why === 'hand' && !grounded && shot.stage?.name === 'ring' && seenHand >= 2 && still()) return byView(true);
        // Said together when it goes on.
        if (resolved) spoiled++;
        else say(`Auf ${latest ? 'dem letzten Bild' : 'einem Bild von vorhin'} ${WRONG[why][0]}. Ich mache es noch einmal.`, { urgent: true });
        return;
      }
      shot.ok = true;
      misses = 0;
      if (shot.mark === mark && !hand && strayed(id, where)) return;
      if (small && latest) say('Geh ruhig etwas näher heran.', { again: 20000 });
      if (bright < DARK && !resolved) say('Es ist recht dunkel. Mehr Licht würde helfen.', { again: 60000 });
      // Taken again because of the light: keep the better one.
      const old = shot.stage?.name === 'light' && light?.get(shot.cell);
      if (!old) return;
      const before = shots.get(old);
      if (bright > before.light * 1.25) {
        before.ok = false;
        news.push({ drop: [old] });
        shot.stage = before.stage;
        before.stage.cells[before.cell].shot = id;
      }
    },
    calculated(result) {
      known = result;
      const found = new Map(result.shots.map((s) => [s.id, s]));
      const seen = all().filter((s) => s.ok !== false && found.has(s.id));
      for (const s of seen) Object.assign(s, { placed: found.get(s.id).placed, around: found.get(s.id).around });
      // Too little to go by shows early, or it would all be in vain.
      const fine = seen.filter((s) => found.get(s.id).linked).length;
      if ((mode === 'walk' || mode === 'turn') && !asked.has('pattern') && lying === 0 && seen.length >= 5 && seen.length < 12 && fine < 0.5 * seen.length) return ask('pattern');
      locate(seen);
      const placed = seen.filter((s) => s.placed).length;
      if (byHand || placed < 5 || placed < 0.5 * seen.length) return;
      // Still without a place although others came after it: of no use.
      const latest = Math.max(...seen.map((s) => s.id));
      for (const s of seen) {
        if (s.placed || s.lying !== lying) continue;
        if (latest - s.id >= LOST && s.lying === 0) reject(s.id, 'lost');
      }
    },
    answer(key) {
      if (key === 'here') {
        if (!away) return;
        news.push({ trust: true });
        return comeBack();
      }
      if (mode !== 'ask') return;
      const name = question;
      const yes = key === 'yes';
      question = null;
      mode = 'wait';
      if (name === 'empty' || name === 'bland' || name === 'already') {
        if (yes) return showEmpty();
        if (name !== 'already') news.push({ underlay: (grounded = false) });
        return putThere(name === 'already' ? PUT : FREE);
      }
      if (name.startsWith('moved')) {
        if (key === 'again') return restart(PUT);
        until = count;
        if (!yes) {
          // Nobody can tell which place the pictures not yet looked at show.
          for (const s of all()) if (s.ok === null) reject(s.id, 'moved');
          shifted();
        }
        spot = null;
        return enter(stage, `${yes ? 'Danke.' : 'Gut, er bleibt so.'} Jetzt bitte nicht mehr bewegen. Es geht weiter.`);
      }
      if (name === 'more') return yes ? ask('another') : finish();
      if (name === 'retry') return yes ? ask('side') : finish();
      if (name === 'how') return yes ? byView(true) : enter(stage);
      if (name === 'pattern' && yes) {
        restart('Gut.');
        return ask('empty');
      }
      if (name === 'pattern') return byHand ? byView(byHand === 'hand') : enter(stage);
      if (name === 'hollow') {
        hollow = yes;
        news.push({ hollow: yes });
      }
      if (name === 'lining') lined = yes;
      if (name === 'light' && yes) {
        light = new Map(dark().map((s) => [s.cell, s.id]));
        turn++;
        shift += 180; // about; the calculation finds out exactly
      }
      if (name === 'under' && yes) {
        good = 0;
        return ask('turnover');
      }
      if (name === 'turnover' || name === 'another' || name === 'side') {
        lying++;
        shifted();
        zero = null;
        shift = 0;
        turn++;
        const next = { ...ring('under', 14, 8, 52), lying };
        stages.push(next);
        return enter(next);
      }
      proceed();
    },
    // Leaves out what is being asked for.
    skip() {
      if (mode === 'ground' || mode === 'learn') return putThere(grounded ? PUT : FREE);
      if (mode === 'look') {
        good = 2;
        return this.glimpsed({ light: 255, hand: seenHand > 0 });
      }
      if (mode === 'turn') return proceed();
      if (mode === 'wait') waiting = -PATIENCE;
      if (mode !== 'walk') return;
      for (const c of stage.cells) if (c.shot === null) c.given = true;
      stage.closed = true;
      proceed();
    },
    pause(yes) {
      if (yes === paused || mode === 'done') return;
      paused = yes;
      if (yes) return;
      away = null;
      doubt = 0;
      past = [];
      // Whatever was said last, perhaps during the pause, still holds.
      if (resting && unseen() <= CAUGHT) resting = false;
      const on = ['walk', 'turn'].includes(mode) && !resting;
      say(on ? ON + found() : resting || mode === 'wait' ? REST : spoken.text, { urgent: true, again: 0 });
    },
    get paused() {
      return paused;
    },
    get away() {
      return ['walk', 'turn'].includes(mode) ? away : null;
    },
    finish,
    // Why a picture is of no use, or undefined.
    why: (id) => shots.get(id)?.why,
    heed() {
      const list = news;
      news = [];
      return list;
    },
    get mode() {
      return mode;
    },
    view() {
      const rest = paused || mode === 'wait' || (mode === 'walk' && resting) ? unseen() : null;
      const to = target();
      const move = mode === 'ask' ? QUESTIONS[question].move ?? null : mode === 'look' ? 'put' : mode === 'turn' && byHand === 'hand' ? 'turn' : null;
      const rings = stages.filter((s) => s.lying === lying && s.name !== 'light');
      const list = alive();
      return {
        mode,
        paused,
        away: this.away,
        question: paused ? null : mode === 'ask' ? QUESTIONS[question] : this.away && rest === null ? AWAY : null,
        // While it calculates, nothing is taken and the camera may rest: how many pictures
        // are still to be looked at; otherwise null.
        rest,
        // How the thing may be moved now, null: it must not be; and where it belongs, seen
        // from here: [to the right, away], in its own widths.
        move,
        way: move === 'back' ? stand.way(spot) : null,
        // 1: too close, go further away, -1: too far.
        reach: (current?.now ?? start) - reach.at < 6000 && ['look', 'walk', 'turn'].includes(mode) ? reach.value : 0,
        // Degrees to the place where the next picture is taken.
        off: to && rest === null && !this.away ? Math.hypot(single(stage) ? 0 : to.by, 1.5 * outside(stage)) : null,
        stage: stage?.name ?? null,
        lying,
        taken: list.length,
        placed: list.filter((s) => s.placed).length,
        to: to && { ...to, tilt: current.tilt < stage.low ? 1 : current.tilt > stage.high ? -1 : 0, low: stage.low, high: stage.high },
        // How steeply the camera looks down, degrees.
        tilt: current?.tilt ?? null,
        here: zero === null || current?.heading == null ? null : relative(current.heading),
        // up: how high above the table the ring lies, degrees.
        rings: rings.map((s) => ({ name: s.name, up: (s.low + s.high) / 2, now: s === stage, cells: s.cells.map((c) => ({ angle: c.angle, state: c.shot !== null ? (shots.get(c.shot)?.placed ? 'placed' : 'taken') : c.given ? 'given' : 'open' })) })),
        share: mode === 'turn' ? Math.min(1, list.length / TURNS) : stage ? 1 - open(stage).length / stage.cells.length : 0,
      };
    },
  };

  // Has the phone hardly gone anywhere since the last picture?
  function still() {
    return current?.heading != null && from !== null && Math.abs(apart(current.heading, from)) < 12;
  }

  // The sensor drifts, and nobody walks in a perfect circle: the calculation knows better
  // where pictures were taken. Holes it finds are opened again.
  function locate(seen) {
    const list = seen.filter((s) => s.placed && s.around !== null && s.around !== undefined && s.heading != null && s.lying === 0);
    if (lying > 0) return;
    // Heading is measured clockwise, `around` the other way.
    const level = list.filter((s) => s.tilt < 60);
    const first = level.filter((s) => s.turn === 0).slice(0, 8);
    if (first.length < 6) return;
    const offset = middleAngle(first.map((s) => s.around + s.heading));
    // How far the sensor, or the object with what it lies on, has turned since.
    const later = level.filter((s) => s.turn === turn).slice(-8);
    if (later.length >= 3) shift = mod(middleAngle(later.map((s) => offset - s.around - s.heading)), 360);
    const main = stages.find((s) => s.name === 'ring');
    if (!main || !complete(main) || main.checked || main.closed) return;
    const members = main.cells.map((c) => shots.get(c.shot)).filter(Boolean);
    if (members.some((s) => !s.placed || s.around == null)) return;
    main.checked = true;
    const at = members.map((s) => mod(offset - s.around - zero, 360)).sort((a, b) => a - b);
    at.forEach((a, i) => {
      const gap = mod((at[i + 1] ?? at[0] + 360) - a, 360) || 360;
      if (gap <= 2.2 * main.step) return;
      for (let g = a + main.step; g < a + gap - main.step / 2; g += main.step) main.cells.push({ angle: mod(g, 360), shot: null, tries: 1, given: false });
    });
  }
}
