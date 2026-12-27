// Where on its underlay the thing stands, and whether it has been moved. Small and quick,
// so that it can be done for every picture. Places are those of sfm/underlay.js.
const map = (H, [x, y, z]) => {
  const w = H[6] * x + H[7] * y + H[8] * z;
  return [(H[0] * x + H[1] * y + H[2] * z) / w, (H[3] * x + H[4] * y + H[5] * z) / w, w];
};

// One look at it. H: from the picture to the underlay; down: where down is, seen from
// the camera; mask: its outline. Returns { eye: the place right below the camera, to:
// the direction to the thing, near: how far its foot is, half: half its width }, or null.
export function sight({ width, height, fov, down }, mask, H) {
  if (!down || !H) return null;
  const f = Math.max(width, height) / 2 / Math.tan((fov * Math.PI) / 360);
  const eye = map(H, [down[0] * f + (down[2] * width) / 2, down[1] * f + (down[2] * height) / 2, down[2]]).slice(0, 2);
  // Whatever is above the ground hides a place further away, but in the same direction:
  // so the directions of its two sides are true, and so is its nearest place.
  const points = [];
  let sum = [0, 0];
  for (let y = 0; y < height; y += 3) {
    for (let x = 0; x < width; x += 3) {
      if (!mask[y * width + x]) continue;
      const g = map(H, [x + 0.5, y + 0.5, 1]);
      const behind = Math.sign(g[2]) !== Math.sign(map(H, [width / 2, height - 1, 1])[2]) ? -1 : 1; // above the horizon
      const v = [(g[0] - eye[0]) * behind, (g[1] - eye[1]) * behind];
      const l = Math.hypot(...v);
      if (!l) continue;
      points.push([v[0] / l, v[1] / l, behind > 0 ? l : Infinity]);
      sum = [sum[0] + v[0] / l, sum[1] + v[1] / l];
    }
  }
  const l = Math.hypot(...sum);
  if (points.length < 20 || l < 0.5 * points.length) return null; // looked at from above
  const rough = [sum[0] / l, sum[1] / l];
  const turns = points.map(([a, b]) => Math.atan2(rough[0] * b - rough[1] * a, rough[0] * a + rough[1] * b)).sort((a, b) => a - b);
  // Its body counts, not a handle or a bit of cloth that was taken for a part of it.
  const [from, to] = [turns[(turns.length * 0.2) | 0], turns[Math.ceil(turns.length * 0.8) - 1]];
  const [turn, half] = [(from + to) / 2, (to - from) / 1.2];
  if (half > 1.2) return null;
  const near = points.map((p) => p[2]).sort((a, b) => a - b)[(points.length * 0.02) | 0];
  if (!Number.isFinite(near)) return null;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  // A round thing of radius r whose nearest place is `near` away looks as wide as that.
  return { eye, to: [rough[0] * c - rough[1] * s, rough[0] * s + rough[1] * c], near, half: (near * Math.sin(half)) / (1 - Math.sin(half)) };
}

const centre = ({ eye, to, near, half }) => [eye[0] + to[0] * (near + half), eye[1] + to[1] * (near + half)];
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const DEEP = 0.15; // how much is given on the distance; the direction is far more exact

// The place that fits several looks best: { at, half }.
function place(sights) {
  const half = middle(sights.map((s) => s.half));
  let [a, b, c, u, v] = [0, 0, 0, 0, 0];
  for (const s of sights) {
    const at = centre({ ...s, half });
    for (const [[x, y], weight] of [[[-s.to[1], s.to[0]], 1], [s.to, DEEP]]) {
      const t = x * at[0] + y * at[1];
      a += weight * x * x;
      b += weight * x * y;
      c += weight * y * y;
      u += weight * x * t;
      v += weight * y * t;
    }
  }
  const det = a * c - b * b;
  return { at: [(c * u - b * v) / det, (a * v - b * u) / det], half };
}

// How far off a look is from what others show; 1 and more: too far to be chance. A thing
// is seldom round (a cup has a handle), so its middle seems to be elsewhere from every
// side. What was seen from about the same place says more; and there a handle that comes
// into view shifts one of its sides, but only being moved shifts both.
function off(sights, s) {
  const { at, half } = place(sights);
  const beside = sights
    .map((o) => ({ o, d: Math.hypot(o.eye[0] - s.eye[0], o.eye[1] - s.eye[1]) }))
    .filter(({ d }) => d < 0.7 * (s.near + half))
    .sort((a, b) => a.d - b.d)
    .slice(0, 3)
    .map(({ o }) => ({ at: centre({ ...o, half }), half: o.half }));
  const others = beside.length ? beside : [{ at, half }];
  const mean = (value) => others.reduce((sum, o) => sum + value(o), 0) / others.length;
  const here = centre({ ...s, half });
  const across = ([x, y]) => y * s.to[0] - x * s.to[1];
  const along = ([x, y]) => x * s.to[0] + y * s.to[1];
  const [left, right] = [-1, 1].map((side) => across(here) + side * s.half - mean((o) => across(o.at) + side * o.half));
  const aside = left * right > 0 ? Math.min(Math.abs(left), Math.abs(right)) : 0;
  return Math.max(aside / (0.4 * half), Math.abs(along(here) - mean((o) => along(o.at))) / ((beside.length ? 0.7 : 1) * half));
}

// Watches over several looks. see(id, sight) returns the ids of those pictures that show
// it elsewhere once that is certain, else null.
export function createStand() {
  let good = [];
  let stray = [];
  return {
    see(id, s) {
      if (!s) return null;
      if (good.length < 3 || off(good, s) < 1) {
        good.push({ id, ...s });
        stray = [];
        return null;
      }
      // Once may be a wrong outline; twice at the same new place is not.
      if (stray.length && off(stray, s) >= 1) stray = [];
      stray.push({ id, ...s });
      if (stray.length < 2) return null;
      // The last ones before may have shown it there already, only not clearly enough.
      while (good.length > 3) {
        const last = good.at(-1);
        const there = off(stray, last);
        if (there >= 1 || there >= off(good.slice(0, -1), last)) break;
        stray.unshift(good.pop());
      }
      const ids = stray.map((o) => o.id);
      stray = [];
      return ids;
    },
    forget(id) {
      good = good.filter((s) => s.id !== id);
      stray = stray.filter((s) => s.id !== id);
    },
    // Is it where it was? Without anything to go by: null.
    back: (s) => (s && good.length ? off(good, s) < 0.9 : null),
    // Where it should go, seen from the camera, in its own widths: [to the right, away].
    way(s) {
      if (!s || !good.length) return null;
      const { at, half } = place(good);
      const [from, d] = [centre({ ...s, half }), [0, 0]];
      for (const k of [0, 1]) d[k] = (at[k] - from[k]) / (2 * half);
      return [d[1] * s.to[0] - d[0] * s.to[1], d[0] * s.to[0] + d[1] * s.to[1]];
    },
    restart() {
      good = [];
      stray = [];
    },
  };
}
