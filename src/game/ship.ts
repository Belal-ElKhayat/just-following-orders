import * as THREE from 'three';
import { attachModel } from './models';
import { CANNONS, CANNON_PIVOT_HEIGHT, SHIP, type CannonKey, type EnemyKind } from './types';

type Std = THREE.MeshStandardMaterial;

export interface CannonRig {
  mount: THREE.Group;
  pivot: THREE.Group;
  baseYaw: number;
}

export interface PlayerShipRig {
  group: THREE.Group;
  sail: THREE.Mesh;
  sailMat: Std;
  helmWheel: THREE.Group;
  hatch: {
    lid: THREE.Group;
    bars: THREE.Group;
    glowMat: THREE.MeshBasicMaterial;
    light: THREE.PointLight;
  };
  cannons: Record<CannonKey, CannonRig>;
  captain: THREE.Group;
  captainLantern: THREE.PointLight;
  keg: {
    group: THREE.Group;
    bandMat: Std;
    light: THREE.PointLight;
    fuseMat: Std;
  };
  smokeAnchor: THREE.Object3D;
}

export interface EnemyShipRig {
  group: THREE.Group;
  kind: EnemyKind;
  fuse: Record<'port' | 'starboard', THREE.Group>;
  fuseMat: Record<'port' | 'starboard', THREE.MeshBasicMaterial>;
  lanternLight: THREE.PointLight;
  lanternGlow: THREE.Sprite;
  lanternGlowMat: THREE.SpriteMaterial;
  sailMats: Std[];
}

export interface FloatPropRig {
  group: THREE.Group;
  glowMat?: THREE.MeshBasicMaterial;
  light?: THREE.PointLight;
  glint?: THREE.Sprite;
  glintMat?: THREE.SpriteMaterial;
}

let glintTexture: THREE.CanvasTexture | null = null;

/** A soft four-point sparkle drawn in code, shared by the floating collectibles. */
function getGlintTexture() {
  if (glintTexture) return glintTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const c = size / 2;
    const glow = ctx.createRadialGradient(c, c, 0, c, c, c * 0.62);
    glow.addColorStop(0, 'rgba(255,255,255,1)');
    glow.addColorStop(0.18, 'rgba(255,255,255,0.72)');
    glow.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    const ray = (len: number, halfW: number, angle: number) => {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.quadraticCurveTo(halfW, -halfW, len, 0);
      ctx.quadraticCurveTo(halfW, halfW, 0, len);
      ctx.quadraticCurveTo(-halfW, halfW, -len, 0);
      ctx.quadraticCurveTo(-halfW, -halfW, 0, -len);
      ctx.fill();
      ctx.restore();
    };
    ray(c * 0.96, c * 0.085, 0);
    ray(c * 0.6, c * 0.07, Math.PI / 4);
  }
  glintTexture = new THREE.CanvasTexture(canvas);
  glintTexture.colorSpace = THREE.SRGBColorSpace;
  return glintTexture;
}

function addGlint(group: THREE.Group, color: string, size: number, y: number) {
  const glintMat = new THREE.SpriteMaterial({
    map: getGlintTexture(),
    color,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const glint = new THREE.Sprite(glintMat);
  glint.position.set(0, y, 0);
  glint.scale.setScalar(size);
  group.add(glint);
  return { glint, glintMat };
}

export function standard(color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}): Std {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.84, metalness: 0.02, ...extra });
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  cast = true,
  receive = true,
) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  parent.add(mesh);
  return mesh;
}

function box(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  cast = true,
  receive = true,
) {
  return addMesh(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz, cast, receive);
}

function cyl(
  parent: THREE.Object3D,
  rTop: number,
  rBottom: number,
  h: number,
  segments: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
) {
  return addMesh(parent, new THREE.CylinderGeometry(rTop, rBottom, h, segments), mat, x, y, z, rx, ry, rz);
}

function limb(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, radius: number, mat: THREE.Material, segments = 5) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.86, radius, len, segments), mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

interface HullStation {
  z: number;
  hw: number;
  top: number;
  keel: number;
}

function buildHullMesh(stations: HullStation[], mat: THREE.Material) {
  const verts: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i];
    const b = stations[i + 1];
    for (const sign of [-1, 1]) {
      const topA = [sign * a.hw, a.top, a.z];
      const topB = [sign * b.hw, b.top, b.z];
      const bulgeA = [sign * a.hw * 0.9, -0.45, a.z];
      const bulgeB = [sign * b.hw * 0.9, -0.45, b.z];
      const lowA = [sign * a.hw * 0.42, a.keel, a.z];
      const lowB = [sign * b.hw * 0.42, b.keel, b.z];
      tri(topA, topB, bulgeB);
      tri(topA, bulgeB, bulgeA);
      tri(bulgeA, bulgeB, lowB);
      tri(bulgeA, lowB, lowA);
    }
  }
  // Transom plate.
  const a = stations[0];
  const tl = [-a.hw, a.top, a.z];
  const tr = [a.hw, a.top, a.z];
  const bl = [-a.hw * 0.42, a.keel, a.z];
  const br = [a.hw * 0.42, a.keel, a.z];
  tri(tl, tr, br);
  tri(tl, br, bl);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeSail(width: number, height: number, bulge: number, color: string, segX = 5, segY = 4) {
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const u = x / width + 0.5;
    const v = y / height + 0.5;
    const billow = Math.sin(u * Math.PI) * Math.pow(Math.max(0, Math.sin(v * Math.PI)), 0.62) * bulge;
    const pinch = 0.86 + 0.14 * Math.sin(v * Math.PI);
    pos.setX(i, x * pinch);
    pos.setZ(i, billow + Math.sin(v * Math.PI) * 0.1);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  const mat = standard(color, { side: THREE.DoubleSide, roughness: 0.96 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, mat };
}

function buildCaptain() {
  const group = new THREE.Group();
  const coat = standard('#1a2433');
  const coatLight = standard('#29384c');
  const leather = standard('#2a1a12');
  const skin = standard('#c68b62');
  const hatMat = standard('#11151d');
  const brass = standard('#d6a13f', { metalness: 0.65, roughness: 0.35 });
  const grey = standard('#d1cdc3');
  const dark = standard('#0b0e13');

  // Legs and boots.
  for (const s of [-1, 1]) {
    box(group, 0.2, 0.5, 0.22, dark, s * 0.15, 0.27, 0);
    box(group, 0.24, 0.2, 0.36, leather, s * 0.15, 0.1, 0.06);
  }
  // Long coat body.
  cyl(group, 0.34, 0.52, 1.12, 7, coat, 0, 1.02, 0);
  // Long coat tails.
  box(group, 0.28, 0.74, 0.1, coatLight, -0.19, 0.62, -0.32, 0.18, 0, 0.05);
  box(group, 0.28, 0.74, 0.1, coatLight, 0.19, 0.62, -0.32, 0.18, 0, -0.05);
  // Belt and buckle.
  cyl(group, 0.365, 0.38, 0.11, 7, leather, 0, 1.02, 0);
  box(group, 0.16, 0.14, 0.06, brass, 0, 1.02, 0.365);
  // Lapels.
  box(group, 0.1, 0.55, 0.04, coatLight, -0.13, 1.42, 0.3, -0.06, 0, 0.26);
  box(group, 0.1, 0.55, 0.04, coatLight, 0.13, 1.42, 0.3, -0.06, 0, -0.26);
  // Buttons.
  for (let i = 0; i < 4; i++) {
    addMesh(group, new THREE.IcosahedronGeometry(0.032, 0), brass, 0, 1.3 - i * 0.17, 0.345 + i * 0.008);
  }
  // Shoulders, neck, head.
  box(group, 0.84, 0.2, 0.42, coat, 0, 1.56, 0);
  cyl(group, 0.1, 0.12, 0.14, 6, skin, 0, 1.68, 0);
  addMesh(group, new THREE.IcosahedronGeometry(0.215, 1), skin, 0, 1.88, 0.02);
  // Eyes, nose, beard.
  addMesh(group, new THREE.IcosahedronGeometry(0.026, 0), dark, -0.075, 1.92, 0.21);
  addMesh(group, new THREE.IcosahedronGeometry(0.026, 0), dark, 0.075, 1.92, 0.21);
  addMesh(group, new THREE.ConeGeometry(0.045, 0.12, 4), skin, 0, 1.87, 0.235, Math.PI / 2, 0, 0);
  addMesh(group, new THREE.ConeGeometry(0.18, 0.3, 5), grey, 0, 1.73, 0.12, Math.PI, 0, 0);
  // Tricorn hat.
  const brim = addMesh(group, new THREE.CylinderGeometry(0.55, 0.52, 0.06, 3), hatMat, 0, 2.06, 0, 0, Math.PI / 6, 0);
  brim.scale.z = 1.18;
  cyl(group, 0.26, 0.31, 0.26, 6, hatMat, 0, 2.2, 0);
  cyl(group, 0.305, 0.32, 0.055, 6, brass, 0, 2.1, 0);
  addMesh(group, new THREE.ConeGeometry(0.07, 0.42, 4), standard('#b23a32'), -0.34, 2.22, -0.05, 0.35, 0, 0.75);
  // Left arm, resting at side.
  limb(group, new THREE.Vector3(-0.45, 1.54, 0.0), new THREE.Vector3(-0.55, 1.16, 0.08), 0.105, coat);
  limb(group, new THREE.Vector3(-0.55, 1.16, 0.08), new THREE.Vector3(-0.47, 0.95, 0.3), 0.09, coatLight);
  addMesh(group, new THREE.IcosahedronGeometry(0.095, 0), skin, -0.46, 0.92, 0.33);
  // Right arm, holding the lantern out toward the deck.
  limb(group, new THREE.Vector3(0.45, 1.54, 0.0), new THREE.Vector3(0.64, 1.28, 0.22), 0.105, coat);
  limb(group, new THREE.Vector3(0.64, 1.28, 0.22), new THREE.Vector3(0.64, 1.25, 0.63), 0.09, coatLight);
  addMesh(group, new THREE.IcosahedronGeometry(0.095, 0), skin, 0.64, 1.22, 0.66);

  // Brass lantern.
  const lantern = new THREE.Group();
  lantern.position.set(0.64, 0.96, 0.7);
  addMesh(lantern, new THREE.CylinderGeometry(0.018, 0.018, 0.32, 4), brass, 0, 0.25, 0);
  addMesh(lantern, new THREE.TorusGeometry(0.075, 0.02, 5, 8), brass, 0, 0.39, 0, Math.PI / 2, 0, 0);
  cyl(lantern, 0.08, 0.15, 0.09, 6, brass, 0, 0.06, 0);
  cyl(lantern, 0.15, 0.1, 0.07, 6, brass, 0, -0.3, 0);
  const coreMat = standard('#ffc36b', { emissive: '#ffae3d', emissiveIntensity: 3.4, roughness: 0.3 });
  cyl(lantern, 0.11, 0.14, 0.3, 6, coreMat, 0, -0.11, 0);
  for (const [px, pz] of [
    [-0.13, -0.07],
    [0.13, -0.07],
    [-0.13, 0.07],
    [0.13, 0.07],
  ]) {
    box(lantern, 0.025, 0.32, 0.025, brass, px, -0.11, pz, 0, 0, 0, false);
  }
  group.add(lantern);
  const light = new THREE.PointLight('#ffb347', 22, 12, 2);
  light.position.set(0.64, 0.86, 0.72);
  group.add(light);

  return { group, light, coreMat };
}

function buildWheel() {
  const wheel = new THREE.Group();
  const wood = standard('#6d4125');
  const light = standard('#b07a45');
  const brass = standard('#d6a13f', { metalness: 0.6, roughness: 0.35 });
  addMesh(wheel, new THREE.TorusGeometry(0.54, 0.062, 6, 10), wood);
  addMesh(wheel, new THREE.TorusGeometry(0.36, 0.036, 5, 10), light, 0, 0, 0.015);
  for (let i = 0; i < 4; i++) {
    const spoke = addMesh(wheel, new THREE.CylinderGeometry(0.036, 0.046, 1.3, 5), light, 0, 0, 0, 0, 0, (i * Math.PI) / 4);
    spoke.castShadow = true;
    void spoke;
  }
  cyl(wheel, 0.13, 0.13, 0.18, 8, brass, 0, 0, 0, Math.PI / 2, 0, 0);
  addMesh(wheel, new THREE.ConeGeometry(0.055, 0.2, 5), brass, 0, 0, 0.18, Math.PI / 2, 0, 0);
  return wheel;
}

export function buildPlayerShip(): PlayerShipRig {
  const group = new THREE.Group();
  group.name = 'player-brigantine';
  group.rotation.order = 'YXZ';

  const woodDark = standard('#3d2417');
  const wood = standard('#6d4225');
  const woodLight = standard('#9a6739');
  const plankA = standard('#966238');
  const plankB = standard('#83532e');
  const plankC = standard('#a06c3d');
  const iron = standard('#1b222c', { metalness: 0.45, roughness: 0.55 });
  const brass = standard('#d6a13f', { metalness: 0.62, roughness: 0.36 });
  const rope = standard('#c7ab78', { roughness: 1 });
  const redPaint = standard('#8e2e2b');
  const sailColor = '#f0dfc1';

  // Hull.
  const hullMat = standard('#4f3120', { side: THREE.DoubleSide, roughness: 0.92 });
  const hull = buildHullMesh(
    [
      { z: -9.1, hw: 2.95, top: 1.95, keel: -1.55 },
      { z: -7.2, hw: 3.62, top: 0.53, keel: -2.05 },
      { z: -2.5, hw: 3.78, top: 0.53, keel: -2.25 },
      { z: 2.5, hw: 3.72, top: 0.57, keel: -2.2 },
      { z: 5.6, hw: 3.25, top: 0.72, keel: -1.9 },
      { z: 8.2, hw: 1.85, top: 0.99, keel: -1.15 },
      { z: 9.75, hw: 0.12, top: 1.5, keel: 0.15 },
    ],
    hullMat,
  );
  group.add(hull);

  // Stern transom and trim.
  box(group, 5.75, 2.9, 0.28, woodDark, 0, 0.55, -9.08);
  for (let i = 0; i < 3; i++) box(group, 5.95, 0.13, 0.16, woodLight, 0, 0.15 + i * 0.72, -9.24);
  for (const s of [-1, 1]) {
    box(group, 0.22, 0.32, 13.0, woodDark, s * 3.48, 0.38, -0.6, 0, 0, 0);
    box(group, 0.12, 0.15, 13.0, redPaint, s * 3.62, 0.64, -0.6);
  }

  // Main deck base + planked top.
  box(group, 7.12, 0.36, 15.65, woodDark, 0, 0.42, -1.3);
  for (let i = 0; i < 14; i++) {
    const x = -3.25 + i * 0.5;
    const mat = i % 3 === 0 ? plankC : i % 2 === 0 ? plankA : plankB;
    box(group, 0.47, 0.06, 15.36, mat, x, 0.63, -1.3, 0, 0, 0, false, true);
  }
  // Bow deck.
  box(group, 5.0, 0.36, 2.65, woodDark, 0, 0.5, 7.1);
  for (let i = 0; i < 10; i++) {
    box(group, 0.45, 0.055, 2.5, i % 2 ? plankA : plankC, -2.25 + i * 0.5, 0.705, 7.12, 0, 0, 0, false, true);
  }
  box(group, 2.5, 0.32, 1.45, woodDark, 0, 0.63, 8.95);

  // Side gunwales and rails.
  for (const s of [-1, 1]) {
    box(group, 0.22, 0.54, 12.35, wood, s * 3.38, SHIP.deckY + 0.27, -0.33);
    box(group, 0.3, 0.1, 12.55, woodLight, s * 3.38, SHIP.deckY + 0.91, -0.33);
    for (let z = -6.15; z <= 5.85; z += 1.5) {
      box(group, 0.2, 0.36, 0.2, woodDark, s * 3.38, SHIP.deckY + 0.72, z);
    }
    // Angled bow rails.
    const dx = s * (1.85 - 3.38);
    const dz = 2.3;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    box(group, 0.22, 0.52, len, wood, s * 2.615, SHIP.deckY + 0.26, 7.1, 0, yaw, 0);
    box(group, 0.3, 0.1, len + 0.08, woodLight, s * 2.615, SHIP.deckY + 0.91, 7.1, 0, yaw, 0);
    for (const t of [0.28, 0.58, 0.84]) {
      box(group, 0.2, 0.36, 0.2, woodDark, s * (3.38 + dx * t), SHIP.deckY + 0.72, 5.95 + dz * t, 0, yaw, 0);
    }
  }
  box(group, 3.7, 0.52, 0.22, wood, 0, SHIP.deckY + 0.26, 8.25);
  box(group, 3.9, 0.1, 0.3, woodLight, 0, SHIP.deckY + 0.91, 8.25);
  // Bowsprit.
  limb(group, new THREE.Vector3(0, SHIP.deckY + 0.78, 9.15), new THREE.Vector3(0, SHIP.deckY + 2.35, 13.5), 0.13, wood);
  limb(group, new THREE.Vector3(0, SHIP.deckY + 0.6, 8.35), new THREE.Vector3(0, SHIP.deckY + 1.45, 11.9), 0.075, woodDark);

  // Quarterdeck.
  box(group, 7.16, 1.58, 2.38, woodDark, 0, SHIP.deckY + 0.79, -7.82);
  for (let i = 0; i < 10; i++) {
    box(group, 0.67, 0.06, 2.28, i % 2 ? plankA : plankC, -3.0 + i * 0.667, SHIP.quarterY + 0.03, -7.82, 0, 0, 0, false, true);
  }
  box(group, 7.28, 0.1, 0.2, woodLight, 0, SHIP.quarterY - 0.04, SHIP.quarterFrontZ + 0.06);
  for (const s of [-1, 1]) {
    box(group, 0.2, 0.84, 2.3, wood, s * 3.43, SHIP.quarterY + 0.42, -7.8);
    box(group, 0.28, 0.1, 2.36, woodLight, s * 3.43, SHIP.quarterY + 0.88, -7.8);
    for (let z = -8.8; z <= -6.85; z += 0.65) {
      box(group, 0.2, 0.24, 0.17, woodDark, s * 3.43, SHIP.quarterY + 0.72, z);
    }
    box(group, 2.35, 0.84, 0.2, wood, s * 2.36, SHIP.quarterY + 0.42, SHIP.quarterFrontZ - 0.03);
    box(group, 2.4, 0.1, 0.28, woodLight, s * 2.36, SHIP.quarterY + 0.88, SHIP.quarterFrontZ - 0.03);
    for (let x = 1.35; x <= 3.35; x += 0.65) {
      box(group, 0.17, 0.24, 0.2, woodDark, s * x, SHIP.quarterY + 0.72, SHIP.quarterFrontZ - 0.03);
    }
  }
  box(group, 7.28, 0.84, 0.2, wood, 0, SHIP.quarterY + 0.42, -8.96);
  box(group, 7.36, 0.1, 0.28, woodLight, 0, SHIP.quarterY + 0.88, -8.96);

  // Wheel, pedestal, and the wheelhouse behind the Captain.
  box(group, 0.26, 1.25, 0.25, woodDark, 0, SHIP.quarterY + 0.2, -6.78);
  box(group, 0.62, 0.2, 0.42, wood, 0, SHIP.quarterY + 0.08, -6.8);
  const helmWheel = buildWheel();
  helmWheel.position.set(0, SHIP.wheelY, SHIP.wheelZ);
  group.add(helmWheel);

  box(group, 2.55, 1.3, 1.05, woodDark, 0, SHIP.quarterY + 0.65, -8.48);
  box(group, 2.85, 0.13, 1.3, wood, 0, SHIP.quarterY + 1.35, -8.48);
  for (let i = 0; i < 6; i++) {
    box(group, 0.04, 1.2, 0.04, woodLight, -1.25 + i * 0.5, SHIP.quarterY + 0.65, -7.94);
  }
  const windowMat = standard('#ffc36b', { emissive: '#ffae3d', emissiveIntensity: 1.8, roughness: 0.4 });
  box(group, 0.62, 0.42, 0.06, windowMat, 0, SHIP.quarterY + 0.88, -7.925, 0, 0, 0, false);
  box(group, 0.06, 0.42, 0.08, woodDark, 0, SHIP.quarterY + 0.88, -7.9, 0, 0, 0, false);
  box(group, 0.62, 0.06, 0.08, woodDark, 0, SHIP.quarterY + 0.88, -7.9, 0, 0, 0, false);
  // Side quarter lanterns on posts.
  for (const s of [-1, 1]) {
    cyl(group, 0.035, 0.045, 1.9, 5, woodDark, s * 3.05, SHIP.quarterY + 0.95, -8.72);
    addMesh(group, new THREE.IcosahedronGeometry(0.13, 0), windowMat, s * 3.05, SHIP.quarterY + 1.98, -8.72, 0, 0, 0, false);
    box(group, 0.25, 0.06, 0.25, brass, s * 3.05, SHIP.quarterY + 2.14, -8.72);
    addMesh(group, new THREE.ConeGeometry(0.19, 0.14, 4), brass, s * 3.05, SHIP.quarterY + 2.24, -8.72, 0, Math.PI / 4, 0);
  }

  // Captain.
  const captainRig = buildCaptain();
  const captain = captainRig.group;
  captain.position.set(SHIP.captain.x, SHIP.quarterY, SHIP.captain.z);
  group.add(captain);

  // Powder keg beside the wheelhouse.
  const kegGroup = new THREE.Group();
  kegGroup.position.set(SHIP.keg.x, SHIP.quarterY, SHIP.keg.z);
  const kegBody = standard('#8b5a37');
  const bandMat = standard('#e5362f', { emissive: '#ff2412', emissiveIntensity: 0.22, roughness: 0.38, metalness: 0.25 });
  const kegVisual = new THREE.Group();
  kegGroup.add(kegVisual);
  cyl(kegVisual, 0.38, 0.42, 1.25, 8, kegBody, 0, 0.63, 0);
  cyl(kegVisual, 0.3, 0.34, 0.09, 8, woodDark, 0, 1.28, 0);
  for (const y of [0.22, 0.63, 1.04]) {
    cyl(kegGroup, 0.432 - Math.abs(y - 0.63) * 0.03, 0.445 - Math.abs(y - 0.63) * 0.03, 0.11, 8, bandMat, 0, y, 0);
  }
  attachModel(kegGroup, 'barrel.glb', { height: 1.24, rotateY: Math.PI * 0.25 }, (model) => {
    // Narrow the barrel so the glowing red warning bands sit snug around it.
    model.scale.x *= 0.62;
    model.scale.z *= 0.62;
    kegVisual.visible = false;
  });
  const fuseMat = standard('#2b2219', { emissive: '#ff5a1f', emissiveIntensity: 0 });
  cyl(kegGroup, 0.035, 0.045, 0.32, 4, fuseMat, 0.08, 1.45, 0.02, 0.22, 0, -0.25);
  addMesh(kegGroup, new THREE.IcosahedronGeometry(0.07, 0), fuseMat, 0.145, 1.6, 0.02, 0, 0, 0, false);
  const kegLight = new THREE.PointLight('#ff2b1a', 0, 9, 2);
  kegLight.position.set(0, 1.7, 0);
  kegGroup.add(kegLight);
  group.add(kegGroup);

  // Cargo hatch, center deck. Locked with iron bars; glows in Act 3.
  const hatchGroup = new THREE.Group();
  hatchGroup.position.set(SHIP.hatch.x, SHIP.deckY, SHIP.hatch.z);
  const hatchW = 2.15;
  const hatchD = 1.55;
  box(hatchGroup, hatchW + 0.3, 0.12, 0.17, woodLight, 0, 0.075, hatchD / 2 + 0.08);
  box(hatchGroup, hatchW + 0.3, 0.12, 0.17, woodLight, 0, 0.075, -hatchD / 2 - 0.08);
  box(hatchGroup, 0.17, 0.12, hatchD + 0.25, woodLight, hatchW / 2 + 0.07, 0.075, 0);
  box(hatchGroup, 0.17, 0.12, hatchD + 0.25, woodLight, -hatchW / 2 - 0.07, 0.075, 0);
  const glowMat = new THREE.MeshBasicMaterial({
    color: '#ffd37a',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  box(hatchGroup, hatchW + 0.04, 0.035, hatchD + 0.04, glowMat, 0, 0.1, 0, 0, 0, 0, false, false);
  const lid = new THREE.Group();
  box(lid, hatchW - 0.22, 0.12, hatchD - 0.2, woodDark, 0, 0.0, 0);
  for (const z of [-0.34, 0, 0.34]) {
    box(lid, hatchW - 0.26, 0.045, 0.34, plankA, 0, 0.075, z, 0, 0, 0, false, true);
  }
  box(lid, hatchW - 0.24, 0.08, 0.09, iron, 0, 0.11, -hatchD / 2 + 0.12);
  lid.position.y = 0.16;
  hatchGroup.add(lid);
  const bars = new THREE.Group();
  bars.position.y = 0.13;
  for (const z of [-0.46, 0, 0.46]) {
    box(bars, hatchW + 0.16, 0.075, 0.115, iron, 0, 0, z);
    addMesh(bars, new THREE.IcosahedronGeometry(0.085, 0), brass, -hatchW / 2 - 0.09, 0.01, z);
    addMesh(bars, new THREE.IcosahedronGeometry(0.085, 0), brass, hatchW / 2 + 0.09, 0.01, z);
  }
  for (const x of [-0.5, 0.5]) {
    box(bars, 0.11, 0.06, hatchD + 0.08, iron, x, 0.055, 0);
  }
  hatchGroup.add(bars);
  // Padlock.
  box(bars, 0.28, 0.3, 0.14, brass, 0, 0.12, hatchD / 2 + 0.03);
  addMesh(bars, new THREE.TorusGeometry(0.115, 0.034, 5, 8, Math.PI), brass, 0, 0.24, hatchD / 2 + 0.03, 0, 0, 0);
  const hatchLight = new THREE.PointLight('#ffd27a', 0, 7, 2);
  hatchLight.position.set(0, 1.3, 0);
  hatchGroup.add(hatchLight);
  group.add(hatchGroup);

  // Mast, yardarm, sail, rigging.
  const mastZ = SHIP.mast.z;
  cyl(group, 0.19, 0.3, 11.3, 7, wood, 0, SHIP.deckY + 5.65, mastZ);
  cyl(group, 0.41, 0.52, 0.4, 7, woodDark, 0, SHIP.deckY + 0.2, mastZ);
  cyl(group, 0.26, 0.26, 0.25, 7, brass, 0, SHIP.deckY + 2.3, mastZ);
  const yardY = SHIP.deckY + 10.0;
  addMesh(group, new THREE.CylinderGeometry(0.1, 0.14, 8.3, 6), wood, 0, yardY, mastZ + 0.36, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]) {
    addMesh(group, new THREE.IcosahedronGeometry(0.16, 0), brass, s * 4.15, yardY, mastZ + 0.36);
    limb(group, new THREE.Vector3(s * 4.05, yardY - 0.1, mastZ + 0.36), new THREE.Vector3(s * 3.95, SHIP.deckY + 11.15, mastZ), 0.022, rope);
    limb(group, new THREE.Vector3(s * 4.05, yardY - 0.1, mastZ + 0.36), new THREE.Vector3(s * 3.25, SHIP.deckY + 0.95, 5.4), 0.02, rope);
    limb(group, new THREE.Vector3(s * 3.2, SHIP.deckY + 0.95, 5.4), new THREE.Vector3(s * 3.25, SHIP.deckY + 0.95, -6.3), 0.018, rope);
    limb(group, new THREE.Vector3(s * 3.95, SHIP.deckY + 11.1, mastZ), new THREE.Vector3(0, SHIP.deckY + 1.0, 8.0), 0.019, rope);
  }
  limb(group, new THREE.Vector3(0, yardY, mastZ + 0.36), new THREE.Vector3(0, SHIP.deckY + 2.2, 12.9), 0.02, rope);
  limb(group, new THREE.Vector3(0, SHIP.deckY + 11.35, mastZ), new THREE.Vector3(0, SHIP.quarterY + 1.2, -8.9), 0.018, rope);
  const sailBuilt = makeSail(6.9, 5.25, 0.96, sailColor, 6, 4);
  sailBuilt.mesh.position.set(0, yardY - 2.8, mastZ + 0.3);
  group.add(sailBuilt.mesh);
  for (const y of [yardY - 1.35, yardY - 2.8, yardY - 4.2]) {
    box(group, 6.05, 0.055, 0.065, standard('#8c5a31'), 0, y, mastZ + 0.96, 0, 0, 0);
  }
  // Pennant at the masthead.
  const pennant = addMesh(group, new THREE.ConeGeometry(0.25, 1.2, 3), redPaint, 0.62, SHIP.deckY + 11.33, mastZ, 0, 0, -Math.PI / 2);
  pennant.scale.z = 0.2;

  // A crew-less ship's bell by the wheelhouse, purely decorative.
  addMesh(group, new THREE.ConeGeometry(0.16, 0.26, 6), brass, 1.95, SHIP.quarterY + 1.42, -6.95);

  // Low cargo props by the rails: real low-poly models with procedural fallback.
  const propCrateGroup = new THREE.Group();
  propCrateGroup.position.set(2.25, SHIP.deckY, 4.75);
  const propCrateFallback = new THREE.Group();
  box(propCrateFallback, 0.72, 0.56, 0.72, wood, 0, 0.28, 0);
  box(propCrateFallback, 0.78, 0.08, 0.78, woodLight, 0, 0.56, 0);
  propCrateGroup.add(propCrateFallback);
  group.add(propCrateGroup);
  attachModel(propCrateGroup, 'crate.glb', { width: 0.78, rotateY: 0.3 }, () => {
    propCrateFallback.visible = false;
  });
  const propBarrelGroup = new THREE.Group();
  propBarrelGroup.position.set(-2.25, SHIP.deckY, 4.4);
  const propBarrelFallback = new THREE.Group();
  cyl(propBarrelFallback, 0.3, 0.34, 0.86, 8, wood, 0, 0.43, 0);
  cyl(propBarrelFallback, 0.33, 0.35, 0.08, 8, iron, 0, 0.22, 0);
  cyl(propBarrelFallback, 0.32, 0.33, 0.08, 8, iron, 0, 0.64, 0);
  propBarrelGroup.add(propBarrelFallback);
  group.add(propBarrelGroup);
  attachModel(propBarrelGroup, 'barrel.glb', { height: 0.88, rotateY: 0.4 }, () => {
    propBarrelFallback.visible = false;
  });

  // Cannons: port, starboard, and bow swivel.
  const cannons = {} as Record<CannonKey, CannonRig>;
  (Object.keys(CANNONS) as CannonKey[]).forEach((key) => {
    const def = CANNONS[key];
    const mount = new THREE.Group();
    mount.position.set(def.x, def.mountY, def.z);
    mount.rotation.y = def.baseYaw;

    // Carriage aligned to the rail.
    for (const s of [-1, 1]) {
      box(mount, 0.14, 0.44, 1.28, wood, s * 0.34, 0.35, 0.02);
      box(mount, 0.2, 0.16, 0.28, woodDark, s * 0.4, 0.1, 0.05);
      addMesh(mount, new THREE.CylinderGeometry(0.28, 0.28, 0.16, 8), woodDark, s * 0.52, 0.3, 0.1, 0, 0, Math.PI / 2);
      addMesh(mount, new THREE.CylinderGeometry(0.1, 0.1, 0.2, 6), brass, s * 0.52, 0.3, 0.1, 0, 0, Math.PI / 2);
    }
    box(mount, 0.78, 0.12, 0.26, woodDark, 0, 0.57, -0.1);
    box(mount, 0.86, 0.09, 1.2, woodDark, 0, 0.13, 0.02);

    const pivot = new THREE.Group();
    pivot.position.set(0, CANNON_PIVOT_HEIGHT, 0.05);
    const barrelMat = standard('#222a34', { metalness: 0.6, roughness: 0.38 });
    addMesh(pivot, new THREE.CylinderGeometry(0.17, 0.25, 2.2, 8), barrelMat, 0, 0, 0.74, Math.PI / 2, 0, 0);
    addMesh(pivot, new THREE.CylinderGeometry(0.265, 0.265, 0.2, 8), barrelMat, 0, 0, 1.8, Math.PI / 2, 0, 0);
    addMesh(pivot, new THREE.CylinderGeometry(0.2, 0.2, 0.12, 8), brass, 0, 0, 1.62, Math.PI / 2, 0, 0);
    addMesh(pivot, new THREE.IcosahedronGeometry(0.27, 1), barrelMat, 0, 0, -0.36);
    addMesh(pivot, new THREE.IcosahedronGeometry(0.07, 0), barrelMat, 0, 0.26, -0.44);
    // Trunnions.
    addMesh(mount, new THREE.CylinderGeometry(0.075, 0.075, 0.95, 6), iron, 0, CANNON_PIVOT_HEIGHT, 0.05, 0, 0, Math.PI / 2);
    mount.add(pivot);
    group.add(mount);
    cannons[key] = { mount, pivot, baseYaw: def.baseYaw };
  });

  // Bow cleat and little coiled rope for deck detail.
  addMesh(group, new THREE.TorusGeometry(0.25, 0.055, 5, 8), rope, 1.3, SHIP.deckY + 0.06, 5.55, Math.PI / 2, 0, 0);
  box(group, 0.62, 0.1, 0.18, woodDark, -1.15, SHIP.deckY + 0.06, 5.55);

  const smokeAnchor = new THREE.Object3D();
  smokeAnchor.position.set(0, SHIP.quarterY + 2.0, -8.5);
  group.add(smokeAnchor);

  return {
    group,
    sail: sailBuilt.mesh,
    sailMat: sailBuilt.mat,
    helmWheel,
    hatch: { lid, bars, glowMat, light: hatchLight },
    cannons,
    captain,
    captainLantern: captainRig.light,
    keg: { group: kegGroup, bandMat, light: kegLight, fuseMat },
    smokeAnchor,
  };
}

export function buildEnemyShip(kind: EnemyKind): EnemyShipRig {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  group.name = `${kind}-ship`;
  const L = kind === 'sloop' ? 1 : 1.85;
  const W = kind === 'sloop' ? 1 : 1.7;
  const deckY = kind === 'sloop' ? 0.3 : 0.56;

  const hullColor = kind === 'sloop' ? '#3b2f2a' : '#27384b';
  const sailColor = kind === 'sloop' ? '#b8ad97' : '#d9cdb7';
  const hullMat = standard(hullColor, { side: THREE.DoubleSide, roughness: 0.95 });
  const wood = standard(kind === 'sloop' ? '#4a3526' : '#2e3f52');
  const woodLight = standard(kind === 'sloop' ? '#6d5137' : '#42586f');
  const dark = standard('#171c25');
  const brass = standard('#c7963c', { metalness: 0.55, roughness: 0.4 });
  const cream = standard('#e8dfc9');

  const hull = buildHullMesh(
    [
      { z: -4.3 * L, hw: 0.82 * W, top: deckY + 0.16, keel: -1.0 * L },
      { z: -2.6 * L, hw: 1.35 * W, top: deckY - 0.04, keel: -1.35 * L },
      { z: 1.0 * L, hw: 1.42 * W, top: deckY - 0.04, keel: -1.35 * L },
      { z: 3.45 * L, hw: 0.76 * W, top: deckY + 0.25, keel: -0.7 * L },
      { z: 4.75 * L, hw: 0.06, top: deckY + 0.72, keel: 0.2 },
    ],
    hullMat,
  );
  group.add(hull);

  // Deck.
  box(group, 2.82 * W, 0.24, 7.4 * L, wood, 0, deckY - 0.12, -0.25 * L);
  for (let i = 0; i < 7; i++) {
    box(group, 0.34 * W, 0.04, 7.25 * L, i % 2 ? woodLight : wood, (-1.25 + i * 0.417) * W, deckY + 0.01, -0.25 * L, 0, 0, 0, false, true);
  }
  // Gunwales.
  for (const s of [-1, 1]) {
    box(group, 0.16, 0.58, 6.5 * L, wood, s * 1.42 * W, deckY + 0.25, -1.1 * L);
    box(group, 0.22, 0.09, 6.6 * L, woodLight, s * 1.42 * W, deckY + 0.9, -1.1 * L);
    const dx = s * (-0.72 * W);
    const dz = 1.85 * L;
    const yaw = Math.atan2(dx, dz);
    box(group, 0.16, 0.58, Math.hypot(dx, dz), wood, s * 1.1 * W, deckY + 0.35, 3.35 * L, 0, yaw, 0);
    box(group, 0.22, 0.09, Math.hypot(dx, dz) + 0.05, woodLight, s * 1.1 * W, deckY + 1.0, 3.35 * L, 0, yaw, 0);
  }
  box(group, 1.55 * W, 0.55, 0.17, wood, 0, deckY + 0.28, 4.72 * L);
  box(group, 1.7 * W, 0.09, 0.24, woodLight, 0, deckY + 0.92, 4.72 * L);

  // Stern castle.
  const qY = deckY + 0.58 * L;
  box(group, 2.86 * W, 0.58 * L, 1.42 * L, wood, 0, deckY + 0.29 * L, -3.62 * L);
  box(group, 2.98 * W, 0.08, 1.52 * L, woodLight, 0, qY + 0.03, -3.62 * L);
  for (const s of [-1, 1]) {
    box(group, 0.16, 0.52 * L, 1.45 * L, wood, s * 1.48 * W, qY + 0.26 * L, -3.62 * L);
    box(group, 0.22, 0.09, 1.52 * L, woodLight, s * 1.48 * W, qY + 0.54 * L, -3.62 * L);
    box(group, 0.8 * W, 0.52 * L, 0.16, wood, s * 0.8 * W, qY + 0.26 * L, -4.25 * L);
  }
  // Windows in the stern.
  const windowMat = standard('#ffc36b', { emissive: '#ffab38', emissiveIntensity: 2.6, roughness: 0.4 });
  for (const x of [-0.7 * W, 0, 0.7 * W]) {
    box(group, 0.3, 0.36 * L, 0.08, windowMat, x, deckY + 0.33 * L, -4.36 * L, 0, 0, 0, false);
  }

  // Masts, yards, and billowing sails.
  const sailMats: Std[] = [];
  const mastSpecs = kind === 'sloop' ? [{ z: 0.25 * L, h: 7.4 * L, sail: 1 }] : [
    { z: -0.25 * L, h: 9.3, sail: 1 },
    { z: 2.35 * L, h: 7.7, sail: 0.72 },
  ];
  for (const spec of mastSpecs) {
    const mh = spec.h;
    cyl(group, 0.11 + 0.03 * L, 0.2 + 0.03 * L, mh, 6, wood, 0, deckY + mh / 2, spec.z);
    const yardY = deckY + mh * 0.74;
    const yardLen = (4.9 * W) * spec.sail;
    addMesh(group, new THREE.CylinderGeometry(0.07 + 0.015 * L, 0.09 + 0.015 * L, yardLen, 5), wood, 0, yardY, spec.z + 0.18 * L, 0, 0, Math.PI / 2);
    const sw = 3.65 * W * spec.sail;
    const sh = 3.15 * L * spec.sail;
    const sail = makeSail(sw, sh, 0.46 * W, sailColor, 4, 3);
    sail.mesh.position.set(0, yardY - sh * 0.52, spec.z + 0.16 * L);
    group.add(sail.mesh);
    sailMats.push(sail.mat);
    // A dark emblem patch on the larger sail for character.
    if (spec.sail === 1) {
      const emblem = new THREE.Mesh(
        new THREE.CircleGeometry(0.3 * L, 5),
        standard(kind === 'sloop' ? '#7d2a26' : '#2c4d75', { side: THREE.DoubleSide }),
      );
      emblem.position.set(0, yardY - sh * 0.5, spec.z + 0.16 * L + 0.64 * W);
      emblem.castShadow = false;
      group.add(emblem);
    }
    limb(group, new THREE.Vector3(0, yardY + 0.1, spec.z + 0.18 * L), new THREE.Vector3(0, deckY + 0.9, 4.6 * L), 0.018, dark);
  }
  // Bowsprit.
  limb(group, new THREE.Vector3(0, deckY + 0.85, 4.35 * L), new THREE.Vector3(0, deckY + 1.75 * L, 7.15 * L), 0.085 + 0.03 * L, wood);

  // Flags.
  const flagMat = standard(kind === 'sloop' ? '#1a1a1d' : '#1a2636', { side: THREE.DoubleSide });
  const flag = box(group, 0.95 * L, 0.58 * L, 0.04, flagMat, 0.5 * L, deckY + (kind === 'sloop' ? 7.0 : 8.8), -0.25 * L, 0, 0, 0, false);
  flag.geometry.translate(0, 0, 0);
  box(group, 0.68 * L, 0.08 * L, 0.05, standard('#b6342c', { side: THREE.DoubleSide }), 0.5 * L, deckY + (kind === 'sloop' ? 7.0 : 8.8), -0.25 * L, 0, 0, 0, false);

  // Stern lanterns with a warm point light to pierce the mist.
  for (const s of [-1, 1]) {
    cyl(group, 0.03, 0.04, 1.3 * L, 4, wood, s * 1.25 * W, qY + 0.65 * L, -4.05 * L);
    addMesh(group, new THREE.IcosahedronGeometry(0.15 * L, 0), windowMat, s * 1.25 * W, qY + 1.38 * L, -4.05 * L, 0, 0, 0, false);
    box(group, 0.25 * L, 0.055 * L, 0.25 * L, brass, s * 1.25 * W, qY + 1.57 * L, -4.05 * L);
    addMesh(group, new THREE.ConeGeometry(0.18 * L, 0.14 * L, 4), brass, s * 1.25 * W, qY + 1.67 * L, -4.05 * L);
  }
  // Everything above this line is the procedural look. If the GLB loads,
  // that group is hidden and the real low-poly ship takes its place.
  const visual = new THREE.Group();
  for (const child of [...group.children]) visual.add(child);
  group.add(visual);

  const lanternLight = new THREE.PointLight('#ffae45', kind === 'sloop' ? 26 : 42, 22 * L, 2);
  lanternLight.position.set(0, qY + 1.3 * L, -4.0 * L);
  group.add(lanternLight);

  // Unfogged additive halo so the stern lanterns pop through storm murk.
  const lanternGlowMat = new THREE.SpriteMaterial({
    map: getGlintTexture(),
    color: '#ffb347',
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const lanternGlow = new THREE.Sprite(lanternGlowMat);
  lanternGlow.position.copy(lanternLight.position);
  lanternGlow.scale.setScalar(kind === 'sloop' ? 2.4 : 3.2);
  lanternGlow.renderOrder = 8;
  group.add(lanternGlow);

  // Fuse flashes on both sides (shown while the enemy telegraphs a shot).
  const fuseGeo = new THREE.IcosahedronGeometry(0.34, 1);
  const haloGeo = new THREE.IcosahedronGeometry(0.78, 1);
  const makeFuse = (side: number) => {
    const f = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: '#ff9a2e', transparent: true, opacity: 1, fog: false });
    const haloMat = new THREE.MeshBasicMaterial({
      color: '#ffb347',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    addMesh(f, fuseGeo, mat, 0, 0, 0, 0, 0, 0, false, false).renderOrder = 9;
    addMesh(f, haloGeo, haloMat, 0, 0, 0, 0, 0, 0, false, false).renderOrder = 9;
    f.position.set(side * (1.52 * W + 0.16), deckY + 0.98, 0.25 * L);
    f.visible = false;
    group.add(f);
    return { group: f, mat };
  };
  const stbd = makeFuse(1);
  const port = makeFuse(-1);
  // A few crate details on deck.
  box(visual, 0.55 * W, 0.42 * L, 0.55 * W, woodLight, 0.55 * W, deckY + 0.22 * L, -1.55 * L);
  box(visual, 0.5 * W, 0.36 * L, 0.5 * W, cream, -0.6 * W, deckY + 0.2 * L, -1.5 * L, 0, 0.3, 0, false);

  // Real low-poly ship model. If it fails, the procedural ship stays visible.
  attachModel(
    group,
    kind === 'sloop' ? 'ship-pirate-small.glb' : 'ship-pirate-medium.glb',
    { length: kind === 'sloop' ? 9.6 : 15.5, y: kind === 'sloop' ? -0.55 : -0.9, rotateY: 0 },
    () => {
      visual.visible = false;
      // Move the telegraphs out to the model's gunwale so they read clearly.
      const sideX = kind === 'sloop' ? 2.42 : 3.35;
      const fuseY = kind === 'sloop' ? 1.25 : 1.85;
      port.group.position.set(-sideX, fuseY, 0.2);
      stbd.group.position.set(sideX, fuseY, 0.2);
      lanternGlow.position.set(0, kind === 'sloop' ? 4.4 : 6.2, kind === 'sloop' ? -3.1 : -3.6);
      lanternLight.position.set(0, kind === 'sloop' ? 4.3 : 6.1, kind === 'sloop' ? -3.0 : -3.5);
    },
  );

  return {
    group,
    kind,
    fuse: { port: port.group, starboard: stbd.group },
    fuseMat: { port: port.mat, starboard: stbd.mat },
    lanternLight,
    lanternGlow,
    lanternGlowMat,
    sailMats,
  };
}

export function buildWhale(): FloatPropRig & { tail: THREE.Object3D } {
  const group = new THREE.Group();
  const skin = standard('#1d3148', { roughness: 1, metalness: 0 });
  const belly = standard('#51677c', { roughness: 1 });
  const body = addMesh(group, new THREE.IcosahedronGeometry(1, 1), skin, 0, 0, 0);
  body.scale.set(2.35, 2.05, 8.4);
  const head = addMesh(group, new THREE.IcosahedronGeometry(1, 1), skin, 0, -0.15, 5.5);
  head.scale.set(1.9, 1.65, 2.9);
  const jaw = addMesh(group, new THREE.IcosahedronGeometry(1, 0), belly, 0, -0.95, 5.7);
  jaw.scale.set(1.7, 0.72, 2.5);
  for (const s of [-1, 1]) {
    const fin = addMesh(group, new THREE.ConeGeometry(0.75, 3.6, 4), skin, s * 3.0, -0.65, 2.6, 0.15, 0, s * -1.15);
    fin.scale.z = 0.36;
  }
  const tail = new THREE.Group();
  tail.position.set(0, 0.1, -8.2);
  addMesh(tail, new THREE.ConeGeometry(1.3, 3.4, 5), skin, 0, 0, -1.3, -Math.PI / 2, 0, 0);
  for (const s of [-1, 1]) {
    const fluke = addMesh(tail, new THREE.ConeGeometry(0.75, 3.2, 4), skin, s * 1.85, 0, -2.7, 0.35, 0, s * -1.38);
    fluke.scale.z = 0.3;
  }
  group.add(tail);
  group.visible = false;
  return { group, tail };
}

export function buildDuck(): FloatPropRig {
  const group = new THREE.Group();
  const yellow = standard('#ffd91f', { emissive: '#8a6400', emissiveIntensity: 0.22, roughness: 0.55 });
  const orange = standard('#f47b20', { roughness: 0.6 });
  const black = standard('#141414', { roughness: 0.4 });
  const body = addMesh(group, new THREE.IcosahedronGeometry(0.34, 1), yellow, 0, 0.12, 0);
  body.scale.set(0.92, 0.82, 1.25);
  const head = addMesh(group, new THREE.IcosahedronGeometry(0.21, 1), yellow, 0, 0.43, 0.24);
  head.scale.set(0.94, 0.94, 0.94);
  addMesh(group, new THREE.ConeGeometry(0.1, 0.24, 4), orange, 0, 0.4, 0.49, Math.PI / 2, 0, 0);
  for (const s of [-1, 1]) {
    addMesh(group, new THREE.IcosahedronGeometry(0.034, 0), black, s * 0.11, 0.5, 0.41);
    const wing = addMesh(group, new THREE.IcosahedronGeometry(0.22, 0), yellow, s * 0.32, 0.16, -0.02, 0.2, 0, s * 0.25);
    wing.scale.set(0.38, 0.7, 1.15);
  }
  const tail = addMesh(group, new THREE.ConeGeometry(0.15, 0.3, 4), yellow, 0, 0.27, -0.43, -1.05, 0, 0);
  tail.scale.z = 0.55;
  group.scale.setScalar(0.9);
  return { group };
}

export function buildBottle(): FloatPropRig {
  const group = new THREE.Group();
  const glass = standard('#36dc8b', {
    transparent: true,
    opacity: 0.74,
    emissive: '#1fae65',
    emissiveIntensity: 0.85,
    roughness: 0.15,
    metalness: 0.05,
  });
  const cork = standard('#9b6b3d');
  const paper = standard('#fff3c4', { emissive: '#ffe28a', emissiveIntensity: 0.7 });
  const bottle = new THREE.Group();
  cyl(bottle, 0.125, 0.14, 0.56, 7, glass, 0, 0, 0);
  cyl(bottle, 0.055, 0.1, 0.12, 6, glass, 0, 0.34, 0);
  cyl(bottle, 0.052, 0.06, 0.2, 6, glass, 0, 0.45, 0);
  cyl(bottle, 0.062, 0.062, 0.09, 6, cork, 0, 0.58, 0);
  box(bottle, 0.1, 0.32, 0.06, paper, 0, 0.01, 0, 0, 0, 0.25, false);
  bottle.rotation.z = 1.25;
  bottle.position.y = 0.2;
  group.add(bottle);
  const glowMat = new THREE.MeshBasicMaterial({
    color: '#75ffb5',
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  addMesh(group, new THREE.IcosahedronGeometry(0.48, 1), glowMat, 0, 0.25, 0, 0, 0, 0, false, false);
  // A soft green beacon so the bottle stays visible below the rail on big swells.
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#7dffb8',
    transparent: true,
    opacity: 0.11,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    side: THREE.DoubleSide,
  });
  addMesh(group, new THREE.CylinderGeometry(0.05, 0.17, 1.8, 6, 1, true), beamMat, 0, 1.1, 0, 0, 0, 0, false, false);
  const { glint, glintMat } = addGlint(group, '#86ffd6', 0.8, 1.0);
  return { group, glowMat, glint, glintMat };
}

export function buildManifestCrate(): FloatPropRig {
  const group = new THREE.Group();
  const wood = standard('#8f6337');
  const slat = standard('#5d3c22');
  const paper = standard('#fff2c2', { emissive: '#ffd77a', emissiveIntensity: 1.1, roughness: 0.5 });
  const brass = standard('#d6a13f', { metalness: 0.6, roughness: 0.35 });
  const visual = new THREE.Group();
  group.add(visual);
  box(visual, 0.9, 0.58, 0.68, wood, 0, 0.08, 0);
  for (const x of [-0.36, 0.36]) box(visual, 0.1, 0.64, 0.74, slat, x, 0.08, 0);
  for (const z of [-0.26, 0.26]) box(visual, 0.94, 0.1, 0.09, slat, 0, 0.08, z);
  box(visual, 0.94, 0.1, 0.09, slat, 0, 0.4, 0.0);
  box(visual, 0.42, 0.025, 0.32, paper, 0.02, 0.39, 0.05, 0, 0.2, 0);
  box(visual, 0.15, 0.16, 0.06, brass, 0, 0.16, 0.37);
  attachModel(group, 'crate.glb', { width: 0.96, rotateY: 0.25 }, () => {
    visual.visible = false;
  });
  const glowMat = new THREE.MeshBasicMaterial({
    color: '#ffe19a',
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  addMesh(group, new THREE.IcosahedronGeometry(1.05, 1), glowMat, 0, 0.25, 0, 0, 0, 0, false, false);
  // Golden beacon column rising above the rail.
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#ffd27a',
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    side: THREE.DoubleSide,
  });
  addMesh(group, new THREE.CylinderGeometry(0.06, 0.19, 2.4, 6, 1, true), beamMat, 0, 1.45, 0, 0, 0, 0, false, false);
  const light = new THREE.PointLight('#ffd27a', 10, 9, 2);
  light.position.set(0, 0.8, 0);
  group.add(light);
  const { glint, glintMat } = addGlint(group, '#ffd070', 1.15, 1.22);
  return { group, glowMat, light, glint, glintMat };
}
