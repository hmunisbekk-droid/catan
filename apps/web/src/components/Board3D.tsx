// The 3D table: the same board as BoardSvg, drawn with three.js. Tiles are thick
// hexagonal pieces standing in an animated sea; settlements, cities, roads, ships and the
// robber are small models that drop onto the board when placed. Drag to turn the view,
// pinch or scroll to zoom, and tap the glowing spots to build.
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { hexCenter, type Geometry, type Harbor, type Hex, type GameView, type ScenarioState, type Terrain } from '@hex/engine';
import { PIPS, PLAYER_COLOR, TERRAIN } from '../ui';
import { useStore } from '../store';
import type { Highlights } from './Board';
import { Icon, TERRAIN_EDGE, hasTerrainArt, iconUrl, tileUrl, type IconName } from '../art';

interface Props {
  hexes: Hex[];
  harbors: Harbor[];
  geo: Geometry;
  game?: GameView;
  scenario?: ScenarioState;
  highlights?: Highlights;
  onCorner?: (id: string) => void;
  onEdge?: (id: string) => void;
  onHex?: (id: string) => void;
  onShip?: (id: string) => void;
  interactive?: boolean;
}

/** Height of a tile's top face; pieces stand on it. */
const TOP = 0.22;
const WATER = -0.04;

// ---------------------------------------------------------------------------------------
// Small helpers

function hashOf(id: string) {
  let n = 2166136261;
  for (const ch of id) n = Math.imul(n ^ ch.charCodeAt(0), 16777619) >>> 0;
  return n;
}
/** A repeatable random sequence per tile, so props don't move between renders. */
function rng(seed: number) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const at = (x: number, y: number, h = TOP): [number, number, number] => [x, h, y];

function useMat(color: string, opts: THREE.MeshStandardMaterialParameters = {}) {
  return useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...opts }), [color]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Canvas texture with a speckled surface, so tile tops aren't flat colour. */
const tileTex = new Map<string, THREE.Texture>();
function tileTexture(t: Terrain, key = '') {
  const url = hasTerrainArt(t) ? tileUrl(t, key) : t;
  let tex = tileTex.get(url);
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = TOPS[t] ?? TERRAIN[t].fill;
  g.fillRect(0, 0, 512, 512);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (hasTerrainArt(t)) {
    // The painted tile is a pointy-top hex; the cylinder's cap maps a flat-top hex
    // of radius 0.5 in texture space, so turn the picture a quarter and fit its corners.
    const img = new Image();
    img.onload = () => {
      g.save();
      g.translate(256, 256);
      g.rotate(Math.PI / 2);
      g.drawImage(img, -256 * 0.866, -256, 512 * 0.866, 512);
      g.restore();
      // Terrain-coloured border along the hex's edge (the outer half falls off the tile).
      g.beginPath();
      for (let k = 0; k < 6; k++) g.lineTo(256 + 256 * Math.cos((k * Math.PI) / 3), 256 + 256 * Math.sin((k * Math.PI) / 3));
      g.closePath();
      g.strokeStyle = TERRAIN_EDGE[t];
      g.lineWidth = 40;
      g.stroke();
      tex!.needsUpdate = true;
    };
    img.src = url;
  }
  tileTex.set(url, tex);
  return tex;
}
const TOPS: Partial<Record<Terrain, string>> = {
  hills: '#b86a3c',
  forest: '#3d7a3a',
  pasture: '#8fc657',
  fields: '#e3c45a',
  mountains: '#8d8f93',
  desert: '#e4cf98',
  gold: '#d9a521',
  fog: '#c9d1d8',
  village: '#c9a878',
};

/** A number token's face: cream disc, the number, and its probability dots. */
const tokenTex = new Map<number, THREE.Texture>();
function tokenTexture(n: number) {
  let tex = tokenTex.get(n);
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 56, 10, 64, 64, 64);
  grad.addColorStop(0, '#fbf4de');
  grad.addColorStop(1, '#e6d6ad');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const red = n === 6 || n === 8;
  g.fillStyle = red ? '#b3241f' : '#2f2618';
  g.font = `bold ${red ? 58 : 52}px Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 64, 56);
  const pips = PIPS[n] ?? 0;
  for (let i = 0; i < pips; i++) {
    g.beginPath();
    g.arc(64 + (i - (pips - 1) / 2) * 11, 98, 4, 0, Math.PI * 2);
    g.fill();
  }
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tokenTex.set(n, tex);
  return tex;
}

/** A harbor plaque's face: "3:1", or "2:1" with the resource. */
const harborTex = new Map<string, THREE.Texture>();
function harborTexture(type: string) {
  let tex = harborTex.get(type);
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f6ecd2';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#3a2412';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (type === 'any') {
    g.font = 'bold 46px Georgia, serif';
    g.fillText('3:1', 64, 66);
  } else {
    g.font = 'bold 30px Georgia, serif';
    g.fillText('2:1', 64, 104);
  }
  tex = new THREE.CanvasTexture(c);
  if (type !== 'any') {
    const img = new Image();
    const t = tex;
    img.onload = () => {
      g.drawImage(img, 26, 8, 76, 76);
      t.needsUpdate = true;
    };
    img.src = iconUrl(type as IconName);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  harborTex.set(type, tex);
  return tex;
}

/** Clicks only count when the pointer didn't drag the view around. */
function tap(fn?: () => void) {
  if (!fn) return undefined;
  return (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 8) return;
    fn();
  };
}
const hoverProps = (on: boolean) =>
  on
    ? {
        onPointerOver: (e: ThreeEvent<PointerEvent>) => (e.stopPropagation(), (document.body.style.cursor = 'pointer')),
        onPointerOut: () => (document.body.style.cursor = ''),
      }
    : {};

// ---------------------------------------------------------------------------------------
// The sea

function Ocean({ hexes, reduceMotion }: { hexes: Hex[]; reduceMotion: boolean }) {
  // Shallow, lighter water around the islands, baked once into a texture.
  const { mask, box } = useMemo(() => {
    const land = hexes.filter((h) => h.terrain !== 'sea').map((h) => hexCenter(h.q, h.r));
    let minX = -4, maxX = 4, minY = -4, maxY = 4;
    for (const c of land) {
      minX = Math.min(minX, c.x - 3);
      maxX = Math.max(maxX, c.x + 3);
      minY = Math.min(minY, c.y - 3);
      maxY = Math.max(maxY, c.y + 3);
    }
    const size = 512;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, size, size);
    g.globalCompositeOperation = 'lighten';
    const sx = size / (maxX - minX), sy = size / (maxY - minY);
    for (const c of land) {
      const x = (c.x - minX) * sx, y = (c.y - minY) * sy;
      const grad = g.createRadialGradient(x, y, 0.9 * sx, x, y, 1.9 * sx);
      grad.addColorStop(0, '#fff');
      grad.addColorStop(1, '#000');
      g.fillStyle = grad;
      g.fillRect(x - 2.2 * sx, y - 2.2 * sy, 4.4 * sx, 4.4 * sy);
    }
    const t = new THREE.CanvasTexture(cv);
    t.flipY = false;
    return { mask: t, box: new THREE.Vector4(minX, minY, maxX - minX, maxY - minY) };
  }, [hexes]);

  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uMask: { value: mask }, uBox: { value: box } },
        vertexShader: /* glsl */ `
          uniform float uTime;
          varying vec2 vXZ;
          varying float vWave;
          void main() {
            vec3 p = position;
            vec4 w = modelMatrix * vec4(p, 1.0);
            float wave = sin(w.x * 1.3 + uTime * 0.9) * 0.025 + sin(w.z * 1.7 - uTime * 0.7) * 0.02;
            w.y += wave;
            vXZ = w.xz;
            vWave = wave;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform sampler2D uMask;
          uniform vec4 uBox;
          varying vec2 vXZ;
          varying float vWave;
          void main() {
            vec2 uv = (vXZ - uBox.xy) / uBox.zw;
            float shallow = 0.0;
            if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) shallow = texture2D(uMask, uv).r;
            vec3 deep = vec3(0.07, 0.30, 0.52);
            vec3 mid = vec3(0.13, 0.45, 0.68);
            vec3 reef = vec3(0.30, 0.72, 0.76);
            vec3 col = mix(deep, mid, 0.5 + vWave * 8.0);
            col = mix(col, reef, smoothstep(0.15, 0.95, shallow));
            float ripple = sin(vXZ.x * 3.1 + vXZ.y * 2.3 + uTime * 1.4) * sin(vXZ.x * -2.2 + vXZ.y * 3.7 - uTime * 1.1);
            col += vec3(0.9) * smoothstep(0.82, 1.0, ripple) * 0.18;
            col += vec3(1.0) * smoothstep(0.9, 1.0, shallow) * (0.12 + 0.08 * sin(uTime * 1.5 + vXZ.x * 4.0));
            float d = length(vXZ - (uBox.xy + uBox.zw * 0.5));
            col = mix(col, vec3(0.56, 0.75, 0.86), smoothstep(14.0, 45.0, d));
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [mask, box],
  );
  useFrame((_, dt) => {
    if (!reduceMotion) mat.uniforms.uTime.value += dt;
  });
  return (
    <mesh rotation-x={-Math.PI / 2} position={[box.x + box.z / 2, WATER, box.y + box.w / 2]} material={mat}>
      <planeGeometry args={[140, 140, 160, 160]} />
    </mesh>
  );
}

// ---------------------------------------------------------------------------------------
// Tiles and what grows on them

const hexGeo = new THREE.CylinderGeometry(0.965, 0.98, TOP, 6, 1);
hexGeo.translate(0, TOP / 2, 0);
const beachGeo = new THREE.CylinderGeometry(1.1, 1.18, 0.14, 6, 1);
beachGeo.translate(0, 0.0, 0);
const sideMat = new THREE.MeshStandardMaterial({ color: '#6f5134', roughness: 0.9 });
const beachMat = new THREE.MeshStandardMaterial({ color: '#e6d29e', roughness: 1 });

function Tile({ h, lit, target, onHex }: { h: Hex; lit: boolean; target: boolean; onHex?: (id: string) => void }) {
  const c = hexCenter(h.q, h.r);
  const topMat = useMemo(
    () => new THREE.MeshStandardMaterial({ map: tileTexture(h.terrain, h.id), roughness: 0.95, emissive: new THREE.Color('#ffcf4a'), emissiveIntensity: 0 }),
    [h.terrain, h.id],
  );
  const glow = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    topMat.emissiveIntensity = lit ? 0.18 + 0.12 * Math.sin(t * 4) : target ? 0.1 + 0.1 * Math.sin(t * 5) : 0;
    if (glow.current) glow.current.scale.setScalar(1 + 0.02 * Math.sin(t * 4));
  });
  return (
    <group position={at(c.x, c.y, 0)}>
      <mesh geometry={beachGeo} material={beachMat} receiveShadow />
      <mesh
        geometry={hexGeo}
        material={[sideMat, topMat, sideMat]}
        receiveShadow
        castShadow
        onClick={target ? tap(() => onHex?.(h.id)) : undefined}
        {...hoverProps(target)}
      />
      <TerrainProps h={h} />
      {h.number ? <Token n={h.number} /> : null}
      {(lit || target) && (
        <mesh ref={glow} rotation-x={-Math.PI / 2} position={[0, TOP + 0.012, 0]}>
          <ringGeometry args={[0.84, 0.95, 6, 1, Math.PI / 6]} />
          <meshBasicMaterial color={lit ? '#ffd54a' : '#fff6c8'} transparent opacity={0.85} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

const tokenGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.05, 40);
const tokenSide = new THREE.MeshStandardMaterial({ color: '#cdb98a', roughness: 0.7 });
const tokenMats = new Map<number, THREE.Material[]>();
function Token({ n }: { n: number }) {
  let mats = tokenMats.get(n);
  if (!mats) {
    const face = new THREE.MeshStandardMaterial({ map: tokenTexture(n), roughness: 0.6 });
    mats = [tokenSide, face, tokenSide];
    tokenMats.set(n, mats);
  }
  return <mesh geometry={tokenGeo} material={mats} position={[0, TOP + 0.03, 0.05]} rotation-y={Math.PI / 2} castShadow receiveShadow />;
}

/** Spots for props around the token, never on top of it. */
function spots(seed: number, n: number, minR = 0.42, maxR = 0.78) {
  const r = rng(seed);
  const out: { x: number; z: number; s: number; rot: number }[] = [];
  let tries = 0;
  while (out.length < n && tries++ < 200) {
    const a = r() * Math.PI * 2;
    const d = minR + r() * (maxR - minR);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (out.some((p) => Math.hypot(p.x - x, p.z - z) < 0.2)) continue;
    out.push({ x, z, s: 0.8 + r() * 0.45, rot: r() * Math.PI * 2 });
  }
  return out;
}

const M = {
  trunk: new THREE.MeshStandardMaterial({ color: '#6b4426', roughness: 0.9 }),
  pine: new THREE.MeshStandardMaterial({ color: '#2b6a33', roughness: 0.85, flatShading: true }),
  pine2: new THREE.MeshStandardMaterial({ color: '#357d3b', roughness: 0.85, flatShading: true }),
  wool: new THREE.MeshStandardMaterial({ color: '#f5f2ea', roughness: 1 }),
  face: new THREE.MeshStandardMaterial({ color: '#2d2a28', roughness: 0.8 }),
  bush: new THREE.MeshStandardMaterial({ color: '#5d9c3c', roughness: 0.9, flatShading: true }),
  hay: new THREE.MeshStandardMaterial({ color: '#d8a93a', roughness: 0.9, flatShading: true }),
  wheat: new THREE.MeshStandardMaterial({ color: '#f0cf5e', roughness: 0.9 }),
  clay: new THREE.MeshStandardMaterial({ color: '#a8552e', roughness: 0.9, flatShading: true }),
  brick: new THREE.MeshStandardMaterial({ color: '#c0532f', roughness: 0.85 }),
  rock: new THREE.MeshStandardMaterial({ color: '#7b7d82', roughness: 0.85, flatShading: true }),
  rockDark: new THREE.MeshStandardMaterial({ color: '#5f6166', roughness: 0.85, flatShading: true }),
  snow: new THREE.MeshStandardMaterial({ color: '#f7f9fb', roughness: 0.6, flatShading: true }),
  sand: new THREE.MeshStandardMaterial({ color: '#d9bf83', roughness: 1 }),
  cactus: new THREE.MeshStandardMaterial({ color: '#4f8a3e', roughness: 0.8 }),
  gold: new THREE.MeshStandardMaterial({ color: '#ffc531', roughness: 0.25, metalness: 0.8, flatShading: true }),
  cloud: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.85 }),
  hut: new THREE.MeshStandardMaterial({ color: '#b98d5a', roughness: 0.9 }),
  thatch: new THREE.MeshStandardMaterial({ color: '#8a6a2e', roughness: 1, flatShading: true }),
  wood: new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.85 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.7 }),
};

function TerrainProps({ h }: { h: Hex }) {
  const seed = hashOf(h.id);
  const y = TOP;
  switch (h.terrain) {
    case 'forest':
      return (
        <>
          {spots(seed, 9, 0.38, 0.8).map((p, i) => (
            <group key={i} position={[p.x, y, p.z]} scale={p.s}>
              <mesh material={M.trunk} position={[0, 0.05, 0]} castShadow>
                <cylinderGeometry args={[0.025, 0.035, 0.1, 6]} />
              </mesh>
              <mesh material={i % 2 ? M.pine : M.pine2} position={[0, 0.17, 0]} castShadow>
                <coneGeometry args={[0.12, 0.2, 7]} />
              </mesh>
              <mesh material={i % 2 ? M.pine : M.pine2} position={[0, 0.27, 0]} castShadow>
                <coneGeometry args={[0.085, 0.15, 7]} />
              </mesh>
            </group>
          ))}
        </>
      );
    case 'pasture':
      return (
        <>
          {spots(seed, 4, 0.4, 0.75).map((p, i) => (
            <group key={i} position={[p.x, y, p.z]} rotation-y={p.rot} scale={p.s * 0.9}>
              <mesh material={M.wool} position={[0, 0.07, 0]} scale={[1.3, 0.85, 0.9]} castShadow>
                <icosahedronGeometry args={[0.065, 1]} />
              </mesh>
              <mesh material={M.face} position={[0.09, 0.09, 0]} castShadow>
                <sphereGeometry args={[0.032, 8, 6]} />
              </mesh>
              {[-0.04, 0.04].map((lx) =>
                [-0.03, 0.03].map((lz) => (
                  <mesh key={`${lx}${lz}`} material={M.face} position={[lx, 0.02, lz]}>
                    <cylinderGeometry args={[0.009, 0.009, 0.04, 4]} />
                  </mesh>
                )),
              )}
            </group>
          ))}
          {spots(seed + 7, 3, 0.45, 0.85).map((p, i) => (
            <mesh key={`b${i}`} material={M.bush} position={[p.x, y + 0.03, p.z]} scale={p.s} castShadow>
              <icosahedronGeometry args={[0.06, 0]} />
            </mesh>
          ))}
        </>
      );
    case 'fields':
      return (
        <>
          {spots(seed, 12, 0.4, 0.82).map((p, i) => (
            <mesh key={i} material={M.wheat} position={[p.x, y + 0.05, p.z]} scale={[p.s, p.s, p.s]} castShadow>
              <coneGeometry args={[0.04, 0.12, 5]} />
            </mesh>
          ))}
          {spots(seed + 3, 2, 0.5, 0.7).map((p, i) => (
            <mesh key={`h${i}`} material={M.hay} position={[p.x, y + 0.05, p.z]} rotation-z={Math.PI / 2} rotation-y={p.rot} castShadow>
              <cylinderGeometry args={[0.055, 0.055, 0.11, 10]} />
            </mesh>
          ))}
        </>
      );
    case 'hills':
      return (
        <>
          {spots(seed, 4, 0.45, 0.8).map((p, i) => (
            <mesh key={i} material={M.clay} position={[p.x, y, p.z]} scale={[p.s * 1.2, p.s * 0.7, p.s]} castShadow>
              <sphereGeometry args={[0.14, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2]} />
            </mesh>
          ))}
          {spots(seed + 5, 1, 0.5, 0.6).map((p, i) => (
            <group key={`s${i}`} position={[p.x, y, p.z]} rotation-y={p.rot}>
              {[0, 1, 2].map((row) =>
                [0, 1, 2 - row].slice(0, 3 - row).map((col) => (
                  <mesh key={`${row}${col}`} material={M.brick} position={[(col - (2 - row) / 2) * 0.07, 0.02 + row * 0.04, 0]} castShadow>
                    <boxGeometry args={[0.065, 0.035, 0.04]} />
                  </mesh>
                )),
              )}
            </group>
          ))}
        </>
      );
    case 'mountains':
      return (
        <>
          {spots(seed, 4, 0.4, 0.72).map((p, i) => {
            const hgt = 0.32 * p.s;
            return (
              <group key={i} position={[p.x, y, p.z]} rotation-y={p.rot}>
                <mesh material={i % 2 ? M.rock : M.rockDark} position={[0, hgt / 2, 0]} castShadow receiveShadow>
                  <coneGeometry args={[0.2 * p.s, hgt, 6]} />
                </mesh>
                <mesh material={M.snow} position={[0, hgt * 0.82, 0]} castShadow>
                  <coneGeometry args={[0.2 * p.s * 0.36, hgt * 0.36, 6]} />
                </mesh>
              </group>
            );
          })}
        </>
      );
    case 'desert':
      return (
        <>
          {spots(seed, 3, 0.45, 0.8).map((p, i) => (
            <mesh key={i} material={M.sand} position={[p.x, y, p.z]} scale={[p.s * 1.6, p.s * 0.45, p.s]} rotation-y={p.rot} receiveShadow castShadow>
              <sphereGeometry args={[0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2]} />
            </mesh>
          ))}
          {spots(seed + 9, 2, 0.5, 0.75).map((p, i) => (
            <group key={`c${i}`} position={[p.x, y, p.z]} scale={p.s}>
              <mesh material={M.cactus} position={[0, 0.09, 0]} castShadow>
                <capsuleGeometry args={[0.03, 0.12, 4, 8]} />
              </mesh>
              <mesh material={M.cactus} position={[0.045, 0.11, 0]} rotation-z={-0.6} castShadow>
                <capsuleGeometry args={[0.018, 0.05, 4, 6]} />
              </mesh>
            </group>
          ))}
        </>
      );
    case 'gold':
      return (
        <>
          {spots(seed, 6, 0.4, 0.8).map((p, i) => (
            <mesh key={i} material={i % 3 ? M.gold : M.rock} position={[p.x, y + 0.03, p.z]} scale={p.s} rotation-y={p.rot} castShadow>
              <dodecahedronGeometry args={[0.05, 0]} />
            </mesh>
          ))}
        </>
      );
    case 'fog':
      return (
        <>
          {spots(seed, 6, 0, 0.75).map((p, i) => (
            <mesh key={i} material={M.cloud} position={[p.x, y + 0.12, p.z]} scale={[p.s * 1.4, p.s * 0.7, p.s]}>
              <sphereGeometry args={[0.2, 10, 8]} />
            </mesh>
          ))}
        </>
      );
    case 'village':
      return (
        <>
          {spots(seed, 3, 0.4, 0.7).map((p, i) => (
            <group key={i} position={[p.x, y, p.z]} scale={p.s}>
              <mesh material={M.hut} position={[0, 0.05, 0]} castShadow>
                <cylinderGeometry args={[0.07, 0.075, 0.1, 10]} />
              </mesh>
              <mesh material={M.thatch} position={[0, 0.14, 0]} castShadow>
                <coneGeometry args={[0.1, 0.1, 10]} />
              </mesh>
            </group>
          ))}
        </>
      );
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------
// Pieces

/**
 * Pieces placed after the board first appeared fall onto it with a small bounce.
 * Pieces already there when the game loads just sit there.
 */
function Drop({ fresh, children, position, rotation }: { fresh: boolean; children: ReactNode; position: [number, number, number]; rotation?: number }) {
  const ref = useRef<THREE.Group>(null);
  const start = useRef(fresh ? -1 : null as number | null);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g || start.current === null) return;
    if (start.current < 0) start.current = clock.elapsedTime;
    const t = Math.min(1, (clock.elapsedTime - start.current) / 0.55);
    // Fall, then a small bounce.
    const fall = t < 0.7 ? 1 - (t / 0.7) ** 2 : 0;
    const bounce = t >= 0.7 ? Math.sin(((t - 0.7) / 0.3) * Math.PI) * 0.08 : 0;
    g.position.y = position[1] + fall * 1.6 + bounce;
    if (t >= 1) {
      g.position.y = position[1];
      start.current = null;
    }
  });
  return (
    <group ref={ref} position={[position[0], fresh ? position[1] + 1.6 : position[1], position[2]]} rotation-y={rotation ?? 0}>
      {children}
    </group>
  );
}

function usePlayerMat(color: string) {
  return useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: 0.55 }), [color]);
}
const roofGeo = new THREE.ConeGeometry(0.15, 0.1, 4);
roofGeo.rotateY(Math.PI / 4);

function Settlement3D({ color }: { color: string }) {
  const m = usePlayerMat(color);
  return (
    <group>
      <mesh material={m} position={[0, 0.06, 0]} castShadow>
        <boxGeometry args={[0.19, 0.12, 0.19]} />
      </mesh>
      <mesh geometry={roofGeo} material={m} position={[0, 0.17, 0]} castShadow />
      <mesh material={M.dark} position={[0, 0.04, 0.096]}>
        <boxGeometry args={[0.05, 0.08, 0.005]} />
      </mesh>
    </group>
  );
}

function City3D({ color }: { color: string }) {
  const m = usePlayerMat(color);
  return (
    <group>
      <mesh material={m} position={[0.05, 0.065, 0]} castShadow>
        <boxGeometry args={[0.34, 0.13, 0.22]} />
      </mesh>
      <mesh material={m} position={[-0.07, 0.19, 0]} castShadow>
        <boxGeometry args={[0.15, 0.17, 0.15]} />
      </mesh>
      <mesh geometry={roofGeo} material={m} position={[-0.07, 0.32, 0]} scale={[0.75, 0.9, 0.75]} castShadow />
      {[-0.1, 0, 0.1].map((x) => (
        <mesh key={x} material={M.dark} position={[0.08 + x * 0.6, 0.07, 0.111]}>
          <boxGeometry args={[0.03, 0.04, 0.004]} />
        </mesh>
      ))}
    </group>
  );
}

function Road3D({ color, length }: { color: string; length: number }) {
  const m = usePlayerMat(color);
  return (
    <mesh material={m} position={[0, 0.045, 0]} castShadow>
      <boxGeometry args={[length, 0.09, 0.12]} />
    </mesh>
  );
}

function Ship3D({ color, warship, dark }: { color: string; warship?: boolean; dark?: boolean }) {
  const sail = usePlayerMat(color);
  const hull = dark ? M.dark : M.wood;
  return (
    <group>
      <mesh material={hull} position={[0, 0.04, 0]} castShadow>
        <boxGeometry args={[0.36, 0.08, 0.14]} />
      </mesh>
      <mesh material={hull} position={[0.2, 0.04, 0]} rotation-z={-Math.PI / 2} castShadow>
        <coneGeometry args={[0.07, 0.08, 4]} />
      </mesh>
      <mesh material={M.trunk} position={[0, 0.2, 0]}>
        <cylinderGeometry args={[0.012, 0.012, 0.32, 5]} />
      </mesh>
      <mesh material={sail} position={[0.0, 0.22, 0]} castShadow>
        <boxGeometry args={[0.01, 0.2, 0.22]} />
      </mesh>
      {warship && (
        <mesh material={M.dark} position={[0, 0.38, 0.04]}>
          <boxGeometry args={[0.005, 0.05, 0.08]} />
        </mesh>
      )}
    </group>
  );
}

function Robber3D() {
  const m = useMat('#3a3633', { roughness: 0.5 });
  return (
    <group>
      <mesh material={m} position={[0, 0.12, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.1, 0.24, 14]} />
      </mesh>
      <mesh material={m} position={[0, 0.29, 0]} castShadow>
        <sphereGeometry args={[0.065, 14, 10]} />
      </mesh>
      <mesh material={m} position={[0, 0.02, 0]} castShadow>
        <cylinderGeometry args={[0.11, 0.12, 0.04, 14]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------------------
// Targets: glowing places you can tap

function Pulse({ children, scale = 1 }: { children: ReactNode; scale?: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar(scale * (1 + 0.15 * Math.sin(clock.elapsedTime * 5)));
  });
  return <group ref={ref}>{children}</group>;
}
const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
const glowMat = new THREE.MeshBasicMaterial({ color: '#fff3b0', transparent: true, opacity: 0.95, toneMapped: false });

function CornerTarget({ x, y, onClick }: { x: number; y: number; onClick: () => void }) {
  return (
    <group position={at(x, y, TOP + 0.03)}>
      <mesh material={hitMat} onClick={tap(onClick)} {...hoverProps(true)}>
        <sphereGeometry args={[0.28, 10, 8]} />
      </mesh>
      <Pulse>
        <mesh material={glowMat}>
          <sphereGeometry args={[0.09, 16, 12]} />
        </mesh>
        <mesh material={glowMat} rotation-x={-Math.PI / 2} position={[0, -0.02, 0]}>
          <ringGeometry args={[0.13, 0.17, 24]} />
        </mesh>
      </Pulse>
    </group>
  );
}

function EdgeTarget({ a, b, h, onClick }: { a: { x: number; y: number }; b: { x: number; y: number }; h: number; onClick: () => void }) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ang = -Math.atan2(b.y - a.y, b.x - a.x);
  return (
    <group position={at((a.x + b.x) / 2, (a.y + b.y) / 2, h + 0.03)} rotation-y={ang}>
      <mesh material={hitMat} onClick={tap(onClick)} {...hoverProps(true)}>
        <boxGeometry args={[len * 0.7, 0.2, 0.34]} />
      </mesh>
      <Pulse>
        <mesh material={glowMat}>
          <boxGeometry args={[len * 0.55, 0.05, 0.08]} />
        </mesh>
      </Pulse>
    </group>
  );
}

// ---------------------------------------------------------------------------------------
// Camera

function fitView(hexes: Hex[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const land = hexes.filter((h) => h.terrain !== 'sea');
  for (const h of land.length ? land : hexes) {
    const c = hexCenter(h.q, h.r);
    minX = Math.min(minX, c.x - 1.2);
    maxX = Math.max(maxX, c.x + 1.2);
    minY = Math.min(minY, c.y - 1.3);
    maxY = Math.max(maxY, c.y + 1.3);
  }
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
}

const TILT = 0.68; // radians from straight down

function CameraRig({ hexes, controls, fitSignal }: { hexes: Hex[]; controls: React.RefObject<OrbitControlsImpl>; fitSignal: number }) {
  const { camera, size } = useThree();
  const fit = useMemo(() => fitView(hexes), [hexes]);
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const vfov = (cam.fov * Math.PI) / 180;
    const aspect = size.width / Math.max(1, size.height);
    cam.aspect = aspect;
    const target = new THREE.Vector3(fit.cx, 0, fit.cy);
    const place = (d: number) => {
      cam.position.set(target.x, target.y + d * Math.cos(TILT), target.z + d * Math.sin(TILT));
      cam.lookAt(target);
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
    };
    // Move back until every corner of the land, and a little height above it, is on screen.
    const pts: THREE.Vector3[] = [];
    for (const x of [fit.cx - fit.w / 2, fit.cx + fit.w / 2])
      for (const z of [fit.cy - fit.h / 2, fit.cy + fit.h / 2]) for (const y of [0, 0.5]) pts.push(new THREE.Vector3(x, y, z));
    const fits = (d: number) => {
      place(d);
      return pts.every((p) => {
        const v = p.clone().project(cam);
        return Math.abs(v.x) < 0.94 && Math.abs(v.y) < 0.92;
      });
    };
    let lo = 1, hi = 200;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    const dist = hi;
    place(dist);
    void vfov;
    const c = controls.current;
    if (c) {
      c.target.copy(target);
      c.minDistance = dist * 0.3;
      c.maxDistance = dist * 1.8;
      c.update();
    }
  }, [fit, fitSignal, size.width, size.height]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function Zoomer({ controls, zoomSignal }: { controls: React.RefObject<OrbitControlsImpl>; zoomSignal: { n: number; f: number } }) {
  const { camera } = useThree();
  useEffect(() => {
    const c = controls.current;
    if (!c || !zoomSignal.n) return;
    const off = camera.position.clone().sub(c.target);
    const len = THREE.MathUtils.clamp(off.length() / zoomSignal.f, c.minDistance, c.maxDistance);
    camera.position.copy(c.target).add(off.setLength(len));
    c.update();
  }, [zoomSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// ---------------------------------------------------------------------------------------
// The board

function Scene(props: Props & { reduceMotion: boolean }) {
  const { hexes, harbors, geo, game, scenario: scenarioProp, highlights = {}, onCorner, onEdge, onHex, onShip, reduceMotion } = props;
  const roll = game?.turn.dice ? game.turn.dice[0] + game.turn.dice[1] : null;
  const hl = {
    corners: new Set(highlights.corners ?? []),
    edges: new Set(highlights.edges ?? []),
    hexes: new Set(highlights.hexes ?? []),
    ships: new Set(highlights.ships ?? []),
  };
  const color = (id: string) => PLAYER_COLOR[game?.players.find((p) => p.id === id)?.color ?? 'white'].fill;

  // Which pieces were on the board before: only new ones drop in.
  const known = useRef<{ id: string; keys: Set<string> } | null>(null);
  if (game && known.current?.id !== game.id) known.current = null;
  const keys: string[] = [];
  const fresh = (k: string) => {
    keys.push(k);
    return !reduceMotion && !!known.current && !known.current.keys.has(k);
  };
  useEffect(() => {
    if (game) known.current = { id: game.id, keys: new Set(keys) };
  });

  const land = hexes.filter((h) => h.terrain !== 'sea');
  const items: ReactNode[] = [];

  for (const h of land) {
    const lit = roll !== null && h.number === roll && game?.phase !== 'setup';
    items.push(<Tile key={`t${h.id}`} h={h} lit={lit} target={hl.hexes.has(h.id)} onHex={onHex} />);
  }
  // Sea hexes the pirate can move to.
  for (const id of hl.hexes) {
    const h = geo.hexes[id];
    if (!h || h.terrain !== 'sea') continue;
    const c = hexCenter(h.q, h.r);
    items.push(
      <group key={`st${id}`} position={at(c.x, c.y, WATER + 0.04)}>
        <mesh material={hitMat} rotation-x={-Math.PI / 2} onClick={tap(() => onHex?.(id))} {...hoverProps(true)}>
          <circleGeometry args={[0.9, 6, Math.PI / 6]} />
        </mesh>
        <Pulse>
          <mesh rotation-x={-Math.PI / 2} material={glowMat}>
            <ringGeometry args={[0.78, 0.88, 6, 1, Math.PI / 6]} />
          </mesh>
        </Pulse>
      </group>,
    );
  }
  // Anchors in the page for the produced-card animation (cards fly from lit hexes).
  if (roll !== null && game?.phase !== 'setup')
    for (const h of land)
      if (h.number === roll) {
        const c = hexCenter(h.q, h.r);
        items.push(
          <Html key={`a${h.id}`} position={at(c.x, c.y)} center zIndexRange={[0, 0]} style={{ pointerEvents: 'none' }}>
            <div className={`hex lit ${h.terrain}`} style={{ width: 1, height: 1 }} />
          </Html>,
        );
      }

  // Harbors: two piers out to a plaque on a post.
  for (const hb of harbors) {
    const e = geo.edges[hb.edge];
    if (!e) continue;
    const sea = e.hexes.map((id) => geo.hexes[id]).find((h) => h?.terrain === 'sea');
    const sc = sea ? hexCenter(sea.q, sea.r) : { x: e.x * 1.3, y: e.y * 1.3 };
    const px = e.x + (sc.x - e.x) * 0.55, py = e.y + (sc.y - e.y) * 0.55;
    const piers = e.corners.map((cid) => {
      const c = geo.corners[cid];
      const x1 = c.x + (px - c.x) * 0.1, y1 = c.y + (py - c.y) * 0.1;
      const x2 = c.x + (px - c.x) * 0.75, y2 = c.y + (py - c.y) * 0.75;
      const len = Math.hypot(x2 - x1, y2 - y1);
      return (
        <mesh key={cid} material={M.wood} position={at((x1 + x2) / 2, (y1 + y2) / 2, 0.06)} rotation-y={-Math.atan2(y2 - y1, x2 - x1)} castShadow receiveShadow>
          <boxGeometry args={[len, 0.03, 0.08]} />
        </mesh>
      );
    });
    items.push(
      <group key={`hb${hb.edge}`}>
        {piers}
        <group position={at(px, py, 0)}>
          <mesh material={M.wood} position={[0, 0.06, 0]} castShadow>
            <cylinderGeometry args={[0.24, 0.26, 0.08, 24]} />
          </mesh>
          <mesh position={[0, 0.105, 0]} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.2, 24]} />
            <meshStandardMaterial map={harborTexture(hb.type)} roughness={0.8} />
          </mesh>
        </group>
      </group>,
    );
  }

  // Scenario pieces, shown as labels over the board.
  const sc = game?.scenario ?? scenarioProp;
  if (sc) {
    if (sc.corsair?.active)
      for (const id of sc.corsair.path) {
        const h = geo.hexes[id];
        if (!h) continue;
        const c = hexCenter(h.q, h.r);
        items.push(
          <mesh key={`fp${id}`} position={at(c.x, c.y, 0.02)} material={M.dark}>
            <sphereGeometry args={[0.05, 8, 6]} />
          </mesh>,
        );
      }
    for (const [hex, v] of Object.entries(sc.villages)) {
      const h = geo.hexes[hex];
      if (!h) continue;
      const c = hexCenter(h.q, h.r);
      items.push(
        <Html key={`v${hex}`} position={at(c.x, c.y - 0.55, TOP + 0.2)} center zIndexRange={[5, 0]}>
          <div className="b3-badge" aria-label={`Village with ${v.cloth} cloth`}>
            <Icon name="cloth" size={16} /> {v.cloth}
            {v.relations.map((pid) => (
              <i key={pid} style={{ background: color(pid) }} />
            ))}
          </div>
        </Html>,
      );
    }
    for (const [eid, item] of Object.entries(sc.seaItems)) {
      const e = geo.edges[eid];
      if (!e) continue;
      const label = item.kind === 'vp' ? 'VP token' : item.kind === 'dev' ? 'Development card' : `Harbor ${item.harbor === 'any' ? '3:1' : `2:1 ${item.harbor}`}`;
      const icon = item.kind === 'vp' ? <Icon name="star" size={18} /> : item.kind === 'dev' ? <Icon name="dev" size={18} /> : <><Icon name="anchor" size={16} />{item.harbor === 'any' ? '3:1' : <Icon name={item.harbor as IconName} size={18} />}</>;
      items.push(
        <group key={`si${eid}`} position={at(e.x, e.y, 0)}>
          <mesh material={M.wood} position={[0, 0.03, 0]} castShadow>
            <cylinderGeometry args={[0.09, 0.09, 0.14, 12]} />
          </mesh>
          <Html position={[0, 0.25, 0]} center zIndexRange={[5, 0]}>
            <div className="b3-badge" title={label} aria-label={`Floating ${label}`}>
              {icon}
            </div>
          </Html>
        </group>,
      );
    }
    const markers: [string[], string, string][] = [
      [sc.markers.wall, '🧱', 'Wall marker'],
      [sc.markers.bridge, '🌉', 'Bridge marker'],
      [sc.markers.noSetup, '✖', 'No set-up here'],
    ];
    for (const [ids, icon, label] of markers)
      for (const cid of ids) {
        const c = geo.corners[cid];
        if (!c || game?.buildings[cid]) continue;
        items.push(
          <Html key={`m${cid}`} position={at(c.x, c.y, TOP + 0.05)} center zIndexRange={[5, 0]}>
            <div className="b3-badge round" aria-label={label}>
              {icon}
            </div>
          </Html>,
        );
      }
    for (const f of sc.corsair?.fortresses ?? []) {
      if (f.captured) continue;
      const c = geo.corners[f.corner];
      if (!c) continue;
      items.push(
        <group key={`f${f.corner}`} position={at(c.x, c.y)}>
          <mesh material={M.dark} position={[0, 0.12, 0]} castShadow>
            <cylinderGeometry args={[0.12, 0.14, 0.24, 8]} />
          </mesh>
          <mesh material={playerMat(color(f.owner))} position={[0, 0.26, 0]}>
            <cylinderGeometry args={[0.13, 0.13, 0.04, 8]} />
          </mesh>
          <Html position={[0, 0.42, 0]} center zIndexRange={[5, 0]}>
            <div className="b3-badge round" aria-label={`Corsair stronghold with ${f.lairs} lairs`}>
              {f.lairs}
            </div>
          </Html>
        </group>,
      );
    }
  }

  if (game) {
    if (game.board.robberHex && geo.hexes[game.board.robberHex]) {
      const h = geo.hexes[game.board.robberHex];
      const c = hexCenter(h.q, h.r);
      const k = `robber${h.id}`;
      items.push(
        <Drop key={k} fresh={fresh(k)} position={at(c.x + 0.45, c.y - 0.05)}>
          <group scale={1.5}>
            <Robber3D />
          </group>
        </Drop>,
      );
    }
    if (game.board.pirateHex && geo.hexes[game.board.pirateHex]) {
      const h = geo.hexes[game.board.pirateHex];
      const c = hexCenter(h.q, h.r);
      const k = `pirate${h.id}`;
      items.push(
        <Drop key={k} fresh={fresh(k)} position={at(c.x, c.y, WATER)} rotation={0.4}>
          <group scale={1.5}>
            <Ship3D color="#1d1d1d" dark warship />
          </group>
        </Drop>,
      );
    }
    for (const [eid, owner] of Object.entries(game.roads)) {
      const [a, b] = geo.edges[eid].corners.map((c) => geo.corners[c]);
      const k = `r${eid}`;
      items.push(
        <Drop key={k} fresh={fresh(k)} position={at((a.x + b.x) / 2, (a.y + b.y) / 2)} rotation={-Math.atan2(b.y - a.y, b.x - a.x)}>
          <Road3D color={color(owner)} length={Math.hypot(b.x - a.x, b.y - a.y) * 0.66} />
        </Drop>,
      );
    }
    for (const [eid, sh] of Object.entries(game.ships)) {
      const e = geo.edges[eid];
      const [a, b] = e.corners.map((c) => geo.corners[c]);
      const pick = hl.ships.has(eid);
      const sel = highlights.selectedShip === eid;
      const k = `s${eid}${sh.warship ? 'w' : ''}`;
      items.push(
        <group key={`sg${eid}`}>
          <Drop fresh={fresh(k)} position={at(e.x, e.y, WATER + 0.02)} rotation={-Math.atan2(b.y - a.y, b.x - a.x)}>
            <group onClick={pick ? tap(() => onShip?.(eid)) : undefined} {...hoverProps(pick)}>
              <group scale={1.35}>
                <Ship3D color={color(sh.owner)} warship={sh.warship} />
              </group>
            </group>
          </Drop>
          {(pick || sel) && (
            <group position={at(e.x, e.y, WATER + 0.06)}>
              <Pulse scale={sel ? 1.15 : 1}>
                <mesh rotation-x={-Math.PI / 2} material={glowMat}>
                  <ringGeometry args={[0.26, 0.31, 32]} />
                </mesh>
              </Pulse>
            </group>
          )}
        </group>,
      );
    }
    for (const [cid, b] of Object.entries(game.buildings)) {
      const c = geo.corners[cid];
      const target = hl.corners.has(cid);
      const k = `b${cid}${b.type}`;
      items.push(
        <group key={`bg${cid}`}>
          <Drop key={k} fresh={fresh(k)} position={at(c.x, c.y)} rotation={hashOf(cid) % 4 * 0.3}>
            <group onClick={target ? tap(() => onCorner?.(cid)) : undefined} {...hoverProps(target)}>
              <group scale={1.55}>{b.type === 'settlement' ? <Settlement3D color={color(b.owner)} /> : <City3D color={color(b.owner)} />}</group>
            </group>
          </Drop>
          {target && (
            <group position={at(c.x, c.y, TOP + 0.01)}>
              <mesh material={hitMat} position={[0, 0.12, 0]} onClick={tap(() => onCorner?.(cid))} {...hoverProps(true)}>
                <cylinderGeometry args={[0.28, 0.28, 0.5, 10]} />
              </mesh>
              <Pulse>
                <mesh rotation-x={-Math.PI / 2} material={glowMat}>
                  <ringGeometry args={[0.28, 0.34, 32]} />
                </mesh>
              </Pulse>
            </group>
          )}
        </group>,
      );
    }
  }

  for (const eid of hl.edges) {
    const e = geo.edges[eid];
    const [a, b] = e.corners.map((c) => geo.corners[c]);
    const onLand = e.hexes.some((id) => geo.hexes[id] && geo.hexes[id].terrain !== 'sea');
    items.push(<EdgeTarget key={`te${eid}`} a={a} b={b} h={onLand ? TOP : WATER + 0.04} onClick={() => onEdge?.(eid)} />);
  }
  for (const cid of hl.corners) {
    if (game?.buildings[cid]) continue;
    const c = geo.corners[cid];
    items.push(<CornerTarget key={`tc${cid}`} x={c.x} y={c.y} onClick={() => onCorner?.(cid)} />);
  }

  return (
    <>
      <Ocean hexes={hexes} reduceMotion={reduceMotion} />
      {items}
    </>
  );
}

const staticPlayerMats = new Map<string, THREE.Material>();
function playerMat(color: string) {
  let m = staticPlayerMats.get(color);
  if (!m) staticPlayerMats.set(color, (m = new THREE.MeshStandardMaterial({ color, roughness: 0.55 })));
  return m;
}

function Lights({ hexes }: { hexes: Hex[] }) {
  const fit = useMemo(() => fitView(hexes), [hexes]);
  const ref = useRef<THREE.DirectionalLight>(null);
  const half = Math.max(fit.w, fit.h) / 2 + 1;
  useLayoutEffect(() => {
    const l = ref.current;
    if (!l) return;
    l.target.position.set(fit.cx, 0, fit.cy);
    l.target.updateMatrixWorld();
    const cam = l.shadow.camera;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = 1;
    cam.far = 60;
    cam.updateProjectionMatrix();
  }, [fit, half]);
  return (
    <>
      <hemisphereLight args={['#e6f3ff', '#6b5536', 0.85]} />
      <directionalLight
        ref={ref}
        position={[fit.cx - 7, 14, fit.cy - 9]}
        intensity={2.1}
        color="#fff1d6"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
    </>
  );
}

export default function Board3D(props: Props) {
  const reduceMotion = useStore((s) => s.reduceMotion);
  const controls = useRef<OrbitControlsImpl>(null);
  const [fitSignal, setFit] = useStateCounter();
  const [zoomSignal, setZoom] = useZoomSignal();
  useEffect(() => () => void (document.body.style.cursor = ''), []);
  return (
    <div className="board-wrap board-3d">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 38, near: 0.1, far: 200 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        frameloop={reduceMotion ? 'demand' : 'always'}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
        }}
      >
        <color attach="background" args={['#8fbfdb']} />
        <Suspense fallback={null}>
          <Lights hexes={props.hexes} />
          <Scene {...props} reduceMotion={reduceMotion} />
        </Suspense>
        <OrbitControls
          ref={controls}
          makeDefault
          enableDamping={!reduceMotion}
          dampingFactor={0.12}
          minPolarAngle={0.05}
          maxPolarAngle={1.15}
          screenSpacePanning={false}
          rotateSpeed={0.6}
          zoomSpeed={0.8}
          touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
        />
        <CameraRig hexes={props.hexes} controls={controls} fitSignal={fitSignal} />
        <Zoomer controls={controls} zoomSignal={zoomSignal} />
      </Canvas>
      {props.interactive && (
        <div className="zoom-controls">
          <button aria-label="Zoom in" onClick={() => setZoom(1.25)}>
            +
          </button>
          <button aria-label="Zoom out" onClick={() => setZoom(1 / 1.25)}>
            −
          </button>
          <button aria-label="Fit board" onClick={setFit}>
            ⤢
          </button>
        </div>
      )}
    </div>
  );
}

function useStateCounter(): [number, () => void] {
  const [n, setN] = useState(0);
  return [n, () => setN((x) => x + 1)];
}
function useZoomSignal(): [{ n: number; f: number }, (f: number) => void] {
  const [s, set] = useState({ n: 0, f: 1 });
  return [s, (f) => set((p) => ({ n: p.n + 1, f }))];
}
