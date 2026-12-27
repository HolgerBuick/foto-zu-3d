// Picks good pictures out of moving ones: sharp, and different from the last.
import { shrink } from './photos.js';

const SIDE = 160;

// A small grey copy with a measure of how sharp it is.
export function glance(image, w, h) {
  const { canvas, context } = shrink(image, w, h, SIDE);
  const { width, height } = canvas;
  const { data } = context.getImageData(0, 0, width, height);
  const grey = new Float32Array(width * height);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.3 * data[i * 4] + 0.55 * data[i * 4 + 1] + 0.15 * data[i * 4 + 2];
  // Only the middle counts, that is where the object is.
  let sharp = 0;
  for (let y = height >> 2; y < (height * 3) >> 2; y++) {
    for (let x = width >> 2; x < (width * 3) >> 2; x++) {
      const i = y * width + x;
      sharp += (4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - width] - grey[i + width]) ** 2;
    }
  }
  return { grey, sharp, width, height, rgba: data };
}

// How much two of them differ, 0..255.
export const difference = (a, b) => (a && b ? a.grey.reduce((s, v, i) => s + Math.abs(v - b.grey[i]), 0) / a.grey.length : Infinity);
const CHANGE = 3.5; // of 255, on average

// Watches a running video and calls onPicture(large) about every `pause` ms with
// the sharpest picture of that time, if anything changed. onBlur: moving too fast.
// timing() is asked each time: { every: ms between two looks, pause, all: none is left
// out, the choice is made later }. onPicture(large, { grey, sharp, width, height }).
// Returns { stop(), restart(): forget what was seen before now, moving() }.
export function watchForPictures(video, onPicture, onBlur, timing = () => ({ every: 110, pause: 650 })) {
  let best = null;
  let last = null;
  let since = performance.now();
  let timer = 0;
  const look = () => {
    const { every, pause, all } = timing();
    timer = setTimeout(look, every);
    const { videoWidth: w, videoHeight: h } = video;
    if (!w) return;
    const now = glance(video, w, h);
    if (!best || now.sharp > best.sharp) best = { ...now, large: shrink(video, w, h) };
    if (performance.now() - since < pause) return;
    const { large, ...seen } = best;
    best = null;
    // In step with the pause, however long a single look takes.
    since = Math.max(since + pause, performance.now() - every);
    if (!all && difference(seen, last) < CHANGE) return;
    if (!all && last && seen.sharp < last.sharp * 0.3) {
      last.sharp *= 0.8; // perhaps this side is just plainer
      onBlur();
      return;
    }
    last = seen;
    onPicture(large, seen);
  };
  look();
  const restart = () => {
    best = null;
    since = performance.now();
  };
  return { stop: () => clearTimeout(timer), restart, moving: () => false };
}

// Good pictures from a video file, one after the other; tell(share) reports progress.
export async function* picturesOf(file, tell) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = URL.createObjectURL(file);
  const until = (name) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Das Video lässt sich nicht lesen.')), 15000);
    video.addEventListener(name, () => (clearTimeout(timer), resolve()), { once: true });
    video.addEventListener('error', () => (clearTimeout(timer), reject(new Error('Dieses Video-Format kann der Browser nicht lesen.'))), { once: true });
  });
  try {
    await until('loadeddata');
    if (!Number.isFinite(video.duration)) {
      // Browser recordings do not say how long they are until the end was seen.
      video.currentTime = 1e6;
      await until('seeked');
    }
    const length = video.duration;
    const wanted = Math.max(16, Math.min(48, Math.round(length * 2.5)));
    const tries = 3;
    let last = null;
    for (let k = 0; k < wanted; k++) {
      let best = null;
      for (let j = 0; j < tries; j++) {
        video.currentTime = Math.min(length - 0.02, ((k + (j + 0.5) / tries) / wanted) * length);
        await until('seeked');
        const now = glance(video, video.videoWidth, video.videoHeight);
        if (!best || now.sharp > best.sharp) best = { ...now, large: shrink(video, video.videoWidth, video.videoHeight) };
      }
      tell((k + 1) / wanted);
      if (difference(best, last) < CHANGE) continue;
      last = best;
      yield best.large;
    }
  } finally {
    URL.revokeObjectURL(video.src);
    video.removeAttribute('src');
    video.load();
  }
}
