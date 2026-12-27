// Knows what the thing stands on. Before the thing is put there, pictures of the empty
// cloth or newspaper are taken; in every later picture this finds the same spots again,
// so knows how the plane lies in it, and compares: what still looks like the empty
// underlay is not the thing. Runs in a worker of its own and remembers what it has seen.
//
// Places on the underlay are given as seen from above, in units of the height of the
// camera when the first picture was taken.
import { findSpots } from './arrange.js';
import { digest } from './features.js';
import { cross, product, unit } from './linear.js';
import { match } from './match.js';
import { dice } from './pose.js';

const LEAST = 60; // spots an underlay must have to be found again
const SURE = 14; // spots that must fit
const OFF = 3; // pixels they may be off
const KEPT = 40; // pictures remembered; what lies between two of them is far apart
const HALF = 2; // compared in pictures that much smaller
const R = 3; // half the side of the window that is compared
const DEG = 180 / Math.PI;

let empty = []; // pictures of the empty underlay: { F, small, gain }
let seen = []; // { spots, at: [[X, Y]] }: spots known to lie on the underlay

const map = (H, x, y) => {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w, w];
};
function inverse([a, b, c, d, e, f, g, h, i]) {
  const [A, B, C] = [e * i - f * h, f * g - d * i, d * h - e * g];
  const det = a * A + b * B + c * C;
  if (!det) return null;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
}

// Solves the n equations M x = v; null if they do not tell.
function solve(M, v) {
  const n = v.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10) return null;
    [M[c], M[p], v[c], v[p]] = [M[p], M[c], v[p], v[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (!f) continue;
      for (let k = c; k < n; k++) M[r][k] -= f * M[c][k];
      v[r] -= f * v[c];
    }
  }
  return v.map((x, k) => x / M[k][k]);
}

// The projective map that takes the points a to the points b, least squares.
function homography(a, b) {
  const norm = (list) => {
    const [x, y] = [0, 1].map((k) => list.reduce((s, p) => s + p[k], 0) / list.length);
    const s = list.reduce((sum, p) => sum + Math.hypot(p[0] - x, p[1] - y), 0) / list.length || 1;
    return { x, y, s };
  };
  const [p, q] = [norm(a), norm(b)];
  const M = Array.from({ length: 8 }, () => new Float64Array(8));
  const v = new Array(8).fill(0);
  for (let i = 0; i < a.length; i++) {
    const [x, y] = [(a[i][0] - p.x) / p.s, (a[i][1] - p.y) / p.s];
    const [u, w] = [(b[i][0] - q.x) / q.s, (b[i][1] - q.y) / q.s];
    for (const [row, t] of [[[x, y, 1, 0, 0, 0, -u * x, -u * y], u], [[0, 0, 0, x, y, 1, -w * x, -w * y], w]]) {
      for (let r = 0; r < 8; r++) {
        if (!row[r]) continue;
        for (let c = 0; c < 8; c++) M[r][c] += row[r] * row[c];
        v[r] += row[r] * t;
      }
    }
  }
  const h = solve(M, v);
  if (!h) return null;
  return product([q.s, 0, q.x, 0, q.s, q.y, 0, 0, 1], product([...h, 1], [1 / p.s, 0, -p.x / p.s, 0, 1 / p.s, -p.y / p.s, 0, 0, 1]));
}

// Among pairs of places, some of them wrong: { F, inside }, or null.
function agree(ground, photo) {
  const random = dice(5);
  const n = ground.length;
  const fits = (F) => ground.flatMap(([x, y], i) => {
    const [u, v, w] = map(F, x, y);
    return w > 0 && Math.hypot(u - photo[i][0], v - photo[i][1]) < OFF ? [i] : [];
  });
  let best = [];
  for (let k = 0; k < 500; k++) {
    const pick = new Set();
    while (pick.size < 4) pick.add(Math.floor(random() * n));
    const four = [...pick];
    const F = homography(four.map((i) => ground[i]), four.map((i) => photo[i]));
    if (!F) continue;
    const inside = fits(F);
    if (inside.length > best.length) best = inside;
    if (best.length > 0.8 * n && k > 60) break;
  }
  let F = null;
  for (let k = 0; k < 3 && best.length >= SURE; k++) {
    F = homography(best.map((i) => ground[i]), best.map((i) => photo[i]));
    if (!F) return null;
    best = fits(F);
  }
  return best.length >= SURE && best.length > 0.2 * n ? { F, inside: best } : null;
}

// From picture to underlay, seen by a camera that knows where down is.
function levelled({ width, height, fov, down }) {
  const f = Math.max(width, height) / 2 / Math.tan(fov / 2 / DEG);
  const n = unit(down ?? [0, 0.7, 0.7]);
  const e = unit(cross(Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], n));
  return product([...e, ...cross(n, e), ...n], [1 / f, 0, -width / 2 / f, 0, 1 / f, -height / 2 / f, 0, 0, 1]);
}

const take = (s, list) => {
  const codes = new Uint8Array(list.length * 128);
  list.forEach((i, k) => codes.set(s.codes.subarray(i * 128, i * 128 + 128), k * 128));
  const own = (name) => Float32Array.from(list, (i) => s[name][i]);
  return { x: own('x'), y: own('y'), size: own('size'), codes, bits: digest(codes) };
};

// A smaller copy: brightness, and two numbers for the colour.
function smaller({ width, height, rgba }) {
  const [w, h] = [Math.floor(width / HALF), Math.floor(height / HALF)];
  const [grey, red, blue] = [0, 1, 2].map(() => new Float32Array(w * h));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = [0, 0, 0];
      for (let b = 0; b < HALF; b++) for (let a = 0; a < HALF; a++) for (let k = 0; k < 3; k++) c[k] += rgba[((y * HALF + b) * width + x * HALF + a) * 4 + k] / HALF ** 2;
      const p = y * w + x;
      grey[p] = 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
      // Relative to the brightness: a shadow does not change these.
      red[p] = (255 * (c[0] - grey[p])) / (grey[p] + 40);
      blue[p] = (255 * (c[2] - grey[p])) / (grey[p] + 40);
    }
  }
  return { w, h, grey, red, blue };
}

// Sums over windows, quickly.
function windows(list, w, h) {
  const across = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = 0; x < w + R; x++) {
      if (x < w) s += list[y * w + x];
      if (x > 2 * R) s -= list[y * w + x - 2 * R - 1];
      if (x >= R) across[y * w + x - R] = s;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = 0; y < h + R; y++) {
      if (y < h) s += across[y * w + x];
      if (y > 2 * R) s -= across[(y - 2 * R - 1) * w + x];
      if (y >= R) out[(y - R) * w + x] = s;
    }
  }
  return out;
}

// How the empty underlay would look in this picture; known: 1 where that is known.
function expected(F, w, h) {
  const back = inverse(F);
  if (!back) return null;
  const out = { known: new Float32Array(w * h), grey: new Float32Array(w * h), red: new Float32Array(w * h), blue: new Float32Array(w * h) };
  const ahead = Math.sign(map(back, ...map(F, ...middle()))[2]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [X, Y, side] = map(back, (x + 0.5) * HALF, (y + 0.5) * HALF);
      if (Math.sign(side) !== ahead) continue; // above the horizon
      for (const { F: G, small, gain } of empty) {
        const [u, v, front] = map(G, X, Y);
        const [a, b] = [u / HALF - 0.5, v / HALF - 0.5];
        if (front <= 0 || !(a >= 0 && b >= 0 && a < small.w - 1.01 && b < small.h - 1.01)) continue;
        const i = (b | 0) * small.w + (a | 0);
        const [fa, fb] = [a - (a | 0), b - (b | 0)];
        const mix = (l) => (l[i] * (1 - fa) + l[i + 1] * fa) * (1 - fb) + (l[i + small.w] * (1 - fa) + l[i + small.w + 1] * fa) * fb;
        const p = y * w + x;
        out.known[p] = 1;
        out.grey[p] = mix(small.grey) * gain;
        out.red[p] = mix(small.red);
        out.blue[p] = mix(small.blue);
        break;
      }
    }
  }
  return out;
}
const middle = () => empty[0].middle;

const usual = (list) => (list.length ? list.sort((a, b) => a - b)[list.length >> 1] : 1);

// 0: looks different, 1: like the plain empty underlay, 2: shows its very pattern, 3:
// unknown. In small pixels.
function alike(now, before) {
  const { w, h } = now;
  const n = w * h;
  const out = new Uint8Array(n).fill(3);
  // The camera sets its brightness anew for every picture.
  const ratios = [];
  for (let p = 0; p < n; p += 7) if (before.known[p] && before.grey[p] > 12) ratios.push(now.grey[p] / before.grey[p]);
  const gain = usual(ratios);
  const N = (2 * R + 1) ** 2;
  const times = (a, b) => a.map((v, i) => v * b[i]);
  const mean = windows(now.grey, w, h);
  const square = windows(times(now.grey, now.grey), w, h);
  const [red, blue] = [windows(now.red, w, h), windows(now.blue, w, h)];
  const near = new Float32Array(n).fill(1e9); // smallest difference of the single pixel
  // Cloth has folds, so not everything is quite where a plane would have it.
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > 2) continue;
      const moved = (list) => {
        const to = new Float32Array(n);
        for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) for (let x = Math.max(0, -dx); x < Math.min(w, w - dx); x++) to[y * w + x] = list[(y + dy) * w + x + dx];
        return to;
      };
      const [known, grey, r, b] = [before.known, before.grey, before.red, before.blue].map(moved);
      const all = windows(known, w, h);
      const m = windows(grey, w, h);
      const s = windows(times(grey, grey), w, h);
      const c = windows(times(grey, now.grey), w, h);
      const [mr, mb] = [windows(r, w, h), windows(b, w, h)];
      for (let p = 0; p < n; p++) {
        if (!known[p]) continue;
        const colour = Math.hypot(r[p] - now.red[p], b[p] - now.blue[p]);
        near[p] = Math.min(near[p], Math.abs(now.grey[p] - gain * grey[p]) + 0.6 * colour);
        if (all[p] < N - 0.5) continue;
        if (out[p] === 3) out[p] = 0;
        if (out[p] === 2) continue;
        const [v0, v1] = [Math.sqrt(Math.max(0, square[p] / N - (mean[p] / N) ** 2)), gain * Math.sqrt(Math.max(0, s[p] / N - (m[p] / N) ** 2))];
        const tint = Math.hypot(red[p] - mr[p], blue[p] - mb[p]) / N;
        const bright = mean[p] / Math.max(1, gain * m[p]);
        if (bright < 0.4 || bright > 1.5) continue;
        if (v0 > 5 && v1 > 5) {
          const same = (gain * (c[p] / N - (mean[p] / N) * (m[p] / N))) / (v0 * v1);
          if (same > 0.72 && tint < 26) out[p] = 2;
        } else if (v0 < 7 && v1 < 7 && tint < 9 && bright > 0.6 && bright < 1.15) out[p] = 1;
      }
    }
  }
  // Windows reaching over the edge of the thing are different: there, go by single pixels.
  for (let k = 0; k < R + 1; k++) {
    const last = out.slice();
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (last[p] || near[p] > 20) continue;
        const next = Math.max(...[p - 1, p + 1, p - w, p + w].map((q) => (last[q] === 3 ? 0 : last[q])));
        if (next) out[p] = next;
      }
    }
  }
  // No window fits at the edge of the picture: as right beside it.
  const inside = (v, all) => Math.max(R + 2, Math.min(all - R - 3, v));
  return out.map((v, p) => out[inside((p / w) | 0, h) * w + inside(p % w, w)]);
}

// Small islands in a sea of others are chance.
function tidy(kind, w, h) {
  const bare = kind.map((v) => (v === 1 || v === 2 ? 1 : 0));
  const count = windows(Float32Array.from(bare), w, h);
  const all = windows(new Float32Array(w * h).fill(1), w, h);
  for (let p = 0; p < bare.length; p++) {
    if (kind[p] === 3) continue;
    if (bare[p] && count[p] < 0.3 * all[p]) kind[p] = 0;
    else if (!bare[p] && count[p] > 0.85 * all[p]) kind[p] = 1;
  }
  return kind;
}

// The largest thing that is not the underlay: { point: well inside it, 0..1, share }.
function odd(kind, w, h) {
  const depth = new Uint8Array(w * h);
  for (let p = 0; p < depth.length; p++) depth[p] = kind[p] === 0 ? 1 : 0;
  const done = new Uint8Array(w * h);
  let best = [];
  for (let s = 0; s < depth.length; s++) {
    if (!depth[s] || done[s]) continue;
    const list = [s];
    done[s] = 1;
    for (let k = 0; k < list.length; k++) {
      const x = list[k] % w;
      for (const q of [x ? list[k] - 1 : -1, x < w - 1 ? list[k] + 1 : -1, list[k] - w, list[k] + w]) {
        if (q < 0 || q >= depth.length || done[q] || !depth[q]) continue;
        done[q] = 1;
        list.push(q);
      }
    }
    if (list.length > best.length) best = list;
  }
  if (best.length < 0.003 * w * h) return null;
  // The place furthest from everything else, by peeling.
  let left = new Set(best);
  let last = best;
  while (left.size) {
    last = [...left];
    left = new Set(last.filter((p) => [p - 1, p + 1, p - w, p + w].every((q) => left.has(q))));
  }
  const p = last[last.length >> 1];
  return { point: [((p % w) + 0.5) / w, (((p / w) | 0) + 0.5) / h], share: best.length / (w * h) };
}

// job: { empty: photo }: the underlay without anything on it. Returns { spots, fits }:
//     how much there is to go by, and whether it fits the pictures before.
//   { photo }: a picture with the thing. Returns null if the underlay was not found in
//     it, else { bare, H, odd }; bare: 0 per pixel for what is not the underlay, 1 where
//     it is, 2 where its pattern shows, 3 unknown; H: from the picture to the underlay;
//     odd: see above, null if there is nothing.
//   photo: { width, height, rgba, fov, down }, down: where down is, seen from the camera
//     (right, down, ahead), or null
//   { restart: true }: forgets everything
export function underlay({ restart, empty: first, photo }) {
  if (restart) empty = seen = [];
  const now = first ?? photo;
  if (!now || (photo && !empty.length)) return null;
  const { width, height, rgba } = now;
  // The empty ones thoroughly, the others quickly.
  const spots = findSpots({ width, height, rgba, whole: true, ...(first ? { limit: 640, most: 800 } : { limit: 480, most: 420 }) });
  const n = spots.x.length;
  let F = null;
  if (!empty.length) {
    if (n < LEAST) return { spots: n, fits: true };
    const H = levelled(now);
    F = inverse(H);
    const at = Array.from(spots.x, (x, i) => map(H, x, spots.y[i]));
    const down = at.flatMap((g, i) => (g[2] > 0.05 ? [i] : [])); // below the horizon
    empty = [{ F, small: smaller(now), gain: 1, middle: map(H, width / 2, height * 0.6).slice(0, 2) }];
    seen = [{ spots: take(spots, down), at: down.map((i) => at[i].slice(0, 2)) }];
    return { spots: n, fits: true };
  }
  // The empty ones, the latest, and those of the others that are most alike.
  const base = empty.length;
  const [ground, there] = [[], []];
  const order = [...seen.keys()].sort((a, b) => (a < base ? 0 : 1) - (b < base ? 0 : 1) || b - a);
  let tried = 0;
  let found = null;
  for (const k of order) {
    const pairs = match(seen[k].spots, spots);
    for (const [i, j] of pairs) {
      ground.push(seen[k].at[i]);
      there.push([spots.x[j], spots.y[j]]);
    }
    tried++;
    if (tried >= base + 2 && ground.length >= SURE && (tried - base) % 3 === 2) found = agree(ground, there);
    if (found?.inside.length >= 60) break;
  }
  found ??= ground.length >= SURE ? agree(ground, there) : null;
  if (!found) return first ? { spots: n, fits: false } : null;
  F = found.F;
  const H = inverse(F);
  const small = smaller(now);
  const before = expected(F, small.w, small.h);
  const kind = tidy(alike(small, before), small.w, small.h);
  const at = Array.from(spots.x, (x, i) => map(H, x, spots.y[i]).slice(0, 2));
  const flat = at.flatMap((_, i) => (first || kind[Math.min(small.h - 1, (spots.y[i] / HALF) | 0) * small.w + Math.min(small.w - 1, (spots.x[i] / HALF) | 0)] === 2 ? [i] : []));
  const entry = { spots: take(spots, flat), at: flat.map((i) => at[i]) };
  if (first) {
    const ratios = [];
    for (let p = 0; p < before.grey.length; p += 7) if (before.known[p] && small.grey[p] > 12) ratios.push(before.grey[p] / small.grey[p]);
    empty.push({ F, small, gain: usual(ratios) });
    seen.splice(empty.length - 1, 0, entry);
    return { spots: n, fits: true };
  }
  if (flat.length >= SURE) seen.push(entry);
  if (seen.length > KEPT) seen.splice(empty.length + 1 + ((seen.length * 7) % (KEPT - empty.length - 2)), 1);
  const bare = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) bare[y * width + x] = kind[Math.min(small.h - 1, (y / HALF) | 0) * small.w + Math.min(small.w - 1, (x / HALF) | 0)];
  return { bare, H, odd: odd(kind, small.w, small.h) };
}
