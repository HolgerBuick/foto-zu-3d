// Asks sfm/underlay.js in a worker of its own what the empty underlay looks like, and
// where it shows in later pictures.
import { sight } from './stand.js';

const PATIENCE = 15000; // ms for one picture

export function watchUnderlay() {
  let worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const waiting = [];
  let known = false;
  const stop = () => {
    worker?.terminate();
    worker = null;
    known = false;
    for (const { resolve } of waiting.splice(0)) resolve(null);
  };
  // Only an extra: without it, the outlines are those the recognition finds.
  worker.onerror = (event) => (event.preventDefault(), stop());
  worker.onmessage = ({ data }) => {
    if (data.error) return console.warn(data.error), stop();
    if ('done' in data) waiting.shift()?.resolve(data.done);
  };
  function ask(job) {
    if (!worker) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(stop, PATIENCE * (1 + waiting.length));
      waiting.push({ resolve: (found) => (clearTimeout(timer), resolve(found)) });
      worker.postMessage({ name: 'underlay', job });
    });
  }
  const plain = ({ width, height, rgba, down = null }, fov) => ({ width, height, rgba, down, fov });
  return {
    // first: forget what was shown before. Returns { spots, fits } or null.
    async learn(photo, fov, first) {
      const found = await ask({ restart: first, empty: plain(photo, fov) });
      known = Boolean(found) && (known || first);
      return found;
    },
    // Returns { bare, H, odd }, see sfm/underlay.js, or null.
    async find(photo, fov) {
      return known ? ask({ photo: plain(photo, fov) }) : null;
    },
    // Where the thing stands, for stand.js.
    stand: (photo, fov, mask) => (photo.lies && photo.down ? sight({ ...plain(photo, fov) }, mask, photo.lies) : null),
    forget: () => (known = false),
    get known() {
      return known;
    },
    stop,
  };
}
