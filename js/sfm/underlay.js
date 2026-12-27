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
const FLAT = 440; // side of the picture as seen from above
const ALIKE = 3; // spots that may be the same one, where many look alike
const TRIES = 4000;
const PLACES = 14; // ways it may lie that are looked at closely
const CERTAIN = 0.6; // of the picture must look as it should

let empty = []; // pictures of the empty underlay: { F, small, gain }
let laid = []; // spots of the empty ones as seen from above, see flattened()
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

// Seen at a slant the same dot looks different from every side. So the picture is laid flat
// first, as seen from right above: then two pictures only differ in turn, place and size.
// Returns the spots as { x, y } on that plane, { u, v } in the picture, size, codes, bits.
function flattened(now, most) {
  const { width, height, rgba } = now;
  const H = levelled(now);
  const back = inverse(H);
  const at = (x, y) => map(H, x, y);
  const [cx, cy, front] = at(width / 2, height * 0.55);
  if (front < 0.12) return null; // looking along the table
  // As fine as the picture is there.
  const beside = [at(width / 2 + 4, height * 0.55), at(width / 2, height * 0.55 + 4)];
  const area = Math.abs((beside[0][0] - cx) * (beside[1][1] - cy) - (beside[0][1] - cy) * (beside[1][0] - cx)) / 16;
  const cell = Math.sqrt(area) * Math.max(width, height) / FLAT;
  const flat = new Uint8ClampedArray(FLAT * FLAT * 4);
  const inside = new Uint8Array(FLAT * FLAT);
  const ground = (x, y) => [cx + (x - FLAT / 2) * cell, cy + (y - FLAT / 2) * cell];
  // Several pixels share a cell: their mean, or small things flicker.
  const N = cell > 1.5 * Math.sqrt(area) ? 2 : 1;
  for (let y = 0; y < FLAT; y++) {
    for (let x = 0; x < FLAT; x++) {
      const c = [0, 0, 0];
      let n = 0;
      for (let k = 0; k < N * N; k++) {
        const [u, v, w] = map(back, ...ground(x + ((k % N) + 0.5) / N, y + (((k / N) | 0) + 0.5) / N));
        if (w <= 0 || !(u >= 0 && v >= 0 && u < width && v < height)) continue;
        const i = ((v | 0) * width + (u | 0)) * 4;
        for (let j = 0; j < 3; j++) c[j] += rgba[i + j];
        n++;
      }
      const p = y * FLAT + x;
      for (let j = 0; j < 3; j++) flat[p * 4 + j] = n ? c[j] / n : 0;
      inside[p] = n ? 1 : 0;
    }
  }
  const found = findSpots({ width: FLAT, height: FLAT, rgba: flat, whole: true, limit: FLAT, most });
  const list = [];
  found.x.forEach((x, i) => {
    const r = 3 * found.size[i] + 2;
    const fine = [[-r, -r], [r, -r], [-r, r], [r, r]].every(([a, b]) => {
      const [X, Y] = [(x + a) | 0, (found.y[i] + b) | 0];
      return X >= 0 && Y >= 0 && X < FLAT && Y < FLAT && inside[Y * FLAT + X];
    });
    if (fine) list.push(i);
  });
  const own = take(found, list);
  const places = list.map((_, k) => ground(own.x[k], own.y[k]));
  return { ...own, size: own.size.map((v) => v * cell), at: places, seen: places.map(([X, Y]) => map(back, X, Y).slice(0, 2)), back, cell };
}

// The same spots as places on the underlay, once it is known how that lies in the picture.
function onGround(flat, H) {
  const at = flat.seen.map(([u, v]) => map(H, u, v).slice(0, 2));
  const ways = at.slice(1).map((p, i) => Math.hypot(p[0] - at[i][0], p[1] - at[i][1]) / (Math.hypot(flat.at[i + 1][0] - flat.at[i][0], flat.at[i + 1][1] - flat.at[i][1]) || 1));
  const scale = usual(ways);
  return { ...flat, at, size: flat.size.map((v) => v * scale) };
}

const ones = (v) => {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};

// Of every spot of b, those of a that look most like it: [i, j, difference].
function alikes(a, b) {
  const list = [];
  for (let j = 0; j < b.x.length; j++) {
    const best = [];
    for (let i = 0; i < a.x.length; i++) {
      let d = 0;
      for (let k = 0; k < 4; k++) d += ones(a.bits[i * 4 + k] ^ b.bits[j * 4 + k]);
      if (d > 44 || (best.length === ALIKE && d >= best.at(-1)[2])) continue;
      best.push([i, j, d]);
      best.sort((p, q) => p[2] - q[2]);
      if (best.length > ALIKE) best.pop();
    }
    list.push(...best);
  }
  return list;
}

// How much of the picture looks as it should if the underlay lay like F says, 0..1.
function likeness(F, now) {
  const back = inverse(F);
  if (!back) return 0;
  const pairs = [];
  const ahead = Math.sign(map(back, ...map(F, ...middle()))[2]);
  const STEP = 5;
  let all = 0;
  for (let y = 2; y < now.h; y += STEP) {
    for (let x = 2; x < now.w; x += STEP) {
      all++;
      const [X, Y, side] = map(back, (x + 0.5) * HALF, (y + 0.5) * HALF);
      if (Math.sign(side) !== ahead) continue;
      for (const { F: G, small, gain } of empty) {
        const [u, v, front] = map(G, X, Y);
        const [a, b] = [(u / HALF) | 0, (v / HALF) | 0];
        if (front <= 0 || !(u >= 0 && v >= 0 && a < small.w && b < small.h)) continue;
        pairs.push([now.grey[y * now.w + x], small.grey[b * small.w + a] * gain]);
        break;
      }
    }
  }
  if (pairs.length < 0.15 * all) return 0;
  const gain = usual(pairs.filter(([, b]) => b > 12).map(([a, b]) => a / b));
  // Where all is of one colour, everything fits: count what is bright and dark alike.
  const cut = pairs.reduce((s, [, b]) => s + gain * b, 0) / pairs.length;
  const count = [[0, 0], [0, 0]];
  for (const [a, b] of pairs) {
    const k = gain * b > cut ? 1 : 0;
    count[k][0]++;
    if (Math.abs(a - gain * b) < 12 + 0.12 * gain * b) count[k][1]++;
  }
  return count.reduce((s, [n, same]) => s + (n ? same / n : 0), 0) / 2;
}

// How the underlay lies in a picture although much of its pattern looks alike: all ways
// that explain some spots are compared with the whole picture. Returns F or null.
function byWhole(now, small, refs) {
  const pairs = [];
  for (const ref of refs) for (const [i, j, d] of alikes(ref, now)) pairs.push({ g: ref.at[i], p: now.at[j], seen: now.seen[j], j, d, k: ref.size[i] / now.size[j] });
  if (pairs.length < 12) return null;
  pairs.sort((a, b) => a.d - b.d);
  const random = dice(9);
  const ways = [];
  const pick = () => pairs[Math.floor(random() ** 1.5 * pairs.length)];
  const mark = new Int32Array(now.x.length).fill(-1);
  for (let t = 0; t < TRIES; t++) {
    const [a, b] = [pick(), pick()];
    const [dx, dy] = [b.p[0] - a.p[0], b.p[1] - a.p[1]];
    const [du, dv] = [b.g[0] - a.g[0], b.g[1] - a.g[1]];
    const l = dx * dx + dy * dy;
    if (l < (25 * now.cell) ** 2) continue;
    const [c, s] = [(dx * du + dy * dv) / l, (dx * dv - dy * du) / l];
    const scale = Math.hypot(c, s);
    if (scale < 0.3 || scale > 3.3 || Math.abs(Math.log(scale / a.k)) > 0.3 || Math.abs(Math.log(scale / b.k)) > 0.3) continue;
    const [e, f] = [a.g[0] - c * a.p[0] + s * a.p[1], a.g[1] - s * a.p[0] - c * a.p[1]];
    const off = (5 * now.cell * scale) ** 2;
    let count = 0;
    for (const { g, p, j } of pairs) {
      if (mark[j] === t || (c * p[0] - s * p[1] + e - g[0]) ** 2 + (s * p[0] + c * p[1] + f - g[1]) ** 2 > off) continue;
      mark[j] = t;
      count++;
    }
    if (count >= 6) ways.push({ c, s, e, f, count, scale });
  }
  ways.sort((a, b) => b.count - a.count);
  const [mx, my] = now.at.length ? [0, 1].map((k) => now.at.reduce((sum, p) => sum + p[k], 0) / now.at.length) : [0, 0];
  const chosen = [];
  for (const way of ways) {
    const { c, s, e, f, scale } = way;
    way.at = [c * mx - s * my + e, s * mx + c * my + f];
    if (chosen.some((o) => Math.hypot(o.at[0] - way.at[0], o.at[1] - way.at[1]) < 10 * now.cell * scale && Math.hypot(o.c - c, o.s - s) < 0.1 * scale)) continue;
    chosen.push(way);
    if (chosen.length >= PLACES) break;
  }
  let best = null;
  const judge = (F) => {
    const share = F ? likeness(F, small) : 0;
    if (share > (best?.share ?? 0)) best = { F, share };
    return share;
  };
  for (const { c, s, e, f } of chosen) {
    const l = c * c + s * s;
    // From the underlay to this picture laid flat, and from there into the picture.
    const F = product(now.back, [c / l, s / l, -(c * e + s * f) / l, -s / l, c / l, (s * e - c * f) / l, 0, 0, 1]);
    judge(F);
    // The sensor is a little off, and so are the spots: as all that fit have it.
    let G = F;
    for (const off of [9, 6, 4]) {
      const near = new Map();
      for (const pair of pairs) {
        const [u, v, w] = map(G, ...pair.g);
        const d = w > 0 ? Math.hypot(u - pair.seen[0], v - pair.seen[1]) : Infinity;
        if (d < off && d < (near.get(pair.j)?.d ?? Infinity)) near.set(pair.j, { d, pair });
      }
      if (near.size < 16) break;
      const list = [...near.values()].map(({ pair }) => pair);
      G = homography(list.map((q) => q.g), list.map((q) => q.seen));
      if (!G) break;
      if (map(G, ...list[0].g)[2] < 0) G = G.map((v) => -v);
      judge(G);
    }
  }
  return best;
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

// Thick cloth is not a plane: seen from another side its waves shift the pattern a little,
// differently from place to place. Moves what is expected to where it is seen.
function nestled(now, before) {
  const { w, h } = now;
  const [EVERY, HALFWAY, REACH] = [10, 9, 7];
  const [cols, rows] = [Math.floor(w / EVERY), Math.floor(h / EVERY)];
  const at = (k, all) => Math.min(all - 1, k * EVERY + EVERY / 2);
  const found = Array.from({ length: cols * rows }, (_, k) => {
    const [cx, cy] = [at(k % cols, w), at((k / cols) | 0, h)];
    const score = (dx, dy) => {
      let [n, a, b, aa, bb, ab] = [0, 0, 0, 0, 0, 0];
      for (let y = Math.max(0, cy - HALFWAY, dy); y <= Math.min(h - 1, cy + HALFWAY, h - 1 + dy); y += 2) {
        for (let x = Math.max(0, cx - HALFWAY, dx); x <= Math.min(w - 1, cx + HALFWAY, w - 1 + dx); x += 2) {
          const q = (y - dy) * w + x - dx;
          if (!before.known[q]) continue;
          const [u, v] = [now.grey[y * w + x], before.grey[q]];
          n++;
          a += u;
          b += v;
          aa += u * u;
          bb += v * v;
          ab += u * v;
        }
      }
      if (n < 60) return 0;
      const [va, vb] = [aa / n - (a / n) ** 2, bb / n - (b / n) ** 2];
      return va < 60 || vb < 60 ? 0 : (ab / n - (a / n) * (b / n)) / Math.sqrt(va * vb);
    };
    const still = score(0, 0);
    if (still > 0.9) return [0, 0, still];
    let best = [0, 0, still];
    // Near places first: among equals, the shift is the smaller one.
    for (let dy = -REACH; dy <= REACH; dy++) {
      for (let dx = -REACH; dx <= REACH; dx++) {
        const s = score(dx, dy) - 0.01 * Math.hypot(dx, dy);
        if (s > best[2]) best = [dx, dy, s];
      }
    }
    return best[2] > 0.6 ? best : null;
  });
  // Neighbours move alike; one alone is chance.
  const field = found.map((own, k) => {
    const [x, y] = [k % cols, (k / cols) | 0];
    const list = [];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (x + a >= 0 && x + a < cols && y + b >= 0 && y + b < rows && found[(y + b) * cols + x + a]) list.push(found[(y + b) * cols + x + a]);
    if (list.length < 3) return [0, 0];
    const own2 = [0, 1].map((c) => list.map((l) => l[c]).sort((p, q) => p - q)[list.length >> 1]);
    return own && Math.hypot(own[0] - own2[0], own[1] - own2[1]) <= 2 ? own : own2;
  });
  const out = { known: new Float32Array(w * h), grey: new Float32Array(w * h), red: new Float32Array(w * h), blue: new Float32Array(w * h) };
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(rows - 1.001, (y - EVERY / 2) / EVERY));
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(cols - 1.001, (x - EVERY / 2) / EVERY));
      const k = (fy | 0) * cols + (fx | 0);
      const [a, b] = [fx - (fx | 0), fy - (fy | 0)];
      const shift = (c) => Math.round((field[k][c] * (1 - a) + field[k + 1][c] * a) * (1 - b) + (field[k + cols][c] * (1 - a) + field[k + cols + 1][c] * a) * b);
      const [u, v] = [x - shift(0), y - shift(1)];
      if (u < 0 || v < 0 || u >= w || v >= h) continue;
      const [p, q] = [y * w + x, v * w + u];
      for (const name of ['known', 'grey', 'red', 'blue']) out[name][p] = before[name][q];
    }
  }
  return out;
}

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

// How the underlay lies in a picture, by the spots that clearly are the same. F or null.
function bySpots(spots) {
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
  return found?.F ?? null;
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
  if (restart) empty = seen = laid = [];
  const now = first ?? photo;
  if (!now || (photo && !empty.length)) return null;
  const { width, height, rgba } = now;
  const small = smaller(now);
  const flat = now.down ? flattened(now, first ? 800 : 450) : null;
  const whole = flat && laid.length ? byWhole(flat, small, laid) : null;
  let F = whole?.share > CERTAIN ? whole.F : null;
  // The empty ones thoroughly, the others quickly, and only if needed.
  const spots = F && !first ? null : findSpots({ width, height, rgba, whole: true, ...(first ? { limit: 640, most: 800 } : { limit: 480, most: 420 }) });
  const n = spots?.x.length;
  if (!empty.length) {
    if (n < LEAST) return { spots: n, fits: true };
    const H = levelled(now);
    F = inverse(H);
    const at = Array.from(spots.x, (x, i) => map(H, x, spots.y[i]));
    const down = at.flatMap((g, i) => (g[2] > 0.05 ? [i] : [])); // below the horizon
    empty = [{ F, small, gain: 1, middle: map(H, width / 2, height * 0.6).slice(0, 2) }];
    seen = [{ spots: take(spots, down), at: down.map((i) => at[i].slice(0, 2)) }];
    laid = flat ? [flat] : [];
    return { spots: n, fits: true };
  }
  F ??= bySpots(spots);
  if (!F) return first ? { spots: n, fits: false } : null;
  const H = inverse(F);
  const before = expected(F, small.w, small.h);
  const kind = tidy(alike(small, first ? before : nestled(small, before)), small.w, small.h);
  const known = () => {
    const at = Array.from(spots.x, (x, i) => map(H, x, spots.y[i]).slice(0, 2));
    const lying = at.flatMap((_, i) => (first || kind[Math.min(small.h - 1, (spots.y[i] / HALF) | 0) * small.w + Math.min(small.w - 1, (spots.x[i] / HALF) | 0)] === 2 ? [i] : []));
    return { spots: take(spots, lying), at: lying.map((i) => at[i]) };
  };
  if (first) {
    const ratios = [];
    for (let p = 0; p < before.grey.length; p += 7) if (before.known[p] && small.grey[p] > 12) ratios.push(before.grey[p] / small.grey[p]);
    empty.push({ F, small, gain: usual(ratios) });
    seen.splice(empty.length - 1, 0, known());
    if (flat) laid.push(onGround(flat, H));
    return { spots: n, fits: true };
  }
  const entry = spots && known();
  if (entry?.at.length >= SURE) seen.push(entry);
  if (seen.length > KEPT) seen.splice(empty.length + 1 + ((seen.length * 7) % (KEPT - empty.length - 2)), 1);
  const bare = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) bare[y * width + x] = kind[Math.min(small.h - 1, (y / HALF) | 0) * small.w + Math.min(small.w - 1, (x / HALF) | 0)];
  return { bare, H, odd: odd(kind, small.w, small.h) };
}
