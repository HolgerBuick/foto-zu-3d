// Of the many pictures of a quick recording, those that go around the object in equal
// steps, and of each step the sharpest.
const TURNED = 60; // degrees the phone has to turn for its sensor to tell the way
const STILL = 0.3; // degrees between two pictures that are just a trembling hand
const NOISE = 1.5; // of 255: change of a picture where nothing moves
const SHIFT = 2; // small pixels the hand may have moved between two pictures
const FAR = 10; // of 255: changed so much, a picture is the one to compare with

// How much the middle of two small grey pictures differs, at the best small shift.
function change(a, b) {
  const { width, height } = a;
  let best = Infinity;
  for (let dy = -SHIFT; dy <= SHIFT; dy++) {
    for (let dx = -SHIFT; dx <= SHIFT; dx++) {
      let sum = 0;
      let n = 0;
      for (let y = height >> 3; y < height - (height >> 3); y += 2) {
        for (let x = width >> 3; x < width - (width >> 3); x += 2) {
          sum += Math.abs(a.grey[y * width + x] - b.grey[(y + dy) * width + x + dx]);
          n++;
        }
      }
      best = Math.min(best, sum / n);
    }
  }
  return best;
}

// The way gone up to each picture. Walking around the object turns the phone just as
// far; if it stays, the object is turned, and the pictures have to tell.
export function way(shots) {
  let turned = 0;
  const bySensor = shots.map(({ heading }, i) => {
    const step = i ? Math.abs(((((heading - shots[i - 1].heading) % 360) + 540) % 360) - 180) : 0;
    return (turned += step > STILL ? step : 0);
  });
  if (turned >= TURNED && shots.every((s) => Number.isFinite(s.heading))) return bySensor;
  // Against a picture some way back: from one to the next, a slow turn would pass for
  // the trembling of the hand.
  let anchor = 0;
  let base = 0;
  let gone = 0;
  return shots.map((shot, i) => {
    if (!i) return 0;
    const changed = Math.max(0, change(shots[anchor], shot) - NOISE);
    // Never quite standing still: pictures of the same view keep their order.
    gone = Math.max(gone + 0.01, base + changed);
    if (changed > FAR) [anchor, base] = [i, gone];
    return gone;
  });
}

// shots: in the order taken, each { grey, width, height, sharp, heading (degrees or
// null) }. Returns the indices of `count` of them (all, if there are no more), in order.
export function pick(shots, count) {
  if (count >= shots.length) return shots.map((_, i) => i);
  const at = way(shots);
  const step = at.at(-1) / count || 1;
  const chosen = new Set();
  const empty = [];
  for (let k = 0; k < count; k++) {
    const middle = (k + 0.5) * step;
    let best = -1;
    let most = -1;
    at.forEach((s, i) => {
      const off = Math.abs(s - middle) / (step / 2);
      // Sharpness first, but of two alike the one closer to the middle of the step.
      const value = shots[i].sharp * (1 - 0.4 * off);
      if (off <= 1 && !chosen.has(i) && value > most) [best, most] = [i, value];
    });
    if (best < 0) empty.push(middle);
    else chosen.add(best);
  }
  // Where the way went too fast for a picture in every step: the closest ones left.
  for (const middle of empty) {
    let best = -1;
    at.forEach((s, i) => {
      if (!chosen.has(i) && (best < 0 || Math.abs(s - middle) < Math.abs(at[best] - middle))) best = i;
    });
    chosen.add(best);
  }
  return [...chosen].sort((a, b) => a - b);
}
