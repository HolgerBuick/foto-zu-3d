// Choosing the pictures of a quick recording (Node only): equal steps around the
// object, however unevenly one went, and the sharp ones. Usage: node test/pick.mjs
import assert from 'node:assert/strict';
import { pick } from '../js/pick.js';

const [width, height] = [120, 160];
// A striped picture, moved on by `turn`.
const picture = (turn) => Float32Array.from({ length: width * height }, (_, i) => 128 + 100 * Math.sin((i % width) / 9 + turn / 20) * Math.cos(Math.floor(i / width) / 13 + turn / 33));
// One full circle: the first half of the time covers only a quarter of it.
const angle = (i) => (i < 60 ? (i * 90) / 60 : 90 + ((i - 60) * 270) / 60);
const steps = (list) => list.slice(1).map((a, k) => a - list[k]);
const sharp = (i) => (i % 2 ? 100 : 10);

const walked = Array.from({ length: 120 }, (_, i) => ({ width, height, grey: picture(0), sharp: sharp(i), heading: (angle(i) + 300) % 360 }));
const around = pick(walked, 24);
assert.equal(new Set(around).size, 24);
assert.ok(Math.max(...steps(around.map(angle))) < 30 && Math.min(...steps(around.map(angle))) > 5, 'equal angles by the sensor');
assert.ok(around.filter((i) => i % 2).length >= 20, 'the sharp ones');

// The phone stays, the object turns.
const turned = Array.from({ length: 120 }, (_, i) => ({ width, height, grey: picture(angle(i)), sharp: sharp(i), heading: 42 }));
const seen = pick(turned, 24).map(angle);
assert.ok(seen.filter((a) => a < 90).length <= 9, `equal angles by the pictures (${seen.filter((a) => a < 90).length} of 24 in the slow quarter)`);

assert.deepEqual(pick(walked.slice(0, 5), 24), [0, 1, 2, 3, 4]);
console.log('ok');
