// What lies over the camera picture: a half globe over the object, one patch for every
// picture wanted. It turns and tips as the phone goes around, so that what faces the
// person is the side the camera looks at now. See view() in director.js.
const RAD = Math.PI / 180;
const COLOURS = { open: '#ffffff', taken: '#ffd166', placed: '#4ade80', given: '#ffffff' };
const FILL = { open: 0.1, taken: 0.5, placed: 0.5, given: 0.03 };
const GO = '#ffd166';
const FREE = '#4ade80';
const BAND = 8; // degrees a patch reaches up and down
const TOP = 74; // from here up it is one round cap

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

// Where on the screen a spot of the globe shows. az: degrees to the right of where the
// camera is, up: degrees above the table; tilt: how steeply the camera looks down.
// Returns [x, y, towards the camera].
export function onGlobe(az, up, tilt, radius) {
  const [a, e, t] = [az * RAD, up * RAD, tilt * RAD];
  const [x, y, z] = [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
  return [x * radius, (z * Math.sin(t) - y * Math.cos(t)) * radius, y * Math.sin(t) + z * Math.cos(t)];
}

// place: { x, y, radius } of the globe in the canvas, from the middle.
function globe(c, { rings, here, to, mode, tilt }, side, place) {
  const look = Math.max(0, Math.min(90, tilt ?? 30));
  const at = (az, up) => onGlobe(az, up, look, place.radius);
  const line = (points, colour, wide) => {
    // What is on the far side only shimmers through.
    for (const front of [false, true]) {
      c.beginPath();
      let drawn = false;
      for (let k = 1; k < points.length; k++) {
        const [p, o] = [points[k - 1], points[k]];
        if ((p[2] + o[2] >= 0) !== front) continue;
        c.moveTo(p[0], p[1]);
        c.lineTo(o[0], o[1]);
        drawn = true;
      }
      if (!drawn) continue;
      c.globalAlpha = front ? 1 : 0.3;
      c.strokeStyle = colour;
      c.lineWidth = wide;
      c.stroke();
    }
    c.globalAlpha = 1;
  };
  const span = (from, till, up, n = 12) => Array.from({ length: n + 1 }, (_, k) => at(from + ((till - from) * k) / n, up));
  const rise = (az) => Array.from({ length: 13 }, (_, k) => at(az, (90 * k) / 12));

  c.save();
  c.translate(place.x, place.y);
  // The globe itself, turning with the walk.
  for (const up of [0, 30, 60]) line(span(-180, 180, up, 72), up ? '#ffffff40' : '#ffffff90', side * (up ? 0.003 : 0.005));
  for (let k = 0; k < 8; k++) line(rise(here + k * 45), '#ffffff40', side * 0.003);

  const patches = rings.flatMap(({ up, cells, now }) => cells.map(({ angle, state }, k) => {
    // The heading grows when walking to the left.
    const az = cells.length === 1 ? 0 : here - angle;
    const cap = up >= TOP;
    const half = cells.length === 1 ? 180 : (180 / cells.length) * 0.82;
    const edge = cap ? span(-180, 180, TOP, 36) : [
      ...span(az - half, az + half, up - BAND),
      ...span(az + half, az - half, up + BAND),
    ];
    if (!cap) edge.push(edge[0]);
    const depth = at(az, cap ? 90 : up)[2];
    return { edge, depth, state, now, wanted: now && mode === 'walk' && to?.cell === k };
  }));
  for (const { edge, depth, state, now, wanted } of patches.sort((a, b) => a.depth - b.depth)) {
    const seen = (depth < 0 ? 0.3 : 1) * (now || mode !== 'walk' ? 1 : 0.55);
    c.beginPath();
    edge.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.globalAlpha = FILL[state] * seen;
    c.fillStyle = COLOURS[state];
    c.fill();
    c.globalAlpha = (state === 'given' ? 0.2 : 0.85) * seen;
    // Dark below, so that it shows on whatever the camera sees.
    c.strokeStyle = '#0b102090';
    c.lineWidth = side * 0.009;
    c.stroke();
    c.strokeStyle = COLOURS[state];
    c.lineWidth = side * 0.004;
    c.stroke();
    if (wanted) {
      // The one to go to.
      c.globalAlpha = depth < 0 ? 0.6 : 1;
      c.strokeStyle = GO;
      c.lineWidth = side * 0.014;
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  // Where the camera looks now: the middle of the side facing it.
  const s = side * 0.028;
  for (const [colour, wide] of [['#0b1020b0', side * 0.012], ['white', side * 0.005]]) {
    c.strokeStyle = colour;
    c.lineWidth = wide;
    c.beginPath();
    c.arc(0, 0, s, 0, 7);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      c.moveTo(x * s, y * s);
      c.lineTo(x * s * 1.7, y * s * 1.7);
    }
    c.stroke();
  }

  // Around the foot of the globe, to where the next picture is taken.
  if (mode === 'walk' && to && !to.tilt && Math.abs(to.by) > 8) {
    const end = -Math.sign(to.by) * Math.min(150, Math.max(30, Math.abs(to.by)));
    const path = span(end * 0.15, end, 0, 24);
    c.strokeStyle = c.fillStyle = GO;
    c.lineWidth = side * 0.018;
    c.beginPath();
    path.slice(0, -1).forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
    const [p, o] = [path.at(-4), path.at(-1)];
    arrow(c, p[0], p[1], o[0], o[1], side * 0.022);
  }
  c.restore();
}

export function drawRose(canvas, view, place) {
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
      for (const [colour, wide, part] of [['#0b102080', 1.4, 1], ['#ffffff70', 1, 1], [COLOURS.taken, 1, share]]) {
        c.lineWidth = band * wide;
        c.strokeStyle = colour;
        c.beginPath();
        c.arc(0, 0, side * 0.36, -Math.PI / 2, -Math.PI / 2 + part * 2 * Math.PI);
        c.stroke();
      }
    }
    // While something is to be moved, the sign for that has the middle to itself.
  } else if (!move && !view.away) globe(c, view, side, place ?? { x: 0, y: side * 0.08, radius: side * 0.34 });

  // The person, nearer or further away than they should be.
  if (reach) {
    const y = side * (0.445 + (reach > 0 ? -0.02 : reach < 0 ? 0.02 : 0));
    const s = side * 0.035;
    c.fillStyle = '#ff8a5c';
    c.strokeStyle = 'white';
    c.lineWidth = side * 0.006;
    c.beginPath();
    c.moveTo(0, y - s);
    c.lineTo(-s, y + s);
    c.lineTo(s, y + s);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = c.strokeStyle = '#ff8a5c';
    for (const x of [-0.11, 0.11]) arrow(c, x * side, (reach > 0 ? 0.4 : 0.49) * side, x * side, (reach > 0 ? 0.49 : 0.4) * side, side * 0.022);
  }
  if (mode === 'walk' && !reach && to?.tilt) {
    c.strokeStyle = c.fillStyle = GO;
    for (const x of [-0.4, 0.4]) arrow(c, x * side, side * 0.06 * to.tilt, x * side, side * -0.06 * to.tilt, side * 0.022);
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
  }
  const text = view.away ? 'Gegenstand nicht im Bild' : cue(view);
  // Above, where it hides nothing of the thing.
  if (text) label(c, text, side * -0.45, side * 0.055, reach || view.away ? '#ffb39a' : GO);
  c.restore();
}
