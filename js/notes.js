// What a calculation has found out so far, kept on the phone. A phone may close the
// app as soon as it is left; opened again, the calculation then skips what it
// already knows. Calculations take the same steps in the same order, so results are
// noted by their place in that order.
const FORMAT = 1; // to be raised when results of an older version must not be used

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('photo-to-3d-notes', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('notes');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('notes', mode);
      const request = action(transaction.objectStore('notes'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

// Without a place to keep them, everything is simply calculated again.
const quietly = (mode, action) => run(mode, action).catch((error) => console.warn(error));

export const forget = () => quietly('readwrite', (s) => s.clear());

// about: everything the results depend on; notes about anything else are thrown away.
export async function noteFor(about) {
  const subject = `${FORMAT} ${about}`;
  if ((await quietly('readonly', (s) => s.get('about'))) === subject) return;
  await forget();
  await quietly('readwrite', (s) => s.put(subject, 'about'));
}

// Returns recall(label, work): what work() returned the last time at this place, or
// else what it returns now. From the first gap on, everything is calculated anew:
// older notes would not fit what comes out now.
export function notebook() {
  let place = 0;
  let known = true;
  return async (label, work) => {
    const key = `${place++} ${label}`;
    if (known) {
      const note = await quietly('readonly', (s) => s.get(key));
      if (note) return note.value;
      known = false;
    }
    const value = await work();
    await quietly('readwrite', (s) => s.put({ value }, key));
    return value;
  };
}

// A crew (see crew.js) that does no work twice.
export function remembering(crew, recall) {
  return {
    ...crew,
    async run(name, jobs, tell = () => {}, shared = {}) {
      const results = await recall(`${name} ${jobs.length}`, () => crew.run(name, jobs, tell, shared));
      tell(1);
      return results;
    },
  };
}
