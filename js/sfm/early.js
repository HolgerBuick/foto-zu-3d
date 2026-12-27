// The calculation that begins while pictures are still being taken. With every new
// picture it finds out from where that was taken, so that the guide (../guide.js) knows
// which pictures are of use, which have to be taken again, and what is still missing.
// Runs in a worker of its own and remembers what it has seen. The cameras found here
// are where the final calculation goes on from.
import { boundingBox } from '../segment.js';
import { signedDistance } from '../calibrate.js';
import { carve } from '../carve.js';
import { toMesh } from '../mesh.js';
import { apply } from '../geometry.js';
import { findSpots, locate } from './arrange.js';
import { digest } from './features.js';
import { carryOn, map } from './mapper.js';
import { compare, largest, match } from './match.js';

const LIMIT = 2; // pixels a match may be off
const RECENT = 3; // compared with so many pictures before it
const ALIKE = 6; // and with those that look most alike
const PLAIN = 130; // fewer spots on the object are too little to go by
const SMALL = 2; // the preview is made from pictures that much smaller
const DEG = 180 / Math.PI;

let shots = [];
let links = []; // { a, b, pairs, R, parallax }, a and b: ids
let cameras = new Map(); // id: { R, t, focal }
let fresh = 0; // pictures placed since everything was last corrected
let since = 0; // pictures added since everything was last put together from scratch

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

// job: { restart }, forgets everything
//   { add: { id, lying, turned, width, height, mask, hand, rgba, fov } }
//     lying: number of the way the object lies; turned: it is turned in the hand, so
//     that its surroundings say nothing
//   { drop: [id] }, those pictures are gone
//   { shape: true }, a small coloured model of what is known so far
// Returns { shots: [{ id, spots, linked, placed, around, height }], joined } and for
// `shape` also { model }. around, height: from where it was taken, in degrees as seen
// from the object, anticlockwise from above; joined: whether pictures of the object lying
// another way fit those from before; joins: the same for each way by its number.
export function early({ restart, add, drop, shape }) {
  if (restart) {
    [shots, links, cameras] = [[], [], new Map()];
    fresh = since = 0;
  }
  if (drop) {
    const gone = new Set(drop);
    shots = shots.filter((s) => !gone.has(s.id));
    links = links.filter((l) => !gone.has(l.a) && !gone.has(l.b));
    for (const id of drop) cameras.delete(id);
  }
  if (add) join(add);
  const place = overview();
  return { shots: tell(place), joined: joined(), joins: joins(), cameras: Object.fromEntries(cameras), plain: plain(), ...(shape ? { model: place && model(place) } : {}) };
}

const plain = () => shots.length > 0 && median(shots.map((s) => s.own)) < PLAIN;

function spotsOf({ width, height, mask, hand, rgba, turned }) {
  const known = hand ? mask.map((v, k) => (hand[k] ? 0 : v)) : mask;
  const box = boundingBox(known, width, height);
  if (!box) return null;
  const clear = signedDistance(known, width, height);
  const own = findSpots({ width, height, box, clear, tex: { x: 0, y: 0, scale: 1, width, height, rgba }, limit: 640, most: 600 });
  const n = own.x.length;
  if (turned) return { own: n, spots: own, clear, box, known };
  // Around the object: everything but the object and a hand.
  const all = findSpots({ width, height, rgba, whole: true, limit: 640, most: 700 });
  const outside = [];
  all.x.forEach((x, i) => {
    const p = Math.min(height - 1, all.y[i] | 0) * width + Math.min(width - 1, x | 0);
    if (clear[p] < -1 && !hand?.[p]) outside.push(i);
  });
  const both = (name) => Float32Array.from([...own[name], ...outside.map((i) => all[name][i])]);
  const codes = new Uint8Array((n + outside.length) * 128);
  codes.set(own.codes);
  outside.forEach((i, k) => codes.set(all.codes.subarray(i * 128, i * 128 + 128), (n + k) * 128));
  return { own: n, spots: { x: both('x'), y: both('y'), size: both('size'), codes, bits: digest(codes) }, clear, box, known };
}

// The first n spots only: those on the object.
const front = (s) => (s.front ??= { ...s, x: s.x.slice(0, s.own), y: s.y.slice(0, s.own), size: s.size.slice(0, s.own), codes: s.codes.subarray(0, s.own * 128), bits: s.bits.subarray(0, s.own * 4) });

function join({ id, lying = 0, turned = false, width, height, mask, hand, rgba, fov }) {
  const found = spotsOf({ width, height, mask, hand, rgba, turned });
  if (!found) return;
  const now = {
    id, lying, turned, own: found.own, ...found.spots,
    focal: Math.max(width, height) / 2 / Math.tan(fov / 2 / DEG), cx: width / 2, cy: height / 2,
    group: `${fov}/${Math.max(width, height)}`, loose: 0.15,
    little: little(found, rgba, width, height),
  };
  now.quick = largest(now);
  now.quickOwn = largest(front(now));
  // Lying another way only the object itself can be compared.
  const alone = (o) => o.lying !== lying || o.turned || turned;
  const recent = shots.filter((o) => o.lying === lying).slice(-RECENT);
  const alike = shots.filter((o) => !recent.includes(o))
    .map((o) => ({ o, score: match(alone(o) ? o.quickOwn : o.quick, alone(o) ? now.quickOwn : now.quick).length }))
    .filter(({ score }) => score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, ALIKE)
    .map(({ o }) => o);
  for (const o of [...recent, ...alike]) {
    const pair = alone(o) ? [front(o), front(now)] : [o, now];
    // The background stays behind when the phone is carried, and so counts as moving.
    const [link] = compare({ photos: pair, pairs: [[0, 1]], limit: LIMIT, still: !alone(o) });
    if (link) links.push({ ...link, a: o.id, b: id });
  }
  shots.push(now);
  since++;
  mapAll();
}

// Places what can be placed.
function mapAll() {
  if (shots.length < 4) return;
  const at = new Map(shots.map((s, k) => [s.id, k]));
  const photos = shots.map(({ x, y, focal, cx, cy, group, loose }) => ({ x, y, focal, cx, cy, group, loose }));
  const matches = links.map((l) => ({ ...l, a: at.get(l.a), b: at.get(l.b) })).sort((p, q) => p.a - q.a || p.b - q.b);
  const linked = new Set(links.flatMap((l) => [l.a, l.b])).size;
  const before = cameras.size;
  let found = null;
  if (before >= 4) {
    const polish = fresh >= 6;
    found = carryOn({ photos, matches, limit: LIMIT, known: shots.map((s) => cameras.get(s.id) ?? null), polish });
    if (polish) fresh = 0;
  }
  // Not on a good way: from scratch, but not with every picture.
  if ((found?.placed ?? 0) < 0.7 * linked && linked >= 4 && (!found || since >= 6)) {
    since = 0;
    const again = map({ photos, matches, limit: LIMIT });
    if (again && again.placed > (found?.placed ?? 0)) [found, fresh] = [again, 0];
  }
  if (!found) return;
  cameras = new Map(found.poses.flatMap((p, k) => (p ? [[shots[k].id, p]] : [])));
  fresh += Math.max(0, cameras.size - before);
}

// A small copy with its outline, for the preview.
function little({ known }, rgba, width, height) {
  const [w, h] = [Math.floor(width / SMALL), Math.floor(height / SMALL)];
  const mask = new Uint8Array(w * h);
  const small = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * SMALL * width + x * SMALL;
      mask[y * w + x] = known[i];
      for (let k = 0; k < 4; k++) small[(y * w + x) * 4 + k] = rgba[i * 4 + k];
    }
  }
  return { width: w, height: h, mask, rgba: small, box: boundingBox(mask, w, h), sdf: signedDistance(mask, w, h) };
}

// All cameras around the object, upright, or null.
function overview() {
  const list = shots.filter((s) => cameras.has(s.id) && s.little.box);
  if (list.length < 6) return null;
  const photos = list.map(({ id, little: l }) => ({ ...l, clear: l.sdf, focal: cameras.get(id).focal / SMALL, number: id }));
  return locate(photos, { poses: list.map(({ id }) => cameras.get(id)), error: 1 });
}

function tell(place) {
  const linked = new Set(links.flatMap((l) => [l.a, l.b]));
  const views = new Map((place?.views ?? []).map((v) => [v.number, v]));
  return shots.map(({ id, own, lying }) => {
    const eye = views.get(id)?.eye;
    return {
      id, lying, spots: own, linked: linked.has(id), placed: cameras.has(id),
      around: eye ? Math.atan2(eye[0], eye[2]) * DEG : null,
      height: eye ? Math.atan2(eye[1], Math.hypot(eye[0], eye[2])) * DEG : null,
    };
  });
}

// For every way it lay: do enough of its pictures have a place among the first ones?
function joins() {
  const count = (lying) => shots.filter((s) => s.lying === lying && cameras.has(s.id)).length;
  return Object.fromEntries([...new Set(shots.map((s) => s.lying))].map((l) => [l, count(0) >= 3 && count(l) >= 3]));
}

// Do pictures of every way the object lay belong together by now?
function joined() {
  const first = shots.filter((s) => s.lying === 0 && cameras.has(s.id)).length;
  const later = shots.filter((s) => s.lying > 0 && cameras.has(s.id)).length;
  return first >= 3 && later >= 3;
}

function model({ views, ball }) {
  const sure = views.filter((v) => v.trusted);
  if (sure.length < 8) return null;
  const radius = ball.max[0] * 0.8;
  const space = { min: [-radius, -radius, -radius], max: [radius, radius, radius] };
  const grid = carve(sure, space, 44, () => {}, sure.length >= 14 ? Math.round(sure.length * 0.08) : 0);
  const { positions, normals, indices } = toMesh(grid);
  if (!indices.length) return null;
  // Each corner has the colour of the photo that looks at it most directly.
  const colours = new Float32Array(positions.length);
  const q = [0, 0, 0];
  for (let i = 0; i < positions.length; i += 3) {
    let best = null;
    let most = -2;
    for (const v of sure) {
      const d = v.eye.map((e, k) => e - positions[i + k]);
      const facing = (d[0] * normals[i] + d[1] * normals[i + 1] + d[2] * normals[i + 2]) / Math.hypot(...d);
      if (facing > most) [best, most] = [v, facing];
    }
    apply(best.P, positions[i], positions[i + 1], positions[i + 2], q);
    const p = Math.max(0, Math.min(best.height - 1, q[1] | 0)) * best.width + Math.max(0, Math.min(best.width - 1, q[0] | 0));
    for (let k = 0; k < 3; k++) colours[i + k] = best.rgba[p * 4 + k] / 255;
  }
  return { positions, normals, indices, colours, radius };
}
