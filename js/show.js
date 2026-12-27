// Pictures of what is going on while photos are looked at and a model is made: the
// thing picked out of a photo, the spots by which photos are recognised, which of them
// two photos share, and from where they were taken. All of it is what the calculation
// really found; drawing it now and then costs next to nothing.
const SIDE = 240; // longest side of the small copies
const EVERY = 1400; // ms each picture is shown

// The photo made small, everything but the thing darkened, with a bright edge.
export function cutout({ width, height, rgba, hand }, mask, side = SIDE) {
  const step = Math.max(width, height) / side;
  const [w, h] = [Math.round(width / step), Math.round(height / step)];
  const image = new ImageData(w, h);
  const at = (x, y) => Math.min(height - 1, (y * step) | 0) * width + Math.min(width - 1, (x * step) | 0);
  const on = (x, y) => {
    const p = at(x, y);
    return mask[p] && !hand?.[p];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = at(x, y);
      const o = (y * w + x) * 4;
      const inside = on(x, y);
      const edge = inside && x && y && x < w - 1 && y < h - 1 && !(on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1));
      for (let k = 0; k < 3; k++) image.data[o + k] = edge ? [255, 209, 102][k] : inside ? rgba[p * 4 + k] : rgba[p * 4 + k] * 0.18 + [9, 17, 51][k];
      image.data[o + 3] = 255;
    }
  }
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  canvas.getContext('2d').putImageData(image, 0, 0);
  canvas.dataset.scale = w / width;
  return canvas;
}

export function createShow(canvas, caption) {
  const context = canvas.getContext('2d');
  let photos = new Map(); // number: small cut-out
  let scenes = null; // () => draws one picture, a list shown in turn
  let turn = 0;
  let timer = 0;

  function clear() {
    context.clearRect(0, 0, canvas.width, canvas.height);
  }
  // Draws a picture as large as fits into the box, and returns where it came to lie.
  function fit(picture, x, y, w, h) {
    const s = Math.min(w / picture.width, h / picture.height);
    const [left, top] = [x + (w - picture.width * s) / 2, y + (h - picture.height * s) / 2];
    context.drawImage(picture, left, top, picture.width * s, picture.height * s);
    const scale = s * Number(picture.dataset.scale);
    return (px, py) => [left + px * scale, top + py * scale];
  }
  function say(text) {
    canvas.hidden = false;
    caption.textContent = text;
    canvas.setAttribute('aria-label', text);
  }
  function play(text, list) {
    if (!list.length) return;
    say(text);
    scenes = list;
    turn = 0;
    step();
    clearInterval(timer);
    timer = setInterval(step, EVERY);
  }
  function step() {
    clear();
    scenes[turn++ % scenes.length]();
  }
  function stop() {
    clearInterval(timer);
    timer = 0;
  }

  const spots = (list) => () => {
    const { number, x, y } = list;
    const to = fit(photos.get(number), 0, 0, canvas.width, canvas.height);
    context.fillStyle = '#ffd166';
    for (let i = 0; i < x.length; i++) context.fillRect(...to(x[i], y[i]).map((v) => v - 1.5), 3, 3);
  };
  const pair = ({ a, b, lines }) => () => {
    const half = canvas.width / 2;
    const left = fit(photos.get(a), 0, 0, half - 4, canvas.height);
    const right = fit(photos.get(b), half + 4, 0, half - 4, canvas.height);
    context.lineWidth = 1;
    lines.forEach(([x1, y1, x2, y2], k) => {
      context.strokeStyle = `hsl(${(k * 47) % 360} 90% 65%)`;
      context.beginPath();
      context.moveTo(...left(x1, y1));
      context.lineTo(...right(x2, y2));
      context.stroke();
    });
  };
  const cameras = (places) => {
    // Seen from above, the object in the middle; in order of going around it.
    const far = Math.max(1e-9, ...places.map(([x, , z]) => Math.hypot(x, z)));
    const flat = places.map(([x, , z]) => [x / far, z / far]).sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
    const [cx, cy, r] = [canvas.width / 2, canvas.height / 2, canvas.height * 0.42];
    // One picture after the other lights up.
    return flat.map((_, now) => () => {
      context.fillStyle = '#8899bb';
      context.beginPath();
      context.arc(cx, cy, r * 0.16, 0, 7);
      context.fill();
      flat.forEach(([x, y], k) => {
        context.fillStyle = k === now ? '#ffd166' : '#2563eb';
        context.strokeStyle = context.fillStyle;
        const [px, py] = [cx + x * r, cy + y * r];
        if (k === now) {
          context.beginPath();
          context.moveTo(px, py);
          context.lineTo(cx, cy);
          context.stroke();
        }
        context.beginPath();
        context.arc(px, py, k === now ? 7 : 4, 0, 7);
        context.fill();
      });
    });
  };

  return {
    // The thing was just found on photo `number`.
    found(number, photo, mask) {
      stop();
      const small = cutout(photo, mask);
      photos.set(number, small);
      say('Das habe ich als Gegenstand erkannt.');
      clear();
      fit(small, 0, 0, canvas.width, canvas.height);
      // Nothing new for a while: show them all again, one after the other.
      scenes = [...photos.values()].map((picture) => () => fit(picture, 0, 0, canvas.width, canvas.height));
      turn = 0;
      timer = setInterval(step, EVERY);
    },
    // News from the calculation: { spots: [{ number, x, y }] } | { pairs: [{ a, b, lines }] }
    // | { cameras: [[x, y, z]] }
    look(news) {
      if (news.spots) play('Markante Stellen, an denen ich ein Foto wiedererkenne.', news.spots.filter((s) => photos.has(s.number)).map(spots));
      if (news.pairs) play('Die Linien verbinden gleiche Stellen auf zwei Fotos.', news.pairs.filter((p) => photos.has(p.a) && photos.has(p.b)).map(pair));
      if (news.cameras?.length > 3) play('Von hier wurden die Fotos aufgenommen (von oben gesehen).', cameras(news.cameras));
    },
    // Over: the copies are let go.
    end() {
      stop();
      scenes = null;
      photos = new Map();
      canvas.hidden = true;
      caption.textContent = '';
    },
  };
}
