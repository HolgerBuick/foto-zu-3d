// Remembers what the thing and its surroundings look like, to tell at once, without the
// slow recognition, whether the camera points there at all: only colours and how much
// pattern there is count, not where they are. So it takes far less than a millisecond
// and does not mind how the phone is held.
const [Y, U, V, T] = [4, 9, 9, 4]; // steps of brightness, of both colours, of pattern
const PLAIN = 5; // of 255; a view with less difference in it shows nothing
const BLACK = 14;
const KEPT = 80;
const STEP = 2; // only every second pixel each way
const KNOWN = 0.6; // so much must a view have in common with one of the pictures
const STRANGE = 0.5; // less is something else; real videos: 1 in 200 wrongly
const OTHER = 0.3; // the same for the colours of the thing alone, which vary more

// rgba: a picture about 160 wide; mask: only this counts, else the middle part.
// Returns { list, blank: dark or without anything to be seen }.
export function impression({ rgba, width, height }, mask = null) {
  const list = new Float32Array(Y * U * V * T);
  const step = mask ? Math.max(1, Math.round(Math.max(width, height) / 160)) : STEP;
  const [x0, y0] = mask ? [1, 1] : [Math.round(width * 0.12), Math.round(height * 0.12)];
  const grey = (i) => 0.3 * rgba[i] + 0.59 * rgba[i + 1] + 0.11 * rgba[i + 2];
  let [n, sum, squares] = [0, 0, 0];
  for (let y = y0; y < height - y0; y += step) {
    for (let x = x0; x < width - x0; x += step) {
      if (mask && !mask[y * width + x]) continue;
      const g = grey((y * width + x) * 4);
      n++;
      sum += g;
      squares += g * g;
    }
  }
  if (!n) return { list, blank: true };
  const mean = sum / n;
  // The camera makes the picture brighter or darker as it likes.
  const gain = 110 / Math.max(25, mean);
  for (let y = y0; y < height - y0; y += step) {
    for (let x = x0; x < width - x0; x += step) {
      if (mask && !mask[y * width + x]) continue;
      const i = (y * width + x) * 4;
      const g = grey(i);
      const rough = mask ? 0 : (Math.abs(grey(i + 4) - grey(i - 4)) + Math.abs(grey(i + width * 4) - grey(i - width * 4))) * gain;
      const t = rough < 12 ? 0 : rough < 30 ? 1 : rough < 70 ? 2 : 3;
      // Shared between neighbouring steps, or a little more light would change everything.
      const p = Math.max(0, Math.min(Y - 1.001, (g * gain) / 64 - 0.5));
      const q = Math.max(0, Math.min(U - 1.001, ((rgba[i + 2] - g) * gain) / 15 + 4));
      const r = Math.max(0, Math.min(V - 1.001, ((rgba[i] - g) * gain) / 15 + 4));
      const [a, b, c] = [p | 0, q | 0, r | 0];
      const [u, v, w] = [p - a, q - b, r - c];
      const at = ((a * U + b) * V + c) * T + t;
      const up = U * V * T;
      list[at] += ((1 - u) * (1 - v) * (1 - w)) / n;
      list[at + T] += ((1 - u) * (1 - v) * w) / n;
      list[at + V * T] += ((1 - u) * v * (1 - w)) / n;
      list[at + V * T + T] += ((1 - u) * v * w) / n;
      list[at + up] += (u * (1 - v) * (1 - w)) / n;
      list[at + up + T] += (u * (1 - v) * w) / n;
      list[at + up + V * T] += (u * v * (1 - w)) / n;
      list[at + up + V * T + T] += (u * v * w) / n;
    }
  }
  return { list, blank: mean < BLACK || (!mask && Math.sqrt(Math.max(0, squares / n - mean ** 2)) < PLAIN) };
}

// What both have in common, 0..1.
export function alike(a, b) {
  let sum = 0;
  for (let i = 0; i < a.list.length; i++) sum += Math.min(a.list[i], b.list[i]);
  return sum;
}

// Views are those of the whole picture, things those within its outline.
export function createMemory() {
  let views = [];
  let things = []; // { ...impression, lies }
  let trusted = 0;
  const most = (list, one) => list.reduce((m, o) => Math.max(m, alike(o, one)), 0);
  const keep = (list, one) => [...list, one].slice(-KEPT);
  return {
    // The camera shows the thing now, that much is certain; thing: see below.
    add(view, thing = null) {
      if (!view.blank) views = keep(views, view);
      if (thing) things = keep(things, thing);
    },
    // Does the camera point there? true, false, or null if that is not clear.
    knows(view) {
      if (view.blank) return false;
      if (!views.length) return null;
      const share = most(views, view);
      return share >= KNOWN ? true : share < STRANGE ? false : null;
    },
    // What was recognised; lies: whether the underlay was found there.
    thing: (photo, mask) => ({ ...impression(photo, mask), lies: Boolean(photo.lies) }),
    // Is this something else than before? Whatever is in the middle gets recognised, be it
    // a cushion.
    strange(view, thing) {
      if (trusted) return trusted--, false;
      if (thing.lies || !views.length) return false;
      const share = things.length ? most(things, thing) : 1;
      if (things.length >= 5 && share < OTHER) return true;
      if (share >= KNOWN) return false;
      const usual = things.length >= 5 && things.filter((t) => t.lies).length > 0.8 * things.length;
      return usual || most(views, view) < STRANGE;
    },
    // It may look different now, or people say it is there.
    trust: () => (trusted = 2),
    clear() {
      views = [];
      things = [];
      trusted = 0;
    },
  };
}
