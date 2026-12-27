// The compass over the camera picture: rings of pictures around the object, seen from
// above, with the person always at the bottom. See view() in director.js.
const RAD = Math.PI / 180;
const COLOURS = { open: '#ffffff70', taken: '#ffd166', placed: '#4ade80', given: '#ffffff20' };
const GO = '#ffd166';
const FREE = '#4ade80';
const RADIUS = { ring: 0.36, under: 0.36, low: 0.43, high: 0.28, inside: 0.2, top: 0.12, underTop: 0.12 };

// Seen from the outside: an arrow from [x, y] to [u, v].
function arrow(c, x, y, u, v, wide) {
  const l = Math.hypot(u - x, v - y);
  if (l < 1) return;
  const [a, b] = [(u - x) / l, (v - y) / l];
  const head = Math.min(l, wide * 2.4);
  c.lineWidth = wide;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(u - a * head * 0.8, v - b * head * 0.8);
  c.stroke();
  c.beginPath();
  c.moveTo(u, v);
  c.lineTo(u - a * head - b * head * 0.7, v - b * head + a * head * 0.7);
  c.lineTo(u - a * head + b * head * 0.7, v - b * head - a * head * 0.7);
  c.fill();
}

function lock(c, s) {
  c.lineWidth = s * 0.22;
  c.beginPath();
  c.arc(0, -s * 0.2, s * 0.38, Math.PI, 0);
  c.lineTo(s * 0.38, s * 0.1);
  c.moveTo(-s * 0.38, -s * 0.2);
  c.lineTo(-s * 0.38, s * 0.1);
  c.stroke();
  c.fillRect(-s * 0.6, 0, s * 1.2, s * 0.85);
}

// How the thing may be moved, as arrows.
function sign(c, move, s) {
  const bow = (from, to) => {
    c.lineWidth = s * 0.2;
    c.beginPath();
    c.arc(0, 0, s * 0.8, from, to - 0.35);
    c.stroke();
    const [x, y] = [Math.cos(to) * s * 0.8, Math.sin(to) * s * 0.8];
    c.beginPath();
    c.moveTo(x - Math.sin(to) * s * 0.12, y + Math.cos(to) * s * 0.12);
    for (const r of [0.45, 1.15]) c.lineTo(Math.cos(to - 0.55) * s * r, Math.sin(to - 0.55) * s * r);
    c.fill();
  };
  if (move === 'over') {
    // Half around, over the top; the thing itself below.
    bow(Math.PI, 2 * Math.PI);
    c.strokeRect(-s * 0.3, 0, s * 0.6, s * 0.7);
  } else if (move === 'round' || move === 'turn') {
    bow(-1.4, 1.5);
    bow(1.75, 4.65);
  } else {
    const down = move === 'out' ? -1 : 1;
    arrow(c, 0, -s * 0.9 * down, 0, s * 0.45 * down, s * 0.24);
    c.fillRect(-s * 0.9, s * 0.8, s * 1.8, s * 0.2);
  }
}

function label(c, text, y, size, colour) {
  c.font = `700 ${size}px system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const wide = c.measureText(text).width + size * 1.2;
  c.fillStyle = '#0b1020d8';
  c.beginPath();
  c.roundRect(-wide / 2, y - size * 0.85, wide, size * 1.7, size * 0.85);
  c.fill();
  c.fillStyle = colour;
  c.fillText(text, 0, y + size * 0.05);
}

// What to do with the phone, most important first; '' if it is just right.
export function cue({ to, reach, mode }) {
  if (reach) return reach > 0 ? 'Weiter weg' : 'Näher ran';
  if (mode !== 'walk' || !to) return '';
  if (to.tilt) return to.tilt > 0 ? 'Handy höher' : 'Handy tiefer';
  if (Math.abs(to.by) < 8) return '';
  return to.by < 0 ? 'Nach rechts →' : '← Nach links';
}

export function drawRose(canvas, view) {
  const { rings, here, to, share, mode, move, way, reach } = view;
  const side = canvas.width;
  const c = canvas.getContext('2d');
  c.clearRect(0, 0, side, side);
  c.save();
  c.translate(side / 2, side / 2);
  c.lineCap = 'butt';
  const plain = !rings.length || here === null;
  const band = side * 0.055;
  if (plain) {
    if (share || mode === 'turn') {
      for (const [colour, wide, part] of [['#0b102080', 1.4, 1], [COLOURS.open, 1, 1], [COLOURS.taken, 1, share]]) {
        c.lineWidth = band * wide;
        c.strokeStyle = colour;
        c.beginPath();
        c.arc(0, 0, side * RADIUS.ring, -Math.PI / 2, -Math.PI / 2 + part * 2 * Math.PI);
        c.stroke();
      }
    }
  } else {
    for (const { name, cells, now } of rings) {
      const r = RADIUS[name] * side;
      // Dark below, so that it shows on whatever the camera sees.
      c.strokeStyle = now ? '#0b102080' : '#0b102048';
      c.lineWidth = band * 1.35;
      c.beginPath();
      c.arc(0, 0, r, 0, 7);
      c.stroke();
      c.globalAlpha = now || mode !== 'walk' ? 0.95 : 0.5;
      cells.forEach(({ angle, state }, k) => {
        // The heading grows when walking to the left; on the map that is clockwise.
        const a = Math.PI / 2 + (cells.length === 1 ? 0 : (angle - here) * RAD);
        const half = cells.length === 1 ? Math.PI : (Math.PI / cells.length) * 0.84;
        c.strokeStyle = COLOURS[state];
        c.lineWidth = band;
        c.beginPath();
        c.arc(0, 0, r, a - half, a + half);
        c.stroke();
        if (!now || mode !== 'walk' || to?.cell !== k) return;
        // The one to go to.
        c.strokeStyle = 'white';
        c.lineWidth = band * 0.3;
        for (const d of [-0.62, 0.62]) {
          c.beginPath();
          c.arc(0, 0, r + d * band, a - half, a + half);
          c.stroke();
        }
      });
      c.globalAlpha = 1;
    }
  }

  // The person, nearer or further away than they should be.
  if (!plain || reach) {
    const y = side * (0.445 + (reach > 0 ? -0.02 : reach < 0 ? 0.02 : 0));
    const s = side * 0.035;
    c.fillStyle = reach ? '#ff8a5c' : '#7aa5ff';
    c.strokeStyle = 'white';
    c.lineWidth = side * 0.006;
    c.beginPath();
    c.moveTo(0, y - s);
    c.lineTo(-s, y + s);
    c.lineTo(s, y + s);
    c.closePath();
    c.fill();
    c.stroke();
    if (reach) {
      c.fillStyle = c.strokeStyle = '#ff8a5c';
      for (const x of [-0.11, 0.11]) arrow(c, x * side, (reach > 0 ? 0.4 : 0.49) * side, x * side, (reach > 0 ? 0.49 : 0.4) * side, side * 0.022);
    }
  }
  if (mode === 'walk' && !reach && to && !to.tilt && Math.abs(to.by) > 8) {
    // Along the edge, to where the next picture is taken.
    const a = to.by * RAD;
    const r = side * 0.455;
    const start = Math.sign(a) * 0.12;
    const at = (t) => [Math.cos(Math.PI / 2 + t) * r, Math.sin(Math.PI / 2 + t) * r];
    const end = Math.sign(a) * Math.max(0.3, Math.abs(a));
    c.strokeStyle = c.fillStyle = GO;
    c.lineWidth = side * 0.018;
    c.beginPath();
    c.arc(0, 0, r, Math.PI / 2 + Math.min(start, end * 0.8), Math.PI / 2 + Math.max(start, end * 0.8));
    c.stroke();
    arrow(c, ...at(end - Math.sign(a) * 0.1), ...at(end), side * 0.022);
  } else if (mode === 'walk' && !reach && to?.tilt) {
    c.strokeStyle = c.fillStyle = GO;
    for (const x of [-0.13, 0.13]) arrow(c, x * side, side * (0.44 + 0.045 * to.tilt), x * side, side * (0.44 - 0.045 * to.tilt), side * 0.022);
  }

  // The thing in the middle: may it be moved?
  if (move === 'back' && way) {
    const l = Math.hypot(...way);
    const k = (side * Math.min(0.21, Math.max(0.17, 0.16 * l))) / (l || 1);
    const [x, y] = [way[0] * k, -way[1] * k];
    c.fillStyle = '#0b1020a0';
    c.beginPath();
    c.arc(0, 0, side * 0.3, 0, 7);
    c.fill();
    c.setLineDash([side * 0.02, side * 0.015]);
    c.strokeStyle = 'white';
    c.lineWidth = side * 0.012;
    c.beginPath();
    c.arc(x, y, side * 0.07, 0, 7);
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = '#ff6b6b';
    c.beginPath();
    c.arc(0, 0, side * 0.05, 0, 7);
    c.fill();
    c.strokeStyle = c.fillStyle = FREE;
    arrow(c, x * 0.33, y * 0.33, x, y, side * 0.028);
  } else if (move) {
    if (move !== 'turn') {
      c.fillStyle = '#0b1020a0';
      c.beginPath();
      c.arc(0, 0, side * 0.15, 0, 7);
      c.fill();
    }
    c.strokeStyle = c.fillStyle = FREE;
    sign(c, move, side * 0.09);
  } else if (mode === 'walk') {
    c.strokeStyle = c.fillStyle = '#ff6b6b';
    lock(c, side * 0.035);
  }
  const text = view.away ? 'Gegenstand nicht im Bild' : cue(view);
  // Above, where it hides nothing of the thing.
  if (text) label(c, text, side * -0.45, side * 0.055, reach || view.away ? '#ffb39a' : GO);
  c.restore();
}
