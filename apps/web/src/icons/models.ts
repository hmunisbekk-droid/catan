// 3D models for the game's icons. They are rendered once to small images by
// `npm run icons` (see scripts/render-icons.mjs), so the game itself only loads the
// pictures, not this code.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const ICON_NAMES = [
  'brick', 'lumber', 'wool', 'grain', 'ore',
  'road', 'settlement', 'city', 'ship', 'pirate', 'robber',
  'dice', 'cards', 'dev', 'knight', 'trophy', 'medal', 'coins',
  'hourglass', 'cloth', 'star', 'anchor', 'compass', 'column',
] as const;
export type IconName = (typeof ICON_NAMES)[number];

/** Where the camera looks from, per icon (default: three-quarter view from above). */
export const VIEW: Partial<Record<IconName, [number, number, number]>> = {
  cards: [0.15, 0.35, 1],
  dev: [0.2, 0.55, 1],
  knight: [0.15, 0.25, 1],
  medal: [0.1, 0.2, 1],
  star: [0.1, 0.3, 1],
  anchor: [0.15, 0.2, 1],
  compass: [0.15, 1.3, 1],
  trophy: [0.4, 0.45, 1],
  hourglass: [0.4, 0.4, 1],
  column: [0.4, 0.4, 1],
  robber: [0.4, 0.45, 1],
};

// ---------------------------------------------------------------------------------------
// Helpers

function rnd(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, seed = 7) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, rnd(seed));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Speckle a texture with light and dark spots, for a worn, natural surface. */
function speckle(g: CanvasRenderingContext2D, r: () => number, w: number, h: number, n: number, light = 0.12, dark = 0.14, size = 3) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() > 0.5 ? `rgba(255,250,235,${light * r()})` : `rgba(20,10,0,${dark * r()})`;
    const s = 0.5 + r() * size;
    g.beginPath();
    g.ellipse(r() * w, r() * h, s, s * (0.5 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
}

const std = (color: THREE.ColorRepresentation, roughness = 0.7, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], scale: number | [number, number, number] = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  if (typeof scale === 'number') m.scale.setScalar(scale);
  else m.scale.set(...scale);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Push each vertex in or out a little, the same amount wherever the same point repeats. */
function lumpy(geo: THREE.BufferGeometry, amount: number, seed: number) {
  const pos = geo.attributes.position;
  const cache = new Map<string, number>();
  const r = rnd(seed);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let f = cache.get(key);
    if (f === undefined) cache.set(key, (f = 1 + (r() - 0.5) * 2 * amount));
    v.multiplyScalar(f);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

const gold = () => std('#f2c14e', 0.22, 1);
const iron = () => std('#5d6168', 0.45, 0.9);
const darkWood = () => std('#5b3a1e', 0.7);

function woodTex(base: string, seed: number) {
  return canvasTex(256, 256, (g, r) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = r() > 0.5 ? 'rgba(60,30,10,0.25)' : 'rgba(255,230,190,0.12)';
      g.lineWidth = 0.5 + r() * 2.5;
      const y = r() * 256;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= 256; x += 32) g.lineTo(x, y + Math.sin(x / 40 + i) * 3 + (r() - 0.5) * 2);
      g.stroke();
    }
    speckle(g, r, 256, 256, 300, 0.06, 0.1, 2);
  }, seed);
}

// ---------------------------------------------------------------------------------------
// Resources

function brick() {
  const g = new THREE.Group();
  const tex = canvasTex(256, 128, (c, r) => {
    c.fillStyle = '#9c4126';
    c.fillRect(0, 0, 256, 128);
    speckle(c, r, 256, 128, 2200, 0.16, 0.3, 3);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = `rgba(60,20,8,${0.1 + r() * 0.15})`;
      c.fillRect(0, r() * 128, 256, 2 + r() * 4);
    }
    for (let i = 0; i < 40; i++) {
      c.fillStyle = 'rgba(40,15,5,0.35)';
      c.beginPath();
      c.arc(r() * 256, r() * 128, 0.8 + r() * 1.6, 0, Math.PI * 2);
      c.fill();
    }
  }, 11);
  const geo = new RoundedBoxGeometry(1, 0.42, 0.48, 3, 0.05);
  const tints = ['#ffffff', '#e8c8bb', '#f4dccf'];
  const place: [number, number, number, number][] = [
    [-0.52, 0.21, 0.0, 0.02],
    [0.52, 0.21, 0.02, -0.03],
    [0.0, 0.64, 0.0, 0.08],
  ];
  place.forEach(([x, y, z, ry], i) => g.add(mesh(geo, std(tints[i], 1, 0, { map: tex, bumpMap: tex, bumpScale: 4 }), [x, y, z], [0, ry, 0])));
  return g;
}

function lumber() {
  const g = new THREE.Group();
  const bark = canvasTex(256, 256, (c, r) => {
    c.fillStyle = '#5a3b22';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 160; i++) {
      c.strokeStyle = r() > 0.6 ? 'rgba(150,110,70,0.35)' : 'rgba(20,10,5,0.55)';
      c.lineWidth = 1 + r() * 3;
      const x = r() * 256;
      c.beginPath();
      c.moveTo(x, 0);
      c.bezierCurveTo(x + (r() - 0.5) * 20, 80, x + (r() - 0.5) * 20, 170, x + (r() - 0.5) * 10, 256);
      c.stroke();
    }
  }, 21);
  const ends = canvasTex(256, 256, (c, r) => {
    const grad = c.createRadialGradient(128, 128, 5, 128, 128, 128);
    grad.addColorStop(0, '#d9a868');
    grad.addColorStop(0.85, '#e8c48c');
    grad.addColorStop(0.92, '#7a4f2a');
    grad.addColorStop(1, '#4a2e18');
    c.fillStyle = grad;
    c.fillRect(0, 0, 256, 256);
    for (let i = 4; i < 110; i += 5 + r() * 5) {
      c.strokeStyle = `rgba(120,70,30,${0.25 + r() * 0.25})`;
      c.lineWidth = 1 + r() * 1.5;
      c.beginPath();
      c.ellipse(128 + (r() - 0.5) * 3, 128 + (r() - 0.5) * 3, i, i * (0.96 + r() * 0.04), 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.strokeStyle = 'rgba(60,30,10,0.5)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(128, 128);
    c.lineTo(128 + 70, 128 - 40);
    c.stroke();
  }, 22);
  const sideMat = std('#ffffff', 0.95, 0, { map: bark, bumpMap: bark, bumpScale: 3 });
  const endMat = std('#ffffff', 0.8, 0, { map: ends });
  const logs: [number, number, number, number][] = [
    [-0.31, 0.3, 0, 0.3],
    [0.31, 0.3, 0.05, 0.29],
    [0.0, 0.81, 0.03, 0.28],
  ];
  logs.forEach(([x, y, z, rad], i) => {
    const geo = new THREE.CylinderGeometry(rad, rad * 1.03, 1.5 - i * 0.08, 28, 1);
    g.add(mesh(geo, [sideMat, endMat, endMat], [x, y, z], [Math.PI / 2, 0, 0.04 * (i - 1)]));
  });
  return g;
}

function wool() {
  const g = new THREE.Group();
  const r = rnd(31);
  for (let i = 0; i < 150; i++) {
    const a = r() * Math.PI * 2, b = Math.acos(2 * r() - 1);
    const d = Math.cbrt(r());
    const x = Math.sin(b) * Math.cos(a) * 0.62 * d;
    const y = Math.cos(b) * 0.4 * d;
    const z = Math.sin(b) * Math.sin(a) * 0.48 * d;
    const s = 0.1 + r() * 0.09;
    const tone = 0.36 + r() * 0.2;
    const col = new THREE.Color(tone, tone * 0.96, tone * 0.86);
    const geo = lumpy(new THREE.IcosahedronGeometry(s, 2), 0.3, i + 5);
    g.add(mesh(geo, std(col, 1), [x, y + 0.45, z], [r() * 3, r() * 3, 0]));
  }
  const twine = std('#8a6a3e', 0.9);
  g.add(mesh(new THREE.TorusGeometry(0.47, 0.035, 8, 40), twine, [0.05, 0.45, 0], [0, Math.PI / 2, 0], [1, 0.95, 1.1]));
  return g;
}

function grain() {
  const g = new THREE.Group();
  const r = rnd(41);
  const stalk = std('#d9b04a', 0.75);
  const kernel = std('#e8bb4f', 0.55);
  const kernelGeo = new THREE.SphereGeometry(0.03, 8, 6);
  const awnMat = std('#f0d58a', 0.8);
  const tie = 0.42;
  for (let i = 0; i < 46; i++) {
    const a = r() * Math.PI * 2;
    const spreadB = 0.08 + r() * 0.2, spreadT = 0.15 + r() * 0.35;
    const bottom = new THREE.Vector3(Math.cos(a) * spreadB, 0, Math.sin(a) * spreadB);
    const mid = new THREE.Vector3(Math.cos(a) * 0.05, tie, Math.sin(a) * 0.05);
    const top = new THREE.Vector3(Math.cos(a) * spreadT, 1.15 + r() * 0.2, Math.sin(a) * spreadT);
    const curve = new THREE.CatmullRomCurve3([bottom, mid, top]);
    g.add(mesh(new THREE.TubeGeometry(curve, 10, 0.011, 4), stalk));
    // The ear: kernels in two rows up the tip, with whiskers.
    const tan = curve.getTangent(1);
    const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    for (let k = 0; k < 9; k++) {
      const p = top.clone().addScaledVector(tan, -0.2 + k * 0.03);
      for (const s of [-1, 1]) {
        const m = mesh(kernelGeo, kernel, [p.x + side.x * s * 0.022, p.y, p.z + side.z * s * 0.022], [0, 0, 0], [0.9, 1.5, 0.9]);
        m.lookAt(p.clone().add(tan));
        m.rotateX(Math.PI / 2);
        g.add(m);
        if (k % 2 === 0) {
          const awn = new THREE.CatmullRomCurve3([p.clone(), p.clone().addScaledVector(tan, 0.12).addScaledVector(side, s * 0.06)]);
          g.add(new THREE.Mesh(new THREE.TubeGeometry(awn, 2, 0.003, 3), awnMat));
        }
      }
    }
  }
  g.add(mesh(new THREE.TorusGeometry(0.075, 0.03, 8, 24), std('#8a5a2b', 0.9), [0, tie, 0], [Math.PI / 2, 0, 0]));
  return g;
}

function ore() {
  const g = new THREE.Group();
  const rock = std('#6b6e74', 0.85, 0.1, { flatShading: true });
  const rock2 = std('#55585e', 0.85, 0.1, { flatShading: true });
  const silver = std('#d8dee6', 0.25, 1, { flatShading: true });
  const crystal = std('#7fb0e0', 0.08, 0.2, { flatShading: true, transparent: true, opacity: 0.92 });
  const rocks: [number, number, number, number, THREE.Material][] = [
    [-0.28, 0.3, 0.05, 0.42, rock],
    [0.34, 0.24, -0.08, 0.34, rock2],
    [0.05, 0.2, 0.36, 0.26, rock],
  ];
  rocks.forEach(([x, y, z, s, m], i) => g.add(mesh(lumpy(new THREE.IcosahedronGeometry(s, 1), 0.22, 50 + i), m, [x, y, z], [i, i * 2, 0], [1, 0.8, 1])));
  const r = rnd(57);
  for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2;
    g.add(mesh(lumpy(new THREE.IcosahedronGeometry(0.06 + r() * 0.05, 0), 0.2, 60 + i), silver, [-0.28 + Math.cos(a) * 0.34, 0.35 + r() * 0.2, 0.05 + Math.sin(a) * 0.3]));
  }
  for (let i = 0; i < 3; i++) g.add(mesh(new THREE.OctahedronGeometry(0.09, 0), crystal, [0.3 + i * 0.07, 0.45 + i * 0.02, -0.05 + i * 0.05], [0.3 * i, 0.5, 0.2], [0.7, 1.6, 0.7]));
  return g;
}

// ---------------------------------------------------------------------------------------
// Pieces

function road() {
  const g = new THREE.Group();
  const wood = std('#ffffff', 0.85, 0, { map: woodTex('#9a6a3c', 71) });
  const beam = std('#ffffff', 0.85, 0, { map: woodTex('#6e4523', 72) });
  const r = rnd(73);
  for (let i = 0; i < 7; i++) {
    const plank = new RoundedBoxGeometry(0.2, 0.07, 0.75, 2, 0.02);
    g.add(mesh(plank, wood, [-0.75 + i * 0.25, 0.1 + r() * 0.015, (r() - 0.5) * 0.04], [0, (r() - 0.5) * 0.08, (r() - 0.5) * 0.04]));
  }
  for (const z of [-0.36, 0.36]) g.add(mesh(new RoundedBoxGeometry(1.85, 0.1, 0.09, 2, 0.03), beam, [0, 0.05, z]));
  for (let i = 0; i < 10; i++) g.add(mesh(new THREE.SphereGeometry(0.008, 6, 4), iron(), [-0.75 + (i >> 1) * 0.37, 0.14, i % 2 ? 0.28 : -0.28]));
  return g;
}

function plasterTex(seed: number) {
  return canvasTex(256, 256, (c, r) => {
    c.fillStyle = '#efe3c8';
    c.fillRect(0, 0, 256, 256);
    speckle(c, r, 256, 256, 900, 0.1, 0.08, 4);
  }, seed);
}
function tileTex(seed: number, base = '#b8452c') {
  return canvasTex(256, 256, (c, r) => {
    c.fillStyle = base;
    c.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 21) {
      c.fillStyle = 'rgba(60,15,5,0.45)';
      c.fillRect(0, y, 256, 3);
      for (let x = (y / 21) % 2 ? 0 : 12; x < 256; x += 24) {
        c.fillStyle = `rgba(${r() > 0.5 ? '255,200,170' : '70,20,10'},${0.12 * r()})`;
        c.fillRect(x, y + 3, 22, 18);
        c.fillStyle = 'rgba(60,15,5,0.35)';
        c.fillRect(x, y, 2, 21);
      }
    }
  }, seed);
}
function stoneTex(seed: number) {
  return canvasTex(256, 256, (c, r) => {
    c.fillStyle = '#b9b2a3';
    c.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 28) {
      for (let x = (y / 28) % 2 ? -20 : 0; x < 256; x += 44 + r() * 10) {
        const t = 160 + r() * 50;
        c.fillStyle = `rgb(${t},${t - 6},${t - 18})`;
        c.fillRect(x + 2, y + 2, 40, 24);
      }
    }
    speckle(c, r, 256, 256, 800, 0.08, 0.12, 2);
  }, seed);
}

/** A gabled roof: a triangular prism. */
function roofGeo(w: number, d: number, h: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(0, h);
  s.lineTo(w / 2, 0);
  s.lineTo(-w / 2, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.03, bevelSegments: 1 });
  geo.translate(0, 0, -d / 2);
  return geo;
}

function house(w: number, h: number, d: number, seed: number) {
  const g = new THREE.Group();
  const plaster = std('#ffffff', 0.95, 0, { map: plasterTex(seed) });
  const timber = std('#4a2c16', 0.8);
  const roofTex = tileTex(seed + 1);
  roofTex.wrapS = roofTex.wrapT = THREE.RepeatWrapping;
  const roof = std('#ffffff', 0.75, 0, { map: roofTex });
  g.add(mesh(new THREE.BoxGeometry(w, h, d), plaster, [0, h / 2, 0]));
  // Timber frame on the front and side.
  for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) g.add(mesh(new THREE.BoxGeometry(0.06, h, 0.02), timber, [x, h / 2, d / 2 + 0.005]));
  g.add(mesh(new THREE.BoxGeometry(w, 0.06, 0.02), timber, [0, h * 0.55, d / 2 + 0.005]));
  g.add(mesh(new THREE.BoxGeometry(0.02, 0.06, d), timber, [w / 2 + 0.005, h * 0.55, 0]));
  // Door and windows.
  g.add(mesh(new RoundedBoxGeometry(w * 0.22, h * 0.45, 0.04, 2, 0.01), std('#5b3418', 0.7), [0, h * 0.22, d / 2 + 0.01]));
  for (const x of [-w * 0.3, w * 0.3]) {
    g.add(mesh(new THREE.BoxGeometry(w * 0.16, w * 0.16, 0.03), std('#2a3540', 0.2, 0.3), [x, h * 0.75, d / 2 + 0.01]));
    g.add(mesh(new THREE.BoxGeometry(w * 0.2, 0.025, 0.04), timber, [x, h * 0.75 - w * 0.09, d / 2 + 0.015]));
  }
  g.add(mesh(new THREE.BoxGeometry(w * 0.16, w * 0.16, 0.03), std('#2a3540', 0.2, 0.3), [w / 2 + 0.01, h * 0.75, 0], [0, Math.PI / 2, 0]));
  const rg = roofGeo(w * 1.18, d * 1.12, h * 0.75);
  const rm = mesh(rg, roof, [0, h, 0]);
  g.add(rm);
  g.add(mesh(new THREE.BoxGeometry(0.12, 0.3, 0.12), std('#8f7f6a', 0.9, 0, { map: stoneTex(seed + 2) }), [w * 0.25, h + h * 0.55, -d * 0.15]));
  return g;
}

function settlement() {
  const g = house(0.9, 0.6, 0.7, 81);
  g.rotation.y = -0.35;
  const out = new THREE.Group();
  out.add(g);
  return out;
}

function city() {
  const g = new THREE.Group();
  const stone = std('#ffffff', 0.9, 0, { map: stoneTex(91) });
  const roofTex = tileTex(92, '#3b5f9a');
  const roof = std('#ffffff', 0.7, 0, { map: roofTex });
  // Wall with battlements.
  g.add(mesh(new THREE.BoxGeometry(1.3, 0.5, 0.55), stone, [0, 0.25, 0.1]));
  for (let i = 0; i < 7; i++) g.add(mesh(new THREE.BoxGeometry(0.11, 0.1, 0.58), stone, [-0.6 + i * 0.2, 0.55, 0.1]));
  g.add(mesh(new RoundedBoxGeometry(0.24, 0.32, 0.06, 2, 0.04), std('#4a2c16', 0.7), [0, 0.16, 0.38]));
  // Towers with pointed roofs.
  for (const [x, h, z] of [[-0.62, 1.0, 0.1], [0.62, 0.9, 0.1], [0.05, 1.35, -0.25]] as const) {
    g.add(mesh(new THREE.CylinderGeometry(0.2, 0.22, h, 20), stone, [x, h / 2, z]));
    g.add(mesh(new THREE.ConeGeometry(0.27, 0.42, 20), roof, [x, h + 0.21, z]));
    g.add(mesh(new THREE.BoxGeometry(0.06, 0.12, 0.02), std('#1f262e', 0.3), [x, h * 0.7, z + 0.205]));
  }
  // A banner on the keep.
  g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.35, 6), darkWood(), [0.05, 1.98, -0.25]));
  g.add(mesh(new THREE.BoxGeometry(0.22, 0.12, 0.01), std('#c23b2a', 0.6), [0.16, 2.08, -0.25]));
  g.rotation.y = -0.3;
  const out = new THREE.Group();
  out.add(g);
  return out;
}

function shipModel(dark: boolean) {
  const g = new THREE.Group();
  const hullTex = woodTex(dark ? '#2b2420' : '#7a4b24', dark ? 101 : 102);
  const hull = std('#ffffff', 0.75, 0, { map: hullTex });
  const s = new THREE.Shape();
  s.moveTo(-0.85, 0.32);
  s.quadraticCurveTo(-0.75, -0.05, -0.35, -0.1);
  s.lineTo(0.5, -0.1);
  s.quadraticCurveTo(0.85, 0.0, 1.0, 0.38);
  s.lineTo(0.75, 0.3);
  s.lineTo(-0.85, 0.32);
  const hg = new THREE.ExtrudeGeometry(s, { depth: 0.36, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3, curveSegments: 16 });
  hg.translate(0, 0, -0.18);
  g.add(mesh(hg, hull, [0, 0.12, 0]));
  g.add(mesh(new THREE.BoxGeometry(1.6, 0.03, 0.4), std(dark ? '#1c1a18' : '#b0814a', 0.8), [0.05, 0.43, 0]));
  const mast = darkWood();
  g.add(mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.35, 10), mast, [0.05, 1.05, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 8), mast, [0.05, 1.45, 0], [Math.PI / 2, 0, 0]));
  // Billowing sail: a bent plane.
  const sg = new THREE.PlaneGeometry(0.8, 0.75, 12, 12);
  const p = sg.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, 0.18 * Math.cos((x / 0.8) * Math.PI) * (0.6 + 0.4 * Math.cos((y / 0.75) * Math.PI)));
  }
  sg.computeVertexNormals();
  const sailTex = canvasTex(128, 128, (c, r) => {
    c.fillStyle = dark ? '#1d1d1f' : '#f1e6cc';
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(120,90,50,0.25)';
    for (let y = 0; y < 128; y += 16) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(128, y);
      c.stroke();
    }
    speckle(c, r, 128, 128, 200, 0.05, 0.08, 2);
    if (dark) {
      c.fillStyle = '#e8e4da';
      c.beginPath();
      c.arc(64, 56, 16, 0, Math.PI * 2);
      c.fill();
      c.fillRect(56, 66, 16, 12);
      c.fillStyle = '#1d1d1f';
      c.beginPath();
      c.arc(58, 56, 4, 0, Math.PI * 2);
      c.arc(70, 56, 4, 0, Math.PI * 2);
      c.fill();
    }
  }, 103);
  const sail = std('#ffffff', 0.9, 0, { map: sailTex, side: THREE.DoubleSide });
  const sm = mesh(sg, sail, [0.12, 1.05, 0], [0, Math.PI / 2 - 0.85, 0]);
  g.add(sm);
  g.add(mesh(new THREE.BoxGeometry(0.22, 0.12, 0.01), std(dark ? '#111' : '#c23b2a', 0.6), [0.16, 1.78, 0]));
  g.rotation.y = 0.2;
  const out = new THREE.Group();
  out.add(g);
  return out;
}

function robber() {
  const g = new THREE.Group();
  const pts = [
    [0, 0], [0.34, 0], [0.36, 0.05], [0.3, 0.12], [0.22, 0.2], [0.2, 0.55], [0.24, 0.72],
    [0.2, 0.85], [0.12, 0.9], [0.17, 1.02], [0.18, 1.12], [0.12, 1.24], [0, 1.28],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(pts, 40);
  g.add(mesh(geo, std('#3a3632', 0.45, 0.05)));
  return g;
}

// ---------------------------------------------------------------------------------------
// Cards, dice and other objects

function dice() {
  const g = new THREE.Group();
  const ivory = std('#f4efe3', 0.35);
  const pip = std('#1c1a18', 0.4);
  const faces: Record<number, [number, number][]> = {
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  };
  const die = (top: number, front: number, right: number) => {
    const d = new THREE.Group();
    d.add(mesh(new RoundedBoxGeometry(0.6, 0.6, 0.6, 4, 0.09), ivory));
    const pg = new THREE.SphereGeometry(0.055, 12, 8);
    const put = (n: number, f: (a: number, b: number) => [number, number, number]) =>
      faces[n].forEach(([a, b]) => d.add(mesh(pg, pip, f(a * 0.16, b * 0.16), [0, 0, 0], [1, 0.35, 1])));
    put(top, (a, b) => [a, 0.3, b]);
    put(front, (a, b) => [a, b, 0.3]);
    // Pips on the front and side face out of their faces.
    d.children.slice(-faces[front].length).forEach((m) => (m.rotation.x = Math.PI / 2));
    put(right, (a, b) => [0.3, b, a]);
    d.children.slice(-faces[right].length).forEach((m) => (m.rotation.z = Math.PI / 2));
    return d;
  };
  const a = die(5, 3, 1);
  a.position.set(-0.4, 0.3, 0.1);
  a.rotation.y = 0.35;
  const b = die(2, 6, 4);
  b.position.set(0.42, 0.3, -0.15);
  b.rotation.y = -0.5;
  g.add(a, b);
  return g;
}

function cardBackTex(seed: number) {
  return canvasTex(160, 224, (c, r) => {
    c.fillStyle = '#7a1f22';
    c.fillRect(0, 0, 160, 224);
    c.strokeStyle = '#e0b85a';
    c.lineWidth = 6;
    c.strokeRect(10, 10, 140, 204);
    c.lineWidth = 2;
    for (let i = -224; i < 224; i += 14) {
      c.strokeStyle = 'rgba(224,184,90,0.35)';
      c.beginPath();
      c.moveTo(16, 16 + i);
      c.lineTo(144, 144 + i);
      c.moveTo(144, 16 + i);
      c.lineTo(16, 144 + i);
      c.stroke();
    }
    c.fillStyle = '#e0b85a';
    c.beginPath();
    c.moveTo(80, 82);
    c.lineTo(110, 112);
    c.lineTo(80, 142);
    c.lineTo(50, 112);
    c.fill();
    speckle(c, r, 160, 224, 200, 0.05, 0.08, 2);
  }, seed);
}

function cards() {
  const g = new THREE.Group();
  const back = std('#ffffff', 0.55, 0, { map: cardBackTex(111) });
  const edge = std('#efe6d2', 0.8);
  for (let i = 0; i < 4; i++) {
    const geo = new RoundedBoxGeometry(0.7, 1.0, 0.025, 2, 0.01);
    const m = mesh(geo, [edge, edge, edge, edge, back, edge], [(i - 1.5) * 0.18, 0.5 + Math.abs(i - 1.5) * -0.03, i * 0.03], [0, 0, (1.5 - i) * 0.2]);
    g.add(m);
  }
  return g;
}

function parchmentTex(seed: number) {
  return canvasTex(200, 280, (c, r) => {
    const grad = c.createRadialGradient(100, 140, 20, 100, 140, 180);
    grad.addColorStop(0, '#f3e4bf');
    grad.addColorStop(1, '#c9a46a');
    c.fillStyle = grad;
    c.fillRect(0, 0, 200, 280);
    speckle(c, r, 200, 280, 600, 0.08, 0.1, 3);
    c.strokeStyle = 'rgba(70,40,15,0.55)';
    c.lineWidth = 3;
    for (let y = 70; y < 230; y += 22) {
      c.beginPath();
      c.moveTo(30, y);
      for (let x = 30; x < 170; x += 10) c.lineTo(x, y + (r() - 0.5) * 2);
      c.stroke();
    }
    c.fillStyle = 'rgba(70,40,15,0.75)';
    c.font = 'bold 30px Georgia, serif';
    c.textAlign = 'center';
    c.fillText('✦', 100, 45);
  }, seed);
}

function dev() {
  const g = new THREE.Group();
  const face = std('#ffffff', 0.85, 0, { map: parchmentTex(121) });
  const edge = std('#c9a46a', 0.9);
  g.add(mesh(new RoundedBoxGeometry(0.75, 1.05, 0.03, 2, 0.012), [edge, edge, edge, edge, face, edge], [0, 0.55, 0], [0, 0, 0.08]));
  // Wax seal.
  const seal = lumpy(new THREE.CylinderGeometry(0.15, 0.16, 0.05, 18, 1), 0.08, 122);
  g.add(mesh(seal, std('#a3221d', 0.35), [0.12, 0.2, 0.04], [Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.TorusGeometry(0.08, 0.012, 6, 20), std('#7d1612', 0.4), [0.12, 0.2, 0.07]));
  return g;
}

function knight() {
  const g = new THREE.Group();
  // Shield.
  const s = new THREE.Shape();
  s.moveTo(-0.42, 0.5);
  s.lineTo(0.42, 0.5);
  s.lineTo(0.42, 0.05);
  s.quadraticCurveTo(0.4, -0.38, 0, -0.6);
  s.quadraticCurveTo(-0.4, -0.38, -0.42, 0.05);
  s.lineTo(-0.42, 0.5);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.05, bevelSegments: 4, curveSegments: 24 });
  const paintTex = canvasTex(128, 128, (c, r) => {
    c.fillStyle = '#2f5ea8';
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = '#e8c35a';
    c.fillRect(54, 0, 20, 128);
    c.fillRect(0, 44, 128, 20);
    speckle(c, r, 128, 128, 300, 0.06, 0.1, 2);
  }, 131);
  paintTex.repeat.set(1.15, 1.15);
  paintTex.offset.set(0.5, 0.6);
  const shield = mesh(geo, [std('#ffffff', 0.5, 0.1, { map: paintTex }), std('#b9bec6', 0.3, 0.9)], [0, 0.62, 0.05]);
  g.add(shield);
  // Sword behind it, on the diagonal.
  const sword = new THREE.Group();
  sword.add(mesh(new THREE.BoxGeometry(0.1, 1.25, 0.025), std('#dfe4ea', 0.15, 1), [0, 0.62, 0]));
  sword.add(mesh(new THREE.ConeGeometry(0.07, 0.16, 4), std('#dfe4ea', 0.15, 1), [0, 1.32, 0], [0, Math.PI / 4, 0], [1, 1, 0.25]));
  sword.add(mesh(new RoundedBoxGeometry(0.5, 0.07, 0.08, 2, 0.02), gold(), [0, 0, 0]));
  sword.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 10), std('#4a2c16', 0.8), [0, -0.18, 0]));
  sword.add(mesh(new THREE.SphereGeometry(0.06, 12, 10), gold(), [0, -0.36, 0]));
  sword.position.set(0, 0.45, -0.06);
  sword.rotation.z = -0.75;
  g.add(sword);
  return g;
}

function trophy() {
  const g = new THREE.Group();
  const pts = [
    [0, 0.42], [0.1, 0.42], [0.06, 0.5], [0.05, 0.62], [0.12, 0.68], [0.3, 0.8], [0.37, 1.0], [0.39, 1.2], [0.36, 1.21], [0.33, 1.02], [0.27, 0.84], [0, 0.76],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(new THREE.LatheGeometry(pts, 48), gold()));
  for (const s of [-1, 1]) g.add(mesh(new THREE.TorusGeometry(0.16, 0.03, 10, 24, Math.PI), gold(), [s * 0.37, 0.98, 0], [0, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2]));
  g.add(mesh(new RoundedBoxGeometry(0.55, 0.42, 0.55, 3, 0.04), std('#ffffff', 0.6, 0, { map: woodTex('#3d2412', 141) }), [0, 0.21, 0]));
  g.add(mesh(new THREE.BoxGeometry(0.3, 0.12, 0.01), gold(), [0, 0.22, 0.28]));
  return g;
}

function starShape(outer: number, inner: number) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? inner : outer;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
}

function medal() {
  const g = new THREE.Group();
  const ribbon = std('#2f5ea8', 0.6);
  const ribbon2 = std('#c23b2a', 0.6);
  g.add(mesh(new THREE.BoxGeometry(0.22, 0.7, 0.02), ribbon, [-0.12, 1.1, -0.04], [0, 0, 0.35]));
  g.add(mesh(new THREE.BoxGeometry(0.22, 0.7, 0.02), ribbon2, [0.12, 1.1, -0.04], [0, 0, -0.35]));
  g.add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 48), gold(), [0, 0.45, 0], [Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.TorusGeometry(0.38, 0.03, 8, 48), std('#d9a531', 0.3, 1), [0, 0.45, 0.04]));
  const st = new THREE.ExtrudeGeometry(starShape(0.24, 0.1), { depth: 0.03, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 });
  g.add(mesh(st, std('#ffd76a', 0.2, 1), [0, 0.45, 0.04]));
  return g;
}

function coins() {
  const g = new THREE.Group();
  const coinGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.07, 40);
  const face = canvasTex(128, 128, (c) => {
    c.fillStyle = '#e8b84a';
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = '#a87a1c';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(64, 64, 52, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#a87a1c';
    c.font = 'bold 54px Georgia, serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('♛', 64, 68);
  }, 151);
  const side = std('#e0ad3c', 0.25, 1);
  const top = std('#ffffff', 0.3, 0.9, { map: face });
  const r = rnd(152);
  for (let i = 0; i < 6; i++) g.add(mesh(coinGeo, [side, top, side], [-0.18 + (r() - 0.5) * 0.04, 0.035 + i * 0.072, (r() - 0.5) * 0.04], [0, r() * 3, 0]));
  for (let i = 0; i < 4; i++) g.add(mesh(coinGeo, [side, top, side], [0.3 + (r() - 0.5) * 0.06, 0.035 + i * 0.072, 0.25], [0, r() * 3, 0]));
  g.add(mesh(coinGeo, [side, top, side], [0.38, 0.12, -0.22], [0.5, 0, -0.9]));
  return g;
}

function hourglass() {
  const g = new THREE.Group();
  const wood = std('#ffffff', 0.7, 0, { map: woodTex('#6b3f1d', 161) });
  for (const y of [0.04, 1.26]) g.add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 32), wood, [0, y, 0]));
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.15, 10), wood, [Math.cos(a) * 0.34, 0.65, Math.sin(a) * 0.34]));
  }
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const y = 0.1 + t * 1.1;
    const w = 0.05 + 0.24 * Math.pow(Math.abs(Math.cos(t * Math.PI)), 0.7);
    pts.push(new THREE.Vector2(w, y));
  }
  const glass = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transmission: 0.95, thickness: 0.1, ior: 1.4, transparent: true, opacity: 0.35 });
  g.add(mesh(new THREE.LatheGeometry(pts, 32), glass));
  const sand = std('#e0b86a', 0.9);
  g.add(mesh(new THREE.ConeGeometry(0.2, 0.22, 24), sand, [0, 0.2, 0]));
  g.add(mesh(new THREE.ConeGeometry(0.15, 0.18, 24), sand, [0, 0.85, 0], [Math.PI, 0, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.45, 6), sand, [0, 0.52, 0]));
  return g;
}

function cloth() {
  const g = new THREE.Group();
  const wood = std('#ffffff', 0.7, 0, { map: woodTex('#a06a36', 171) });
  for (const y of [0.05, 0.95]) g.add(mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.1, 32), wood, [0, y, 0]));
  const thread = canvasTex(256, 128, (c, r) => {
    c.fillStyle = '#7b3d9c';
    c.fillRect(0, 0, 256, 128);
    for (let y = 0; y < 128; y += 3) {
      c.strokeStyle = r() > 0.5 ? 'rgba(255,220,255,0.25)' : 'rgba(30,0,40,0.35)';
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(256, y + 2);
      c.stroke();
    }
  }, 172);
  g.add(mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.8, 32), std('#ffffff', 0.85, 0, { map: thread, bumpMap: thread, bumpScale: 2 }), [0, 0.5, 0]));
  const loose = new THREE.CatmullRomCurve3([new THREE.Vector3(0.3, 0.6, 0.05), new THREE.Vector3(0.55, 0.35, 0.2), new THREE.Vector3(0.6, 0.02, 0.45)]);
  g.add(mesh(new THREE.TubeGeometry(loose, 20, 0.015, 6), std('#7b3d9c', 0.8)));
  return g;
}

function star() {
  const geo = new THREE.ExtrudeGeometry(starShape(0.6, 0.26), { depth: 0.12, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 4 });
  const g = new THREE.Group();
  g.add(mesh(geo, gold(), [0, 0.65, 0]));
  return g;
}

function anchor() {
  const g = new THREE.Group();
  const m = iron();
  g.add(mesh(new THREE.TorusGeometry(0.14, 0.04, 12, 32), m, [0, 1.3, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.05, 16), m, [0, 0.66, 0]));
  g.add(mesh(new RoundedBoxGeometry(0.62, 0.08, 0.08, 2, 0.03), m, [0, 1.08, 0]));
  g.add(mesh(new THREE.TorusGeometry(0.45, 0.05, 12, 40, Math.PI), m, [0, 0.55, 0], [0, 0, Math.PI]));
  for (const s of [-1, 1]) g.add(mesh(new THREE.ConeGeometry(0.1, 0.22, 4), m, [s * 0.45, 0.62, 0], [0, 0, s * 0.5], [1, 1, 0.5]));
  g.add(mesh(new THREE.TorusGeometry(0.2, 0.02, 8, 32), std('#a8875a', 0.9), [0.1, 1.15, 0.03], [1.2, 0.3, 0]));
  return g;
}

function compass() {
  const g = new THREE.Group();
  const brass = std('#c8a24a', 0.25, 1);
  g.add(mesh(new THREE.CylinderGeometry(0.62, 0.64, 0.16, 48), brass, [0, 0.08, 0]));
  const face = canvasTex(256, 256, (c) => {
    c.fillStyle = '#f2e7cc';
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#5a4020';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(128, 128, 112, 0, Math.PI * 2);
    c.stroke();
    for (let i = 0; i < 32; i++) {
      const a = (i * Math.PI) / 16;
      const l = i % 8 === 0 ? 22 : i % 2 ? 7 : 13;
      c.beginPath();
      c.moveTo(128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112);
      c.lineTo(128 + Math.cos(a) * (112 - l), 128 + Math.sin(a) * (112 - l));
      c.stroke();
    }
    c.fillStyle = '#5a4020';
    c.font = 'bold 30px Georgia, serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('N', 128, 50);
    c.fillText('S', 128, 208);
    c.fillText('E', 206, 128);
    c.fillText('W', 50, 128);
  }, 181);
  g.add(mesh(new THREE.CircleGeometry(0.55, 48), std('#ffffff', 0.8, 0, { map: face }), [0, 0.165, 0], [-Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.ConeGeometry(0.06, 0.4, 4), std('#c0302a', 0.4), [0, 0.2, -0.2], [-Math.PI / 2, 0, 0], [1, 1, 0.3]));
  g.add(mesh(new THREE.ConeGeometry(0.06, 0.4, 4), std('#e8e4da', 0.4), [0, 0.2, 0.2], [Math.PI / 2, 0, 0], [1, 1, 0.3]));
  g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 16), brass, [0, 0.22, 0]));
  g.add(mesh(new THREE.TorusGeometry(0.6, 0.04, 10, 48), brass, [0, 0.17, 0], [Math.PI / 2, 0, 0]));
  g.rotation.y = 0.3;
  return g;
}

function column() {
  const g = new THREE.Group();
  const marble = std('#ffffff', 0.35, 0, {
    map: canvasTex(256, 256, (c, r) => {
      c.fillStyle = '#efece6';
      c.fillRect(0, 0, 256, 256);
      c.strokeStyle = 'rgba(120,120,130,0.25)';
      for (let i = 0; i < 10; i++) {
        c.lineWidth = 0.5 + r() * 1.5;
        c.beginPath();
        let x = r() * 256, y = 0;
        c.moveTo(x, y);
        while (y < 256) c.lineTo((x += (r() - 0.5) * 30), (y += 15));
        c.stroke();
      }
    }, 191),
  });
  g.add(mesh(new RoundedBoxGeometry(0.75, 0.12, 0.75, 2, 0.02), marble, [0, 0.06, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.08, 32), marble, [0, 0.16, 0]));
  const shaft = new THREE.CylinderGeometry(0.25, 0.28, 1.05, 20, 1);
  g.add(mesh(shaft, std('#ffffff', 0.35, 0, { map: (marble as THREE.MeshStandardMaterial).map!, flatShading: true }), [0, 0.72, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.36, 0.27, 0.1, 32), marble, [0, 1.29, 0]));
  g.add(mesh(new RoundedBoxGeometry(0.8, 0.12, 0.8, 2, 0.02), marble, [0, 1.4, 0]));
  return g;
}

export function buildIcon(name: IconName): THREE.Object3D {
  switch (name) {
    case 'brick': return brick();
    case 'lumber': return lumber();
    case 'wool': return wool();
    case 'grain': return grain();
    case 'ore': return ore();
    case 'road': return road();
    case 'settlement': return settlement();
    case 'city': return city();
    case 'ship': return shipModel(false);
    case 'pirate': return shipModel(true);
    case 'robber': return robber();
    case 'dice': return dice();
    case 'cards': return cards();
    case 'dev': return dev();
    case 'knight': return knight();
    case 'trophy': return trophy();
    case 'medal': return medal();
    case 'coins': return coins();
    case 'hourglass': return hourglass();
    case 'cloth': return cloth();
    case 'star': return star();
    case 'anchor': return anchor();
    case 'compass': return compass();
    case 'column': return column();
  }
}
