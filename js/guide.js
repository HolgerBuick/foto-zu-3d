// The talking guide: watches through the camera, says what to do, takes the pictures by
// itself and calculates along. What to do next is decided in director.js, from where
// pictures were taken is found in sfm/early.js; this connects them with camera, voice
// and display.
import { beep } from './capture.js';
import { createDirector, WRONG } from './director.js';
import { difference, glance } from './frames.js';
import { createMemory, impression } from './memory.js';
import { cue, drawRose } from './rose.js';
import { boundingBox } from './segment.js';
import { cutout } from './show.js';
import { createTuner } from './tuner.js';
import { voice } from './voice.js';

const EVERY = 80; // ms between two looks at the camera
const GLIMPSE = 700; // ms between two closer looks while nothing is taken
const QUIET = 2000; // ms without a picture before looking closer in between
const SHAPE = 5; // pictures between two previews

// Whether the thing may be moved now, see view() in director.js.
const TOUCH = {
  put: 'Gegenstand hinstellen',
  under: 'Unterlage tauschen',
  in: 'Zeitung hineinlegen',
  out: 'Wegnehmen',
  round: 'Mitsamt der Unterlage drehen',
  over: 'Umdrehen erlaubt',
  back: 'Zurückschieben',
  turn: 'In der Hand drehen',
};

// What a picture shows, see judged() in director.js.
export function survey({ width, height, rgba, hand }, mask) {
  const box = boundingBox(mask, width, height);
  if (!box || box.area < width * height * 0.002) return { missing: true, light: 0, crisp: 0, hand: false };
  const grey = (i) => 0.3 * rgba[i * 4] + 0.55 * rgba[i * 4 + 1] + 0.15 * rgba[i * 4 + 2];
  const size = Math.max((box.x1 - box.x0) / width, (box.y1 - box.y0) / height);
  const edges = [box.x0 < 2, box.y0 < 2, box.x1 > width - 3, box.y1 > height - 3].filter(Boolean).length;
  let [light, n, crisp, looked, held] = [0, 0, 0, 0, 0];
  for (let y = 2; y < height - 2; y += 2) {
    for (let x = 2; x < width - 2; x += 2) {
      const i = y * width + x;
      crisp += (4 * grey(i) - grey(i - 1) - grey(i + 1) - grey(i - width) - grey(i + width)) ** 2;
      looked++;
      if (hand?.[i]) held++;
      if (!mask[i]) continue;
      light += grey(i);
      n++;
    }
  }
  // Pattern in the middle: where one looks into a cup.
  const [cx, cy] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
  const [rx, ry] = [(box.x1 - box.x0) * 0.22, (box.y1 - box.y0) * 0.22];
  let [busy, all] = [0, 0];
  for (let y = Math.ceil(cy - ry); y < cy + ry - 6; y += 7) {
    for (let x = Math.ceil(cx - rx); x < cx + rx - 6; x += 7) {
      let [sum, squares, across, down] = [0, 0, 0, 0];
      for (let b = -3; b <= 3; b++) {
        for (let a = -3; a <= 3; a++) {
          const v = grey((y + 3 + b) * width + x + 3 + a);
          sum += v;
          squares += v * v;
          across += v * a;
          down += v * b;
        }
      }
      all++;
      // What is left once an even change of light is taken away.
      if (squares / 49 - (sum / 49) ** 2 - (across ** 2 + down ** 2) / (196 * 49) > 16) busy++;
    }
  }
  return {
    missing: false,
    cut: edges > 1,
    clipped: edges > 0,
    size,
    small: size < 0.22,
    hand: held > 0.004 * looked,
    light: light / Math.max(1, n),
    crisp: crisp / looked,
    inner: all ? busy / all : 1,
  };
}

// The calculation that runs along; add() and drop() return nothing, news come by tell().
function calculator(tell) {
  let worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const queue = [];
  let busy = false;
  let first = true;
  let since = 0;
  const stop = () => {
    worker?.terminate();
    worker = null;
  };
  // Only an extra: without it, the guide goes by the phone's sensor alone.
  worker.onerror = (event) => (event.preventDefault(), stop());
  worker.onmessage = ({ data }) => {
    if (data.error) return console.warn(data.error), stop();
    if (!('done' in data)) return;
    busy = false;
    tell(data.done);
    next();
  };
  function next() {
    if (busy || !queue.length || !worker) return;
    busy = true;
    const job = queue.shift();
    if (job.add) since++;
    // Only if there is time.
    const shape = since >= SHAPE && !queue.length;
    if (shape) since = 0;
    worker.postMessage({ name: 'early', job: { ...job, restart: first, shape } });
    first = false;
  }
  return {
    add: (add) => (queue.push({ add }), next()),
    drop(ids) {
      for (let k = queue.length; k--; ) if (ids.includes(queue[k].add?.id)) queue.splice(k, 1);
      queue.push({ drop: ids });
      next();
    },
    restart() {
      queue.length = 0;
      first = true;
    },
    stop,
  };
}

// A small turning model of what is known so far.
async function createPreview(canvas) {
  const THREE = await import('three');
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const side = canvas.clientWidth || 110;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(side, side, false);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 20);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true });
  let mesh = null;
  let timer = 0;
  let resting = false;
  const turn = () => {
    if (!resting) timer = requestAnimationFrame(turn);
    if (!mesh) return;
    mesh.rotation.y = performance.now() / 2500;
    renderer.render(scene, camera);
  };
  turn();
  return {
    // Stands still while something more important is calculated.
    rest(yes) {
      if (yes === resting) return;
      resting = yes;
      if (!yes) turn();
    },
    show({ positions, normals, indices, colours, radius }) {
      const shape = new THREE.BufferGeometry();
      shape.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      shape.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      shape.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      shape.setIndex(new THREE.BufferAttribute(indices, 1));
      for (let i = 0; i < colours.length; i++) colours[i] **= 2.2; // colours are mixed as light
      if (mesh) {
        scene.remove(mesh);
        mesh.geometry.dispose();
      }
      mesh = new THREE.Mesh(shape, material);
      scene.add(mesh);
      camera.position.set(0, radius * 1.6, radius * 3.4);
      camera.lookAt(0, 0, 0);
    },
    stop() {
      cancelAnimationFrame(timer);
      mesh?.geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}

// ui: { text, map, touch, answers, skip, pause, shape, rest, culprit }, elements; fov: picture angle, degrees.
// compass(): { heading, tilt } now, degrees or null.
// take({ lying, lined }): takes a picture and keeps it, returns a promise for it.
// glimpse(): a picture that is not kept. look(photo): finds the object, returns a promise
// for { mask, stand }, stand: see stand.js; fills photo.hand. learn(photo, first): shows
// the empty underlay, returns a promise for { spots, fits } or null; unlearn(): forgets it.
// drop(photos), restart(): pictures that are of no use.
// hollow(yes): what people said. done(): everything is there.
export function startGuide({ video, ui, fov, compass, take, glimpse, look, learn, unlearn, drop, restart, hollow, done }) {
  const director = createDirector({ now: performance.now() });
  const photos = new Map(); // id: photo
  let lying = 0;
  let lined = false;
  let over = false;
  let timer = 0;
  let last = null; // what the camera showed when the last picture was taken
  let glimpsing = false;
  let glimpsed = 0;
  let looking = 0; // pictures being looked at
  let asked = null;
  let preview = null;
  let finished = false;
  let resting = false; // the camera picture stands still, so that all power goes into the calculation
  let ready = true; // the camera shows what is there now
  const tuner = createTuner();
  let shown = 0; // timer that takes the picture of no use away again
  const memory = createMemory();
  let seen = null; // what the camera shows now: glance() with { view }, see memory.js
  let touch; // what was last said about moving it
  let thing = null; // where it was last found in the picture: { x, y, size }, 0..1 of it
  let dome = null; // where the half globe is drawn, following that smoothly
  const count = { of: 0, left: 0, since: 0, each: 1500 }; // pictures looked at in a rest

  const numbers = calculator((result) => {
    if (over) return;
    for (const [id, photo] of photos) photo.early = result.cameras[id] ? { ...result.cameras[id], plain: result.plain } : null;
    director.calculated(result);
    if (result.model) show(result.model);
    act();
  });

  async function show(model) {
    try {
      ui.shape.hidden = false;
      preview ??= createPreview(ui.shape);
      const made = await preview;
      if (over) made.stop();
      else {
        made.show(model);
        made.rest(resting);
      }
    } catch (error) {
      console.warn(error); // only an extra
      ui.shape.hidden = true;
    }
  }

  // Does what the director wants done.
  function act() {
    for (const { say, urgent, ...wish } of director.heed()) {
      if (say) {
        ui.text.textContent = say;
        voice.say(say, urgent);
      }
      if (wish.underlay === false) unlearn();
      if (wish.show) ui.text.textContent = wish.show;
      if (wish.drop) {
        drop(wish.drop.map((id) => photos.get(id)).filter(Boolean));
        for (const id of wish.drop) photos.delete(id);
        numbers.drop(wish.drop);
        if (!finished) beep(300);
      }
      if ('lying' in wish) lying = wish.lying;
      if ('lined' in wish) lined = wish.lined;
      if ('lying' in wish || 'lined' in wish) memory.trust();
      if (wish.trust && seen) {
        memory.trust();
        memory.add(seen.view);
      }
      if ('hollow' in wish) hollow(wish.hollow);
      if (wish.restart) {
        photos.clear();
        memory.clear();
        numbers.restart();
        restart();
      }
      if (wish.done) {
        finished = true;
        beep(1320);
        // Let the last sentence begin before everything closes.
        setTimeout(() => !over && done(), 1200);
      }
    }
    draw();
  }

  function draw() {
    const view = director.view();
    rest(finished ? null : view.rest, view.paused);
    if (!resting) drawRose(ui.map, view, globePlace());
    signal(view);
    ui.map.dataset.view = JSON.stringify(view);
    ui.map.setAttribute('aria-label', `${view.taken} Bilder. ${cue(view)}`);
    ui.pause.textContent = view.paused ? 'Weiter' : 'Pause: Handy ablegen';
    ui.pause.classList.toggle('primary', view.paused);
    ui.pause.hidden = finished;
    ui.skip.hidden = view.paused || (resting && view.mode === 'walk') || !['walk', 'turn', 'look', 'wait', 'ground', 'learn'].includes(view.mode);
    if (asked === view.question) return;
    asked = view.question;
    ui.answers.hidden = !asked;
    ui.answers.replaceChildren(...(asked?.answers ?? []).map(([key, label], k) => {
      const button = document.createElement('button');
      button.textContent = label;
      button.dataset.answer = key;
      if (!k) button.className = 'primary';
      button.onclick = () => {
        beep(660);
        director.answer(key);
        act();
      };
      return button;
    }));
  }

  // Where the object was found, for the half globe over it.
  function sighted({ width, height }, mask) {
    const box = boundingBox(mask, width, height);
    if (!box) return;
    thing = { x: (box.x0 + box.x1) / 2 / width, y: (box.y0 + box.y1) / 2 / height, size: Math.max(box.x1 - box.x0, box.y1 - box.y0) / Math.max(width, height) };
  }

  // Place and size of the half globe in the compass canvas, measured from its middle.
  function globePlace() {
    const { videoWidth: w, videoHeight: h } = video;
    const [map, view] = [ui.map.getBoundingClientRect(), video.getBoundingClientRect()];
    if (!w || !map.width) return undefined;
    const scale = Math.min(view.width / w, view.height / h); // the picture is shown whole
    const unit = ui.map.width / map.width;
    const found = thing ?? { x: 0.5, y: 0.5, size: 0.4 };
    const side = ui.map.width;
    const radius = Math.max(0.22 * side, Math.min(0.42 * side, 0.75 * found.size * Math.max(w, h) * scale * unit));
    const within = (v) => Math.max(-0.25 * side, Math.min(0.25 * side, v));
    const want = {
      x: within((view.left + view.width / 2 + (found.x - 0.5) * w * scale - map.left - map.width / 2) * unit),
      // Its foot is below the middle of the object.
      y: within((view.top + view.height / 2 + (found.y - 0.5) * h * scale - map.top - map.height / 2) * unit + 0.25 * radius),
      radius,
    };
    dome = dome ? { x: dome.x + 0.25 * (want.x - dome.x), y: dome.y + 0.25 * (want.y - dome.y), radius: dome.radius + 0.15 * (want.radius - dome.radius) } : want;
    return dome;
  }

  // How far the looking has come during a rest; within a picture the bar creeps on.
  function progress(left, begins) {
    const now = performance.now();
    if (begins) Object.assign(count, { of: left, left, since: now });
    if (left < count.left) {
      count.each = (now - count.since) / (count.left - left);
      Object.assign(count, { left, since: now });
    }
    count.of = Math.max(count.of, left);
    const bar = ui.rest.querySelector('progress');
    // Nothing left to count: the rest is calculating.
    if (!left) return bar.removeAttribute('value');
    bar.value = (count.of - left + Math.min(0.9, (now - count.since) / Math.max(300, count.each))) / count.of;
  }

  // left: pictures still to be looked at before it goes on, null: no rest; wanted: by
  // people, who then say themselves when it goes on.
  function rest(left, wanted) {
    const now = left !== null;
    if (now) {
      progress(left, !resting);
      const work = left > 1 ? `Ich schaue mir noch ${left} Bilder an.` : left ? 'Ich schaue mir noch ein Bild an.' : wanted ? 'Tippe auf Weiter, wenn du so weit bist.' : 'Ich rechne aus, von wo die Bilder sind.';
      const text = `${work} Das Handy darfst du ablegen${touch === 'still' ? ', den Gegenstand bitte nicht bewegen' : ''}.`;
      if (ui.rest.lastElementChild.textContent !== text) ui.rest.lastElementChild.textContent = text;
      // Also after coming back to the app, which starts it.
      if (!video.paused) video.pause();
    }
    if (now === resting) return;
    resting = now;
    ui.rest.hidden = !now;
    ui.rest.querySelector('figure').hidden = true;
    ui.culprit.hidden = true;
    ui.map.hidden = now;
    preview?.then((p) => p.rest(now)).catch(() => {});
    if (finished) return;
    tuner.signal(now ? 'rest' : 'on');
    if (!now) wake();
  }

  // The camera again; until it shows a new picture, the old one must not be taken for it.
  function wake() {
    ready = false;
    const fresh = () => (ready = true);
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(fresh);
    else setTimeout(fresh, 500);
    video.play().catch((error) => console.warn(error));
  }

  // The picture that was just looked at, so that it is clear which one is talked about:
  // during a rest each of them, otherwise only one that is of no use.
  function picture(photo, mask, why) {
    const figure = resting ? ui.rest.querySelector('figure') : why ? ui.culprit : null;
    if (!figure) return;
    const small = cutout(photo, mask);
    const canvas = figure.querySelector('canvas');
    [canvas.width, canvas.height] = [small.width, small.height];
    canvas.getContext('2d').drawImage(small, 0, 0);
    figure.querySelector('figcaption').textContent = why ? `${WRONG[why][1]}: mache ich neu` : resting ? 'Dieses Bild passt' : '';
    figure.hidden = false;
    if (figure !== ui.culprit) return;
    clearTimeout(shown);
    shown = setTimeout(() => (ui.culprit.hidden = true), 4500);
  }

  // May it be moved? To be seen and to be heard, whenever that changes.
  function signal({ mode, move, off, reach, rest }) {
    tuner.tune({ off: finished ? null : off, reach, speaking: voice.speaking });
    if (rest !== null) return; // as before
    const state = move ?? (mode === 'walk' ? 'still' : '');
    if (state === touch) return;
    if (state === 'back') tuner.signal('moved');
    else if (state === 'still') tuner.signal('still');
    else if (state && state !== 'turn') tuner.signal('free');
    touch = state;
    ui.touch.hidden = !state;
    ui.touch.dataset.state = state === 'still' ? 'still' : state === 'back' ? 'back' : 'free';
    ui.touch.textContent = state === 'still' ? 'Gegenstand nicht bewegen' : TOUCH[state] ?? '';
  }

  // A picture of the empty underlay.
  async function ground(number) {
    beep(880);
    let found = null;
    try {
      found = await learn(glimpse(), number === 1);
    } catch (error) {
      console.warn(error);
    }
    if (over) return;
    director.grounded(found);
    act();
  }

  async function shoot(id) {
    const { mode } = director;
    const mark = { lying, lined };
    const { view } = seen;
    beep(880);
    looking++;
    try {
      const photo = await take(mark);
      if (over) return;
      photos.set(id, photo);
      const { mask, stand } = await look(photo);
      if (over || photos.get(id) !== photo) return;
      const found = { ...survey(photo, mask), stand };
      const sample = found.missing ? null : memory.thing(photo, mask);
      found.strange = sample !== null && memory.strange(view, sample);
      if (!found.missing && !found.strange) sighted(photo, mask);
      director.judged(id, found);
      picture(photo, mask, director.why(id));
      if (sample && photos.get(id) === photo && !found.strange && !found.cut) memory.add(view, sample);
      const { width, height, hand, rgba } = photo;
      if (photos.get(id) === photo && !found.missing) {
        act();
        if (photos.has(id)) numbers.add({ id, lying: mark.lying, turned: mode === 'turn', width, height, mask, hand, rgba, fov });
      }
    } catch (error) {
      // Not looked at: better kept than lost.
      console.warn(error);
      if (!over) director.judged(id, {});
    } finally {
      looking--;
      if (!over) act();
    }
  }

  async function peek(now) {
    if (glimpsing || looking || seen.view.blank || now - glimpsed < GLIMPSE) return;
    glimpsing = true;
    const { view } = seen;
    const { mode, away } = director;
    try {
      const photo = await glimpse();
      const { mask, stand } = await look(photo);
      // Since then the phone was turned away, or back: this says nothing about now.
      if (over || director.away !== away) return;
      const found = survey(photo, mask);
      found.strange = !found.missing && !['look', 'ask'].includes(mode) && memory.strange(view, memory.thing(photo, mask));
      if (!found.missing && !found.strange) sighted(photo, mask);
      // Before it begins it should fit in well; later the same holds as for the pictures.
      director.glimpsed({ ...found, stand, cut: director.mode === 'look' ? found.clipped : found.cut });
      // It has just been found, for the first time or again.
      if ((mode === 'look' && ['walk', 'turn'].includes(director.mode)) || (away && !director.away && !found.missing && !found.strange)) memory.add(view);
      act();
    } catch (error) {
      console.warn(error);
    } finally {
      glimpsing = false;
      glimpsed = performance.now();
    }
  }

  let shot = performance.now();
  function watch() {
    if (over) return;
    timer = setTimeout(watch, EVERY);
    const { videoWidth: w, videoHeight: h } = video;
    if (!w || finished || document.visibilityState !== 'visible') return;
    const now = performance.now();
    if (resting) {
      director.sense({ now, ...compass(), sharp: last?.sharp ?? 0, change: 0 });
      return act();
    }
    if (!ready) {
      if (video.paused) video.play().catch(() => {});
      return;
    }
    seen = glance(video, w, h);
    seen.view = impression(seen);
    const wanted = director.sense({
      now, ...compass(), sharp: seen.sharp, change: Math.min(255, difference(seen, last)), known: memory.knows(seen.view), blank: seen.view.blank,
    });
    if (wanted?.empty) ground(wanted.empty);
    else if (wanted) {
      last = seen;
      shot = now;
      shoot(wanted.id);
    } else if (director.away || ['look', 'ask'].includes(director.mode) || (['walk', 'turn'].includes(director.mode) && now - shot > QUIET)) peek(now);
    act();
  }

  ui.skip.onclick = () => {
    director.skip();
    act();
  };
  ui.pause.onclick = () => {
    beep(660);
    director.pause(!director.paused);
    if (director.paused) voice.say((ui.text.textContent = 'Pause. Ich mache keine Bilder, bis du auf Weiter tippst.'), true);
    act();
  };
  director.greet();
  act();
  watch();
  return {
    tuner,
    // Enough, people say.
    finish() {
      director.finish();
      act();
    },
    stop() {
      over = true;
      clearTimeout(timer);
      clearTimeout(shown);
      numbers.stop();
      tuner.stop();
      preview?.then((p) => p.stop()).catch(() => {});
      ui.answers.hidden = ui.shape.hidden = ui.touch.hidden = ui.rest.hidden = ui.culprit.hidden = true;
      ui.map.hidden = false;
      if (!finished) voice.quiet();
    },
  };
}
