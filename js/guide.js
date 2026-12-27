// The talking guide: watches through the camera, says what to do, takes the pictures by
// itself and calculates along. What to do next is decided in director.js, from where
// pictures were taken is found in sfm/early.js; this connects them with camera, voice
// and display.
import { beep } from './capture.js';
import { createDirector } from './director.js';
import { difference, glance } from './frames.js';
import { boundingBox } from './segment.js';
import { voice } from './voice.js';

const EVERY = 80; // ms between two looks at the camera
const GLIMPSE = 700; // ms between two closer looks while nothing is taken
const SHAPE = 5; // pictures between two previews

const COLOURS = { open: '#ffffff38', taken: '#ffd166', placed: '#4ade80', given: '#ffffff14' };

// What a picture shows, see judged() in director.js.
export function survey({ width, height, rgba, hand }, mask) {
  const box = boundingBox(mask, width, height);
  if (!box || box.area < width * height * 0.002) return { missing: true, light: 0, crisp: 0, hand: false };
  const grey = (i) => 0.3 * rgba[i * 4] + 0.55 * rgba[i * 4 + 1] + 0.15 * rgba[i * 4 + 2];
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
    small: Math.max((box.x1 - box.x0) / width, (box.y1 - box.y0) / height) < 0.22,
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

// The rings of pictures seen from above, with the person always at the bottom.
function drawMap(canvas, { rings, here, to, share, mode }) {
  const side = canvas.width;
  const c = canvas.getContext('2d');
  const RAD = Math.PI / 180;
  c.clearRect(0, 0, side, side);
  c.save();
  c.translate(side / 2, side / 2);
  if (!rings.length || here === null) {
    c.lineWidth = side * 0.09;
    c.strokeStyle = COLOURS.open;
    c.beginPath();
    c.arc(0, 0, side * 0.4, 0, 7);
    c.stroke();
    c.strokeStyle = COLOURS.taken;
    c.beginPath();
    c.arc(0, 0, side * 0.4, -Math.PI / 2, -Math.PI / 2 + share * 2 * Math.PI);
    c.stroke();
    return c.restore();
  }
  const radius = { ring: 0.4, under: 0.4, low: 0.47, high: 0.29, inside: 0.18, top: 0, underTop: 0 };
  for (const { name, cells, now } of rings) {
    const r = radius[name] * side;
    c.globalAlpha = now || mode !== 'walk' ? 1 : 0.6;
    for (const { angle, state } of cells) {
      c.fillStyle = c.strokeStyle = COLOURS[state];
      c.beginPath();
      if (!r) {
        c.arc(0, 0, side * 0.07, 0, 7);
        c.fill();
        continue;
      }
      // The heading grows when walking to the left; on the map that is clockwise.
      const a = Math.PI / 2 + (angle - here) * RAD;
      const half = (Math.PI / cells.length) * 0.8;
      c.lineWidth = side * 0.075;
      c.arc(0, 0, r, a - half, a + half);
      c.stroke();
    }
  }
  c.globalAlpha = 1;
  // The person.
  c.fillStyle = '#7aa5ff';
  c.beginPath();
  c.moveTo(0, side * 0.36);
  c.lineTo(-side * 0.06, side * 0.49);
  c.lineTo(side * 0.06, side * 0.49);
  c.fill();
  if (to && Math.abs(to.by) > 6) {
    const a = Math.PI / 2 + to.by * RAD;
    c.strokeStyle = 'white';
    c.lineWidth = side * 0.02;
    c.beginPath();
    c.arc(0, 0, side * 0.485, Math.min(a, Math.PI / 2), Math.max(a, Math.PI / 2));
    c.stroke();
  }
  c.restore();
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
  const turn = () => {
    timer = requestAnimationFrame(turn);
    if (!mesh) return;
    mesh.rotation.y = performance.now() / 2500;
    renderer.render(scene, camera);
  };
  turn();
  return {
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

// ui: { text, map, arrow, answers, skip, shape }, elements; fov: picture angle, degrees.
// compass(): { heading, tilt } now, degrees or null.
// take({ lying, lined }): takes a picture and keeps it, returns a promise for it.
// glimpse(): a picture that is not kept. look(photo): finds the object, returns a promise
// for { mask }; fills photo.hand. drop(photos), restart(): pictures that are of no use.
// hollow(yes): what people said. done(): everything is there.
export function startGuide({ video, ui, fov, compass, take, glimpse, look, drop, restart, hollow, done }) {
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
      else made.show(model);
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
      if (wish.show) ui.text.textContent = wish.show;
      if (wish.drop) {
        drop(wish.drop.map((id) => photos.get(id)).filter(Boolean));
        for (const id of wish.drop) photos.delete(id);
        numbers.drop(wish.drop);
        if (!finished) beep(300);
      }
      if ('lying' in wish) lying = wish.lying;
      if ('lined' in wish) lined = wish.lined;
      if ('hollow' in wish) hollow(wish.hollow);
      if (wish.restart) {
        photos.clear();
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
    drawMap(ui.map, view);
    ui.map.dataset.view = JSON.stringify(view);
    ui.map.setAttribute('aria-label', `${view.taken} Bilder`);
    const { to } = view;
    ui.arrow.textContent = !to ? '' : to.tilt > 0 ? '↑' : to.tilt < 0 ? '↓' : Math.abs(to.by) < 8 ? '' : to.by < 0 ? '→' : '←';
    ui.skip.hidden = !['walk', 'turn', 'look', 'wait'].includes(view.mode);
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

  async function shoot(id) {
    const { mode } = director;
    const mark = { lying, lined };
    beep(880);
    looking++;
    try {
      const photo = await take(mark);
      if (over) return;
      photos.set(id, photo);
      const { mask } = await look(photo);
      if (over || photos.get(id) !== photo) return;
      const found = survey(photo, mask);
      director.judged(id, found);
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
    if (glimpsing || looking || now - glimpsed < GLIMPSE) return;
    glimpsing = true;
    try {
      const photo = await glimpse();
      const { mask } = await look(photo);
      if (over) return;
      const found = survey(photo, mask);
      director.glimpsed({ ...found, cut: found.clipped });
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
    const seen = glance(video, w, h);
    const wanted = director.sense({ now, ...compass(), sharp: seen.sharp, change: Math.min(255, difference(seen, last)) });
    if (wanted) {
      last = seen;
      shot = now;
      shoot(wanted.id);
    } else if (['look', 'ask'].includes(director.mode) || now - shot > 4000) peek(now);
    act();
  }

  ui.skip.onclick = () => {
    director.skip();
    act();
  };
  director.greet();
  act();
  watch();
  return {
    // Enough, people say.
    finish() {
      director.finish();
      act();
    },
    stop() {
      over = true;
      clearTimeout(timer);
      numbers.stop();
      preview?.then((p) => p.stop()).catch(() => {});
      ui.answers.hidden = ui.shape.hidden = true;
      if (!finished) voice.quiet();
    },
  };
}
