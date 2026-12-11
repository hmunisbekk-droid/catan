// Renders each icon model to a transparent image and leaves the results on
// window.__icons, for scripts/render-icons.mjs to save. Not part of the game build.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ICON_NAMES, VIEW, buildIcon } from './models';

const SIZE = 192;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(SIZE * 2, SIZE * 2);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const pmrem = new THREE.PMREMGenerator(renderer);
const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const out: Record<string, string> = {};
for (const name of ICON_NAMES) {
  const scene = new THREE.Scene();
  scene.environment = env;
  const obj = buildIcon(name);
  scene.add(obj);

  const box = new THREE.Box3().setFromObject(obj);
  const sphere = box.getBoundingSphere(new THREE.Sphere());

  const key = new THREE.DirectionalLight('#fff4e0', 2.2);
  key.position.set(sphere.center.x - 1.2, sphere.center.y + 6, sphere.center.z + 1.6);
  key.target.position.copy(sphere.center);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -sphere.radius * 2;
  sc.right = sc.top = sphere.radius * 2;
  key.shadow.bias = -0.0005;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#cfe2ff', 1.0);
  rim.position.set(sphere.center.x + 3, sphere.center.y + 2, sphere.center.z - 3);
  scene.add(rim, new THREE.HemisphereLight('#ffffff', '#6b5536', 0.6));

  // A soft contact shadow under the object.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.ShadowMaterial({ opacity: 0.28 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = box.min.y;
  ground.receiveShadow = true;
  scene.add(ground);

  const cam = new THREE.PerspectiveCamera(26, 1, 0.01, 100);
  const dir = new THREE.Vector3(...(VIEW[name] ?? [0.75, 0.75, 1])).normalize();
  const dist = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(13))) * 0.9;
  cam.position.copy(sphere.center).addScaledVector(dir, dist);
  cam.lookAt(sphere.center);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, cam);

  // Trim to the object and scale into a square with a small margin.
  const src = renderer.domElement;
  const tmp = document.createElement('canvas');
  tmp.width = src.width;
  tmp.height = src.height;
  const tg = tmp.getContext('2d')!;
  tg.drawImage(src, 0, 0);
  const px = tg.getImageData(0, 0, tmp.width, tmp.height).data;
  let x0 = tmp.width, y0 = tmp.height, x1 = 0, y1 = 0;
  for (let y = 0; y < tmp.height; y++)
    for (let x = 0; x < tmp.width; x++)
      if (px[(y * tmp.width + x) * 4 + 3] > 24) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
  const side = Math.max(x1 - x0, y1 - y0) * 1.06;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const fin = document.createElement('canvas');
  fin.width = fin.height = SIZE;
  fin.getContext('2d')!.drawImage(tmp, cx - side / 2, cy - side / 2, side, side, 0, 0, SIZE, SIZE);
  out[name] = fin.toDataURL('image/webp', 0.9);
}
(window as unknown as { __icons: Record<string, string> }).__icons = out;
