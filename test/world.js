// A thing on a newspaper on a table, looked at by a phone that is carried around it
// (runs in the browser).
import * as THREE from 'three';
import { mug, pattern } from '../js/demo.js';

const RAD = Math.PI / 180;

// A page of a newspaper.
function newsprint() {
  let seed = 7;
  const dice = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const canvas = Object.assign(document.createElement('canvas'), { width: 1500, height: 1200 });
  const c = canvas.getContext('2d');
  c.fillStyle = '#dedad0';
  c.fillRect(0, 0, 1500, 1200);
  const word = () => Array.from({ length: 3 + dice() * 8 }, () => 'enisratdhulcgmobwfkzvpEKSTAR'[(dice() * 28) | 0]).join('');
  for (let column = 0; column < 5; column++) {
    const x = 20 + column * 296;
    for (let y = 20; y < 1180; ) {
      const kind = dice();
      if (kind < 0.25) {
        // A photo.
        const h = 90 + dice() * 130;
        c.fillStyle = `hsl(${dice() * 360} ${dice() * 60}% ${30 + dice() * 30}%)`;
        c.fillRect(x, y, 276, h);
        for (let k = 0; k < 9; k++) {
          c.fillStyle = `hsl(${dice() * 360} ${dice() * 50}% ${15 + dice() * 70}%)`;
          c.fillRect(x + dice() * 220, y + dice() * h * 0.7, 10 + dice() * 46, 10 + dice() * h * 0.28);
        }
        y += h + 14;
      } else {
        const size = kind < 0.45 ? 34 + dice() * 26 : 15;
        c.fillStyle = '#1c1b1a';
        c.font = `${size > 20 ? 'bold ' : ''}${size}px serif`;
        for (let lines = size > 20 ? 2 : 5 + dice() * 9; lines > 0; lines--, y += size * 1.15) c.fillText(`${word()} ${word()} ${word()} ${word()} ${word()}`, x, y + size, 276);
        y += 14;
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

// A towel with bright flowers.
function cloth() {
  let seed = 11;
  const dice = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const canvas = Object.assign(document.createElement('canvas'), { width: 1500, height: 1200 });
  const c = canvas.getContext('2d');
  c.fillStyle = '#1f6f8b';
  c.fillRect(0, 0, 1500, 1200);
  for (let k = 0; k < 260; k++) {
    const [x, y, r, hue] = [dice() * 1500, dice() * 1200, 14 + dice() * 38, dice() * 360];
    for (let l = 0; l < 6; l++) {
      c.fillStyle = `hsl(${hue + dice() * 25} 80% ${45 + dice() * 25}%)`;
      c.beginPath();
      c.ellipse(x + r * Math.cos(l * 1.05), y + r * Math.sin(l * 1.05), r * 0.6, r * 0.35, l * 1.05, 0, 7);
      c.fill();
    }
    c.fillStyle = '#ffe066';
    c.beginPath();
    c.arc(x, y, r * 0.4, 0, 7);
    c.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

// A towel folded several times: blue dots in rows, all much alike, on white; soft and a
// little uneven, on a dark floor.
function folded() {
  let seed = 23;
  const dice = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const canvas = Object.assign(document.createElement('canvas'), { width: 1200, height: 1000 });
  const c = canvas.getContext('2d');
  c.fillStyle = '#d9d8d2';
  c.fillRect(0, 0, 1200, 1000);
  for (let k = 0; k < 60000; k++) {
    c.fillStyle = `rgb(${[0, 0, 0].map(() => 195 + ((dice() * 45) | 0)).join()})`;
    c.fillRect(dice() * 1200, dice() * 1000, 4, 4);
  }
  c.fillStyle = '#33476e';
  for (let j = 0; j < 12; j++) {
    for (let i = 0; i < 14; i++) {
      const [x, y] = [(i + 0.5 + (j % 2) / 2) * 86 + 10 * (dice() - 0.5), (j + 0.5) * 84 + 10 * (dice() - 0.5)];
      c.beginPath();
      for (let k = 0; k < 9; k++) c.lineTo(x + (15 + 6 * dice()) * Math.cos(k * 0.7), y + (13 + 6 * dice()) * Math.sin(k * 0.7));
      c.fill();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const shape = new THREE.BoxGeometry(0.5, 0.42, 0.05, 40, 34, 4);
  const at = shape.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const edge = Math.max(0, Math.abs(x) / 0.25 - 0.8, Math.abs(y) / 0.21 - 0.8) * 5; // rounded
    const wave = 0.004 * Math.sin(x * 31 + 1) * Math.sin(y * 27) - 0.012 * edge ** 2;
    const middle = Math.min(1, Math.hypot(x, y) / 0.13); // pressed flat under the thing
    at.setZ(i, z - 0.025 + (z > 0 ? wave * middle : 0));
  }
  shape.computeVertexNormals();
  return new THREE.Mesh(shape, new THREE.MeshLambertMaterial({ map }));
}

// towel: it stands on a colourful towel instead of a newspaper; 'folded': on a folded one. plain: a mug without any pattern. Returns { canvas, thing, look({ around, height,
// far, off, away }), only(take), lining(on), light(share), flip(on) }; degrees.
export function world({ plain = false, towel = false, width = 960, height: tall = 1280 } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, tall, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(towel === 'folded' ? 0x24221f : 0x9a948a);
  const soft = new THREE.AmbientLight(0xffffff, 2);
  const lamp = new THREE.DirectionalLight(0xffffff, 1.4);
  lamp.position.set(0.5, 1, 1);
  scene.add(soft, lamp);
  const thing = mug(260, { plain, bands: !plain });
  thing.position.y = 0.111;
  scene.add(thing);
  const thick = towel === 'folded';
  const paper = thick ? folded() : new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.6), new THREE.MeshLambertMaterial({ map: towel ? cloth() : newsprint() }));
  paper.rotation.x = -Math.PI / 2;
  scene.add(paper);
  const table = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshLambertMaterial({ color: thick ? 0x17181c : 0x8a6f52 }));
  table.rotation.x = -Math.PI / 2;
  table.position.y = thick ? -0.05 : -0.002;
  scene.add(table);
  // Newspaper that nestles against the inner wall and the floor.
  const print = pattern(300);
  const sheet = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.LatheGeometry([[0.0905, 0.1], [0.0775, -0.0935]].map(([r, y]) => new THREE.Vector2(r, y)), 96), new THREE.MeshLambertMaterial({ map: print, side: THREE.DoubleSide }));
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.0775, 64), new THREE.MeshLambertMaterial({ map: pattern(60) }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.0935;
  sheet.add(wall, floor);
  sheet.visible = false;
  thing.add(sheet);
  const camera = new THREE.PerspectiveCamera(65, width / tall, 0.02, 10);
  return {
    canvas: renderer.domElement,
    thing,
    look({ around, height, far = 0.55, off = 0, away = false }) {
      const [a, h] = [around * RAD, height * RAD];
      camera.position.set(far * Math.cos(h) * Math.sin(a), 0.1 + far * Math.sin(h), far * Math.cos(h) * Math.cos(a));
      camera.up.set(0, 1, 0);
      camera.lookAt(0, 0.1 + off, 0);
      // Beside it, on the bare table, held just as before.
      if (away) camera.position.x += 1.2;
      renderer.render(scene, camera);
      return camera.position.toArray();
    },
    // Its true outline: take() returns a small picture's colours, here of the thing alone.
    only(take) {
      const [before, others] = [scene.background, [paper, table].map((o) => [o, o.visible])];
      const colour = [];
      thing.traverse((o) => o.material && colour.push([o, o.material]));
      scene.background = new THREE.Color(0);
      for (const [o] of others) o.visible = false;
      for (const [o] of colour) o.material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
      renderer.render(scene, camera);
      const rgba = take();
      scene.background = before;
      for (const [o, on] of others) o.visible = on;
      for (const [o, m] of colour) o.material = m;
      renderer.render(scene, camera);
      return Uint8Array.from({ length: rgba.length / 4 }, (_, i) => (rgba[i * 4] > 128 ? 1 : 0));
    },
    lining: (on) => (sheet.visible = on),
    light: (share) => ((soft.intensity = 2 * share), (lamp.intensity = 1.4 * share)),
    // Upside down; the pattern under it stays.
    flip(on) {
      thing.rotation.set(on ? Math.PI : 0, on ? 0.7 : 0, 0);
    },
  };
}
