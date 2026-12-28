// Something round that was turned over while taking pictures. Its underside is what
// those photos add. The print round its side often looks the same upside down, so they
// cannot be fitted by that. But the underside is a flat disc on top, a circle whose
// size is known: found in the outline, it says where the object stands in that photo,
// and the handle how far it is turned.
import { apply } from './geometry.js';
import { sample } from './calibrate.js';
import { shadow } from './round.js';

const RINGS = 36;
const TURNS = 120;

// Where the surface of the body is, ring by ring, and which way is outwards there.
function surface({ axis, heights, radii }) {
  return Array.from({ length: RINGS }, (_, i) => {
    const k = Math.round((0.06 + (0.88 * (i + 0.5)) / RINGS) * (heights.length - 1));
    const [y, r] = [heights[k], radii[k]];
    return Array.from({ length: TURNS }, (_, j) => {
      const [c, s] = [Math.cos((2 * Math.PI * j) / TURNS), Math.sin((2 * Math.PI * j) / TURNS)];
      return [axis.x + axis.a * y + r * c, y - r * (axis.a * c + axis.b * s), axis.z + axis.b * y + r * s, c, s];
    });
  });
}

// The surface as a photo shows it, unrolled: brightness per cell, NaN where unseen.
function unroll(points, v) {
  const out = new Float32Array(RINGS * TURNS).fill(NaN);
  const q = [0, 0, 0];
  const [ex, ey, ez] = v.eye;
  points.forEach((ring, i) => ring.forEach(([X, Y, Z, c, s], j) => {
    const [dx, dz] = [ex - X, ez - Z];
    if (dx * c + dz * s < 0.35 * Math.hypot(dx, ey - Y, dz)) return;
    apply(v.P, X, Y, Z, q);
    if (!(q[2] > 0 && q[0] >= 1 && q[1] >= 1 && q[0] < v.width - 1 && q[1] < v.height - 1)) return;
    if (sample(v.clear ?? v.sdf, v.width, v.height, q[0], q[1]) < 1.5) return;
    const p = ((q[1] | 0) * v.width + (q[0] | 0)) * 4;
    out[i * TURNS + j] = 0.3 * v.rgba[p] + 0.55 * v.rgba[p + 1] + 0.15 * v.rgba[p + 2];
  }));
  return out;
}

// Only the print counts, not how the light falls: each cell against those around it.
function detail(grid) {
  const out = new Float32Array(grid.length).fill(NaN);
  const R = 5;
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < TURNS; j++) {
      const own = grid[i * TURNS + j];
      if (Number.isNaN(own)) continue;
      let [n, sum, squares] = [0, 0, 0];
      for (let a = Math.max(0, i - R); a <= Math.min(RINGS - 1, i + R); a++) {
        for (let b = j - R; b <= j + R; b++) {
          const x = grid[a * TURNS + ((b + TURNS) % TURNS)];
          if (Number.isNaN(x)) continue;
          n++;
          sum += x;
          squares += x * x;
        }
      }
      if (n < 25) continue;
      const mean = sum / n;
      out[i * TURNS + j] = (own - mean) / Math.sqrt(Math.max(0, squares / n - mean * mean) + 16);
    }
  }
  return out;
}

// How alike two unrolled surfaces are, -1 to 1; NaN if they hardly overlap.
function alike(one, other) {
  let [ab, aa, bb, n] = [0, 0, 0, 0];
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < TURNS; j++) {
      const a = one[i * TURNS + j];
      const b = other[i * TURNS + j];
      if (a !== a || b !== b) continue;
      ab += a * b;
      aa += a * a;
      bb += b * b;
      n++;
    }
  }
  return n > 250 ? ab / Math.sqrt(aa * bb + 1e-9) : NaN;
}

function reference(grids) {
  const out = new Float32Array(RINGS * TURNS).fill(NaN);
  const list = [];
  for (let c = 0; c < out.length; c++) {
    list.length = 0;
    for (const g of grids) if (g[c] === g[c]) list.push(g[c]);
    if (list.length >= 3) out[c] = list.sort((a, b) => a - b)[list.length >> 1];
  }
  return out;
}

const ahead = Array.from({ length: 72 }, (_, k) => [Math.cos((k * Math.PI) / 36), Math.sin((k * Math.PI) / 36)]);

// The circle at height Y about (X, Z) with radius r, as the photo shows it.
function project(v, [X, Y, Z, r]) {
  const q = [0, 0, 0];
  return ahead.map(([c, s]) => {
    apply(v.P, X + r * c, Y, Z + r * s, q);
    return [q[0], q[1]];
  });
}

// Finds the circle that the upper edge of the outline runs along. radius: of the flat
// end that is now on top; at: the axis; top: about how high it is. Returns { circle,
// off (pixels of the outline) }.
function onTop(v, { at, top, radius, height }) {
  const first = new Int32Array(v.width).fill(v.height);
  for (let x = 0; x < v.width; x++) {
    for (let y = 0; y < v.height; y++) {
      if (!v.mask[y * v.width + x]) continue;
      first[x] = y;
      break;
    }
  }
  const off = (circle) => {
    const points = project(v, circle);
    let [left, right] = [Infinity, -Infinity];
    for (const [x] of points) {
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    const margin = 0.04 * (right - left);
    let [sum, n] = [0, 0];
    for (let x = Math.ceil(left + margin); x <= right - margin; x += 2) {
      if (x < 0 || x >= v.width) return Infinity;
      let up = Infinity;
      points.forEach((a, i) => {
        const b = points[(i + 1) % points.length];
        if ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0]) up = Math.min(up, a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]));
      });
      if (up === Infinity) continue;
      sum += Math.min(20, Math.abs(first[x] - up));
      n++;
    }
    return n > 5 ? sum / n : Infinity;
  };
  let best = { circle: null, off: Infinity };
  const look = (circle) => {
    const value = off(circle);
    if (value < best.off) best = { circle, off: value };
  };
  const pace = 0.35 * radius;
  for (let i = -6; i <= 6; i++) for (let k = -6; k <= 6; k++) for (const h of [-0.1, 0, 0.1, 0.2]) look([at[0] + i * pace, top + h * height, at[1] + k * pace, radius]);
  if (!best.circle) return best;
  for (let step = pace / 2; step > radius / 100; step /= 2) {
    let from;
    do {
      from = best;
      for (let k = 0; k < 8; k++) {
        const next = from.circle.map((x, i) => (i === k >> 1 ? x + (k & 1 ? -step : step) / (i === 3 ? 4 : 1) : x));
        if (Math.abs(next[3] - radius) < 0.12 * radius) look(next);
      }
    } while (best !== from);
  }
  return best;
}

// Which way the handle points from the middle of the object on its head: for each of
// 120 angles, how well it then explains what stands out beside the body.
function handleSides(v, { radius, low, heights, radii }, grip, [X, Y, Z, r]) {
  const S = 2;
  const scale = r / radius;
  // The body on its head.
  const flipped = heights.map((y) => Y - (y - low) * scale).reverse();
  const body = shadow(v, { x: X, z: Z, a: 0, b: 0 }, flipped, radii.map((x) => x * scale).reverse(), S);
  const { w, h } = body;
  const object = (x, y) => v.mask[(S * y + 1) * v.width + S * x + 1];
  let beside = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (object(x, y) && !body.on[y * w + x]) beside++;
  const cells = [];
  for (const p of grip.cells) {
    const [out, up] = [((p % grip.wide) + 0.5) * grip.pace, grip.low + (((p / grip.wide) | 0) + 0.5) * grip.pace];
    cells.push([out * scale, Y - (up - low) * scale]);
  }
  const q = [0, 0, 0];
  const drawn = new Uint8Array(w * h);
  return Float32Array.from({ length: 120 }, (_, k) => {
    const angle = (k * Math.PI) / 60;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    drawn.fill(0);
    let [hit, miss] = [0, 0];
    for (const [out, y] of cells) {
      apply(v.P, X + out * c, y, Z + out * s, q);
      const reach = Math.max(1, Math.round((v.focal * grip.thick * scale) / q[2] / S));
      for (let b = -reach; b <= reach; b++) {
        for (let a = -reach; a <= reach; a++) {
          const [x, z] = [Math.floor(q[0] / S) + a, Math.floor(q[1] / S) + b];
          if (x < 0 || z < 0 || x >= w || z >= h || drawn[z * w + x]) continue;
          drawn[z * w + x] = 1;
          if (body.on[z * w + x]) continue;
          if (object(x, z)) hit++;
          else miss++;
        }
      }
    }
    return (hit - 0.5 * miss) / Math.max(1, beside);
  });
}

// The photo as a camera looking at the model from below: the model's bottom lies where
// the photo shows the flat end. side: handle angle there; own: handle angle of the model.
function below(v, { axis, low, radius }, [X, Y, Z, r], side, own) {
  const [x, z] = [axis.x + axis.a * low, axis.z + axis.b * low];
  // A little smaller than found, so that no background gets onto the rim.
  const k = (0.96 * r) / radius;
  const [c, s] = [Math.cos(side + own), Math.sin(side + own)];
  // world = M * model + m: on its head, turned, and as large as found.
  const M = [k * c, 0, k * s, 0, -k, 0, k * s, 0, -k * c];
  const m = [X - M[0] * x - M[2] * z, Y + k * low, Z - M[6] * x - M[8] * z];
  const P = new Float64Array(12);
  for (let row = 0; row < 3; row++) {
    const p = v.P.subarray(row * 4, row * 4 + 4);
    for (let i = 0; i < 3; i++) P[row * 4 + i] = (p[0] * M[i] + p[1] * M[3 + i] + p[2] * M[6 + i]) / k;
    P[row * 4 + 3] = (p[0] * m[0] + p[1] * m[1] + p[2] * m[2] + p[3]) / k;
  }
  const away = v.eye.map((e, i) => e - m[i]);
  const eye = [0, 1, 2].map((i) => (M[i] * away[0] + M[3 + i] * away[1] + M[6 + i] * away[2]) / k ** 2);
  return { ...v, P, eye, clear: new Float32Array(v.width * v.height).fill(10), underside: true };
}

// What is printed on the bottom, as this camera sees it: fine detail only.
function print(v, { axis, low, radius }) {
  const N = 48;
  const grey = new Float32Array(N * N).fill(NaN);
  const q = [0, 0, 0];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const [a, b] = [((i + 0.5) / N) * 2 - 1, ((j + 0.5) / N) * 2 - 1];
      if (a * a + b * b > 0.6) continue;
      apply(v.P, axis.x + axis.a * low + radius * a, low, axis.z + axis.b * low + radius * b, q);
      const t = v.tex;
      const [u, w] = [Math.round((q[0] - t.x) * t.scale), Math.round((q[1] - t.y) * t.scale)];
      if (u < 0 || w < 0 || u >= t.width || w >= t.height) continue;
      const p = (w * t.width + u) * 4;
      grey[j * N + i] = 0.3 * t.rgba[p] + 0.55 * t.rgba[p + 1] + 0.15 * t.rgba[p + 2];
    }
  }
  return grey.map((own, c) => {
    if (own !== own) return 0;
    let [sum, n] = [0, 0];
    for (let y = -3; y <= 3; y++) {
      for (let x = -3; x <= 3; x++) {
        const o = grey[c + y * N + x];
        if (o === o) [sum, n] = [sum + o, n + 1];
      }
    }
    return own - sum / n;
  });
}

// How alike two prints are. The circles are not exact to the hair: the prints may be
// a little off against each other.
function same(a, b) {
  const N = Math.sqrt(a.length);
  let best = 0;
  for (let down = -3; down <= 3; down++) {
    for (let across = -3; across <= 3; across++) {
      let [ab, aa, bb] = [0, 0, 0];
      for (let j = 3; j < N - 3; j++) {
        for (let i = 3; i < N - 3; i++) {
          const [x, y] = [a[j * N + i], b[(j + down) * N + i + across]];
          ab += x * y;
          aa += x * x;
          bb += y * y;
        }
      }
      best = Math.max(best, ab / Math.sqrt(aa * bb + 1e-9));
    }
  }
  return best;
}

// Which photos may show the object turned over: a run of photos, one after the other,
// whose sides do not agree with the others at all. underside() has to confirm it.
export function turnedOver(body, views) {
  const points = surface(body);
  const grids = views.map((v) => detail(unroll(points, v)));
  let ref = reference(grids);
  let likeness = grids.map((g) => alike(g, ref));
  ref = reference(grids.filter((_, i) => likeness[i] > 0.08));
  likeness = grids.map((g) => alike(g, ref));
  const out = views.map(() => false);
  // Without a print that most photos share there is nothing to go by.
  const known = likeness.filter((x) => x === x).sort((a, b) => a - b);
  if (!(known[known.length >> 1] > 0.25)) return out;
  // Photos from straight above show no side and say nothing.
  const order = views.map((_, i) => i).filter((i) => likeness[i] === likeness[i]).sort((a, b) => views[a].number - views[b].number);
  // A chance likeness neither starts nor ends such a run.
  let run = [];
  const low = (k) => likeness[order[k]] < 0.15;
  for (const [k, i] of [...order, -1].entries()) {
    // Nor does a single one a little above, between two that agree with nothing.
    if (i >= 0 && (low(k) || (likeness[i] < 0.3 && k > 0 && k + 1 < order.length && low(k - 1) && low(k + 1)))) run.push(i);
    else {
      if (run.length >= 8 && run.some((k) => likeness[k] < 0.06)) for (const k of run) out[k] = true;
      run = [];
    }
  }
  return out;
}

// The photo, among the turned ones, that shows the underside best, as a camera looking
// at the model from below; null if none does. grip: the handle of the model or null.
// sure: it is known that they were turned over, else what they show has to look alike.
export function underside(body, grip, turned, sure) {
  const { axis, heights, radii } = body;
  const low = heights[0];
  const shape = { axis, heights, radii, low, radius: radii[2], at: [axis.x, axis.z], top: heights.at(-1), height: heights.at(-1) - low };
  const found = turned.filter((v) => v.tex && !v.lined && !v.open).flatMap((v) => {
    const { circle, off } = onTop(v, shape);
    // Looked at from above? Else there is nothing to see of it.
    if (off > 1.2 || !(v.eye[1] - circle[1] > 0.4 * Math.hypot(v.eye[0] - circle[0], v.eye[2] - circle[2]))) return [];
    return [{ v, circle, off, sides: grip && handleSides(v, shape, grip, circle) }];
  });
  if (found.length < (sure ? 1 : 4)) return null;
  // The object rested while these were taken: its handle points the same way in all.
  const summed = Array.from({ length: 120 }, (_, k) => found.reduce((sum, o) => sum + (o.sides?.[k] ?? 0), 0));
  const side = (summed.indexOf(Math.max(...summed)) * Math.PI) / 60;
  for (const one of found) {
    one.view = below(one.v, shape, one.circle, side, grip?.angle ?? 0);
    one.print = print(one.view, shape);
  }
  // The one most like the others: sharp, and with the handle where they have it.
  for (const one of found) {
    const others = found.filter((o) => o !== one).map((o) => same(one.print, o.print)).sort((a, b) => b - a);
    const half = others.slice(0, Math.max(1, others.length >> 1));
    one.value = others.length ? half.reduce((a, b) => a + b, 0) / half.length : 0;
  }
  const [best] = found.sort((a, b) => b.value - a.value);
  return sure || best.value > 0.3 ? best.view : null;
}
