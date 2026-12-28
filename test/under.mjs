// A cup with a handle and something printed on its bottom, photographed standing and
// then on its head: the bottom must get there, the right way round.
import assert from 'node:assert';
import { signedDistance } from '../js/calibrate.js';
import { apply } from '../js/geometry.js';
import { ring } from '../js/round.js';
import { turnedOver, underside } from '../js/under.js';

const [W, H, F] = [240, 320, 330];
const [R, LOW, TOP] = [0.15, -0.2, 0.2];
const heights = Array.from({ length: 100 }, (_, k) => LOW + ((k + 0.5) / 100) * (TOP - LOW));
const body = { axis: { x: 0, z: 0, a: 0, b: 0 }, heights, radii: heights.map(() => R) };
// The handle points to the angle HANDLE.
const HANDLE = 0.6;
const points = Array.from({ length: 28 }, (_, k) => {
  const out = R + 0.015 + 0.09 * Math.cos((k * Math.PI) / 14);
  return [out * Math.cos(HANDLE), 0.11 * Math.sin((k * Math.PI) / 14), out * Math.sin(HANDLE)];
});
const grip = ring(body, points, 0.018);

const noise = (a, b) => Math.abs(Math.sin(a * 127.1 + b * 311.7) * 43758.5453) % 1;
// The print: blocks of different grey, round the side and on the bottom.
const side = (angle, y) => 60 + 180 * noise(Math.floor(((angle + 7) / (2 * Math.PI)) * 36) % 36, Math.floor(y * 22 + 9));
const bottom = (x, z) => 100 + 150 * noise(Math.floor(x * 40 + 30), Math.floor(z * 40 + 50));

// What the camera sees along a ray, in the frame of the object.
function colour(eye, dir) {
  let [near, grey] = [Infinity, null];
  const at = (t) => eye.map((e, k) => e + t * dir[k]);
  const a = dir[0] ** 2 + dir[2] ** 2;
  const b = eye[0] * dir[0] + eye[2] * dir[2];
  const d = b * b - a * (eye[0] ** 2 + eye[2] ** 2 - R * R);
  if (d > 0) {
    const t = (-b - Math.sqrt(d)) / a;
    const [x, y, z] = at(t);
    if (t > 0 && y > LOW && y < TOP) [near, grey] = [t, side(Math.atan2(z, x), y)];
  }
  for (const [y, paint] of [[LOW, bottom], [TOP, () => 200]]) {
    const t = (y - eye[1]) / dir[1];
    const [x, , z] = at(t);
    if (t > 0 && t < near && x * x + z * z < R * R) [near, grey] = [t, paint(x, z)];
  }
  for (const p of points) {
    const o = p.map((v, k) => eye[k] - v);
    const h = o[0] * dir[0] + o[1] * dir[1] + o[2] * dir[2];
    const q = h * h - (o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - 0.018 ** 2);
    if (q > 0 && -h - Math.sqrt(q) < near) [near, grey] = [-h - Math.sqrt(q), 150];
  }
  return grey;
}

// A photo from angle and elevation; over: the object stands on its head, turned by
// `turn` and moved by (dx, dz).
function photo(number, angle, elevation, over = null) {
  const eye = [Math.cos(elevation) * Math.cos(angle), Math.sin(elevation), Math.cos(elevation) * Math.sin(angle)];
  const back = eye.slice();
  const right = [back[2], 0, -back[0]].map((v) => v / Math.hypot(back[0], back[2]));
  const down = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]].map((v) => -v);
  if (down[1] > 0) down.forEach((v, k) => (down[k] = -v));
  const rows = [right, down, back.map((v) => -v)];
  const P = new Float64Array(12);
  const t = rows.map((r) => -(r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2]));
  for (let k = 0; k < 4; k++) {
    const column = k < 3 ? rows.map((r) => r[k]) : t;
    P[k] = F * column[0] + (W / 2) * column[2];
    P[4 + k] = F * column[1] + (H / 2) * column[2];
    P[8 + k] = column[2];
  }
  const rgba = new Uint8ClampedArray(W * H * 4).fill(30);
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = [(x + 0.5 - W / 2) / F, (y + 0.5 - H / 2) / F, 1];
      let dir = [0, 1, 2].map((k) => rows[0][k] * c[0] + rows[1][k] * c[1] + rows[2][k] * c[2]);
      dir = dir.map((v) => v / Math.hypot(...dir));
      let from = eye;
      if (over) {
        // Into the frame of the object: undo the move, then the turn onto its head.
        const [cs, sn] = [Math.cos(over.turn), Math.sin(over.turn)];
        const into = ([X, Y, Z]) => [cs * X + sn * Z, -Y, sn * X - cs * Z];
        from = into([eye[0] - over.dx, eye[1] - LOW - TOP, eye[2] - over.dz]);
        dir = into(dir);
      }
      const grey = colour(from, dir);
      if (grey === null) continue;
      mask[y * W + x] = 1;
      rgba.set([grey, grey, grey, 255], (y * W + x) * 4);
    }
  }
  const sdf = signedDistance(mask, W, H);
  return { number, width: W, height: H, focal: F, P, eye, mask, rgba, sdf, clear: sdf, open: false, tex: { x: 0, y: 0, scale: 1, width: W, height: H, rgba } };
}

const upright = Array.from({ length: 24 }, (_, k) => photo(k + 1, (k / 24) * 2 * Math.PI, k % 2 ? 0.45 : 0.8));
const over = { turn: 2.3, dx: 0.05, dz: -0.03 };
const turned = Array.from({ length: 10 }, (_, k) => photo(25 + k, 1 + k * 0.45, k % 2 ? 0.6 : 0.85, over));
const views = [...upright, ...turned];

const found = turnedOver(body, views);
assert.deepEqual(views.filter((_, i) => found[i]).map((v) => v.number), turned.map((v) => v.number), 'which photos are turned');
assert.equal(underside(body, grip, upright, false), null, 'standing photos show no underside');
const view = underside(body, grip, turned, false);
assert(view, 'no underside found');

// What the chosen camera sees on the model's bottom is what is printed there.
let [ab, aa, bb] = [0, 0, 0];
const q = [0, 0, 0];
for (let x = -0.1; x <= 0.1; x += 0.005) {
  for (let z = -0.1; z <= 0.1; z += 0.005) {
    apply(view.P, x, LOW, z, q);
    const seen = view.rgba[((q[1] | 0) * W + (q[0] | 0)) * 4] - 175;
    const true_ = bottom(0.96 * x, 0.96 * z) - 175; // (the camera takes a little less than the whole)
    ab += seen * true_;
    aa += seen * seen;
    bb += true_ * true_;
  }
}
const like = ab / Math.sqrt(aa * bb);
console.log('underside from photo', view.number, 'likeness', like.toFixed(2));
assert(like > 0.55, 'the print is not where it belongs');
console.log('ok');
