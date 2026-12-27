// What the calculation can show of its work, see show.js. Watches a crew (see crew.js)
// as it goes: what comes back is passed on in small portions.
const SPOTS = 250; // per photo
const PHOTOS = 24;
const PAIRS = 10;
const LINES = 40;

const some = (list, most) => (list.length <= most ? [...list] : Array.from({ length: most }, (_, k) => list[Math.floor((k * list.length) / most)]));

// send(news): see look() in show.js.
export function showing(crew, send) {
  let numbers = null; // of the photos, in the order they are compared in
  let spots = null;
  const tell = (name, jobs, shared, results) => {
    if (name === 'spots' && jobs.length >= 6 && jobs.every((j) => j.number !== undefined && !j.slanted)) {
      numbers = jobs.map((j) => j.number);
      spots = results;
      send({ spots: some(results.map((r, i) => i), PHOTOS).map((i) => ({ number: numbers[i], x: some(results[i].x, SPOTS), y: some(results[i].y, SPOTS) })) });
    }
    // Only the comparison that follows: later ones are about the surroundings.
    if (name === 'compare' && numbers) {
      const { photos } = shared;
      const links = results.flat().filter((m) => photos[m.a] && photos[m.b]).sort((p, q) => q.pairs.length - p.pairs.length);
      // Good ones, each photo only once.
      const used = new Set();
      const best = links.filter((m) => !used.has(m.a) && !used.has(m.b) && used.add(m.a).add(m.b)).slice(0, PAIRS);
      send({ pairs: best.map(({ a, b, pairs }) => ({ a: numbers[a], b: numbers[b], lines: some(pairs, LINES).map(([i, j]) => [photos[a].x[i], photos[a].y[i], photos[b].x[j], photos[b].y[j]]) })) });
      numbers = null;
    }
  };
  // Only an extra: it must never cost the model.
  const quietly = (action) => {
    try {
      action();
    } catch (error) {
      console.warn(error);
    }
  };
  return {
    ...crew,
    async run(name, jobs, progress, shared) {
      const results = await crew.run(name, jobs, progress, shared);
      quietly(() => tell(name, jobs, shared, results));
      return results;
    },
    // eyes: [[x, y, z]], where the cameras stood: object at the origin, Y up.
    cameras(eyes) {
      quietly(() => send({ cameras: eyes.map((e) => [...e]) }));
    },
  };
}
