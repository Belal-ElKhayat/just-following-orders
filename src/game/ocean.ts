import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from './types';

interface Palette {
  horizon: string;
  zenith: string;
  fog: string;
  density: number;
  water: string;
  crest: string;
  foam: string;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  dir: string;
  dirI: number;
  sun: string;
  sunOpacity: number;
  cloud: string;
}

const PALETTES: Record<'sunset' | 'mist' | 'storm', Palette> = {
  sunset: {
    horizon: '#d97757',
    zenith: '#2d5079',
    fog: '#dd8c68',
    density: 0.0042,
    water: '#1e3a5f',
    crest: '#3f709b',
    foam: '#ffd0a6',
    hemiSky: '#ffd5b2',
    hemiGround: '#3a2d2a',
    hemi: 1.05,
    dir: '#ffb06a',
    dirI: 2.25,
    sun: '#ffd28c',
    sunOpacity: 1,
    cloud: '#f0ad87',
  },
  mist: {
    horizon: '#8a9bb0',
    zenith: '#566579',
    fog: '#64748b',
    density: 0.0205,
    water: '#0f2942',
    crest: '#355670',
    foam: '#dce8f0',
    hemiSky: '#c5d2e1',
    hemiGround: '#253442',
    hemi: 1.0,
    dir: '#d5dfea',
    dirI: 0.95,
    sun: '#f8e3c4',
    sunOpacity: 0.15,
    cloud: '#8e9db0',
  },
  storm: {
    horizon: '#1d2b40',
    zenith: '#090d16',
    fog: '#090d16',
    density: 0.016,
    water: '#0c2035',
    crest: '#315775',
    foam: '#e4f1fb',
    hemiSky: '#9db3d4',
    hemiGround: '#131c2c',
    hemi: 0.92,
    dir: '#b7cbea',
    dirI: 1.0,
    sun: '#b8c7da',
    sunOpacity: 0,
    cloud: '#1e2b3f',
  },
};

const FLASH_COLOR = new THREE.Color('#e0f2fe');
const SUN_DIRECTION = new THREE.Vector3(0.14, 0.105, 1).normalize();

interface Drop {
  x: number;
  y: number;
  z: number;
  len: number;
  speed: number;
}

export class Ocean {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.PlaneGeometry;
  readonly material: THREE.MeshStandardMaterial;

  mist = 0;
  storm = 0;
  calm = 1;
  flash = 0;
  waveTime = 0;

  private scene: THREE.Scene;
  private targetMist = 0;
  private targetStorm = 0;
  private targetCalm = 1;

  private readonly fog: THREE.FogExp2;
  private readonly hemi: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;

  private readonly skyGroup = new THREE.Group();
  private readonly skyMat: THREE.MeshBasicMaterial;
  private readonly skyGeo: THREE.SphereGeometry;
  private readonly skyBaseY: Float32Array;
  private readonly sun: THREE.Mesh;
  private readonly sunMat: THREE.MeshBasicMaterial;
  private readonly cloudMat: THREE.MeshBasicMaterial;
  private readonly clouds: { mesh: THREE.Mesh; x: number; y: number; z: number; speed: number }[] = [];

  private readonly rain: THREE.LineSegments;
  private readonly rainMat: THREE.LineBasicMaterial;
  private readonly drops: Drop[] = [];
  private readonly RAIN_COUNT = 380;

  private readonly bolt: THREE.Line;
  private boltTimer = 0;
  private nextLightning = 3.4;
  lightningEnabled = false;
  onLightning: ((delay: number) => void) | null = null;

  // Current interpolated colors, reused every frame.
  private cHorizon = new THREE.Color();
  private cZenith = new THREE.Color();
  private cFog = new THREE.Color();
  private cWater = new THREE.Color();
  private cCrest = new THREE.Color();
  private cFoam = new THREE.Color();
  private cHemiSky = new THREE.Color();
  private cHemiGround = new THREE.Color();
  private cDir = new THREE.Color();
  private cSun = new THREE.Color();
  private cCloud = new THREE.Color();
  private cDensity = 0.0042;
  private cHemiI = 1;
  private cDirI = 2;
  private cSunOpacity = 1;

  private tmpColor = new THREE.Color();
  private tmpVec = new THREE.Vector3();
  private tmpVec2 = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.fog = new THREE.FogExp2('#dd8c68', 0.0042);
    scene.fog = this.fog;

    this.hemi = new THREE.HemisphereLight('#ffd5b2', '#3a2d2a', 1.05);
    scene.add(this.hemi);

    this.dirLight = new THREE.DirectionalLight('#ffb06a', 2.25);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.left = -42;
    this.dirLight.shadow.camera.right = 42;
    this.dirLight.shadow.camera.top = 42;
    this.dirLight.shadow.camera.bottom = -42;
    this.dirLight.shadow.camera.near = 1;
    this.dirLight.shadow.camera.far = 190;
    this.dirLight.shadow.bias = -0.0004;
    this.dirLight.shadow.normalBias = 0.035;
    scene.add(this.dirLight);
    scene.add(this.dirLight.target);

    // Ocean: one subdivided plane, flat shaded and vertex-animated.
    this.geometry = new THREE.PlaneGeometry(320, 320, 80, 80);
    this.geometry.rotateX(-Math.PI / 2);
    const vertexCount = this.geometry.attributes.position.count;
    this.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      flatShading: true,
      roughness: 0.64,
      metalness: 0.1,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    // Sky dome with per-vertex gradient.
    this.skyGeo = new THREE.SphereGeometry(520, 24, 14);
    this.skyBaseY = new Float32Array(this.skyGeo.attributes.position.count);
    for (let i = 0; i < this.skyGeo.attributes.position.count; i++) {
      this.skyBaseY[i] = this.skyGeo.attributes.position.getY(i) / 520;
    }
    this.skyGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.skyGeo.attributes.position.count * 3), 3));
    this.skyMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const skyMesh = new THREE.Mesh(this.skyGeo, this.skyMat);
    skyMesh.renderOrder = -10;
    skyMesh.frustumCulled = false;
    this.skyGroup.add(skyMesh);

    this.sunMat = new THREE.MeshBasicMaterial({ color: '#ffd28c', fog: false, transparent: true, opacity: 1, depthWrite: false });
    this.sun = new THREE.Mesh(new THREE.CircleGeometry(30, 10), this.sunMat);
    this.sun.position.copy(SUN_DIRECTION).multiplyScalar(490);
    this.sun.renderOrder = -8;
    this.skyGroup.add(this.sun);

    this.cloudMat = new THREE.MeshBasicMaterial({
      color: '#f0ad87',
      transparent: true,
      opacity: 0.28,
      fog: false,
      depthWrite: false,
    });
    const cloudGeo = new THREE.IcosahedronGeometry(1, 0);
    for (let i = 0; i < 11; i++) {
      const mesh = new THREE.Mesh(cloudGeo, this.cloudMat);
      const angle = (i / 11) * Math.PI * 2 + (i % 3) * 0.3;
      const dist = 170 + (i % 4) * 34;
      const cloud = {
        mesh,
        x: Math.cos(angle) * dist,
        y: 52 + (i % 3) * 17,
        z: Math.sin(angle) * dist,
        speed: 1.3 + (i % 4) * 0.45,
      };
      mesh.scale.set(32 + (i % 3) * 12, 5 + (i % 2) * 2.5, 13 + (i % 4) * 4);
      mesh.renderOrder = -7;
      this.clouds.push(cloud);
      this.skyGroup.add(mesh);
    }
    scene.add(this.skyGroup);

    // Rain streaks.
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.RAIN_COUNT * 6), 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: '#cfe5ff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: true,
    });
    this.rain = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    scene.add(this.rain);
    for (let i = 0; i < this.RAIN_COUNT; i++) {
      this.drops.push({
        x: (Math.random() - 0.5) * 62,
        y: Math.random() * 34,
        z: (Math.random() - 0.5) * 62,
        len: 0.85 + Math.random() * 1.25,
        speed: 22 + Math.random() * 10,
      });
    }

    // Lightning bolt line.
    const boltGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]);
    this.bolt = new THREE.Line(
      boltGeo,
      new THREE.LineBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.95, fog: false, depthWrite: false }),
    );
    this.bolt.visible = false;
    this.bolt.frustumCulled = false;
    scene.add(this.bolt);

    this.applyPalette();
  }

  /** Menu weather: calm golden sunset. */
  setMenu(immediate = false) {
    this.targetMist = 0;
    this.targetStorm = 0;
    this.targetCalm = 0.78;
    this.lightningEnabled = false;
    this.nextLightning = 3.4;
    if (immediate) {
      this.mist = 0;
      this.storm = 0;
      this.calm = 0.78;
      this.flash = 0;
      this.bolt.visible = false;
      this.boltTimer = 0;
    }
  }

  setAct(act: 1 | 2 | 3 | 4, immediate = false) {
    this.targetCalm = 1;
    if (act === 1) {
      this.targetMist = 0;
      this.targetStorm = 0;
      this.lightningEnabled = false;
    } else if (act === 2) {
      this.targetMist = 1;
      this.targetStorm = 0;
      this.lightningEnabled = false;
    } else {
      this.targetMist = 0;
      this.targetStorm = act === 4 ? 1.08 : 1;
      this.lightningEnabled = true;
      if (act === 3) this.nextLightning = 3.0;
    }
    if (immediate) {
      this.mist = this.targetMist;
      this.storm = Math.min(1, this.targetStorm);
      this.calm = 1;
      this.flash = 0;
    }
  }

  waveAmplitude() {
    return (0.62 + this.mist * 0.16 + this.storm * 1.24) * this.calm;
  }

  waveHeight(x: number, z: number) {
    const t = this.waveTime;
    const amp = this.waveAmplitude();
    const stormBoost = 0.16 * this.storm;
    const h =
      Math.sin(x * 0.055 + t * 0.66) * 0.55 +
      Math.sin(z * 0.075 - t * 0.82 + 1.3) * 0.34 +
      Math.sin((x * 0.6 + z * 0.45) * 0.07 + t * 1.22) * 0.3 +
      Math.sin((x * 0.45 - z * 0.65) * 0.105 - t * 1.65) * (0.1 + stormBoost);
    return h * amp;
  }

  update(dt: number, focusX: number, focusZ: number, camera: THREE.PerspectiveCamera) {
    this.waveTime += dt;
    this.mist = damp(this.mist, this.targetMist, 0.62, dt);
    this.storm = damp(this.storm, this.targetStorm, 0.62, dt);
    this.calm = damp(this.calm, this.targetCalm, 0.8, dt);

    this.applyPalette();
    this.updateOcean(focusX, focusZ);
    this.updateSky(dt, focusX, focusZ, camera);
    this.updateRain(dt, focusX, focusZ);
    this.updateLightning(dt, focusX, focusZ, camera);
  }

  private applyPalette() {
    const a = PALETTES.sunset;
    const b = PALETTES.mist;
    const c = PALETTES.storm;
    // Act 4 pushes the wave height slightly past 1, but palette colors must
    // stay in [0, 1] or the interpolation overshoots into negative channels.
    const m = clamp(this.mist, 0, 1);
    const s = clamp(this.storm, 0, 1);

    const blend = (target: THREE.Color, key: 'horizon' | 'zenith' | 'fog' | 'water' | 'crest' | 'foam' | 'hemiSky' | 'hemiGround' | 'dir' | 'sun' | 'cloud') => {
      target.set(a[key]).lerp(this.tmpColor.set(b[key]), m).lerp(this.tmpColor.set(c[key]), s);
    };

    blend(this.cHorizon, 'horizon');
    blend(this.cZenith, 'zenith');
    blend(this.cFog, 'fog');
    blend(this.cWater, 'water');
    blend(this.cCrest, 'crest');
    blend(this.cFoam, 'foam');
    blend(this.cHemiSky, 'hemiSky');
    blend(this.cHemiGround, 'hemiGround');
    blend(this.cDir, 'dir');
    blend(this.cSun, 'sun');
    blend(this.cCloud, 'cloud');

    this.cDensity = lerp(lerp(a.density, b.density, m), c.density, s);
    this.cHemiI = lerp(lerp(a.hemi, b.hemi, m), c.hemi, s);
    this.cDirI = lerp(lerp(a.dirI, b.dirI, m), c.dirI, s);
    this.cSunOpacity = lerp(lerp(a.sunOpacity, b.sunOpacity, m), c.sunOpacity, s);

    const flash = clamp(this.flash, 0, 1);

    this.fog.color.copy(this.cFog).lerp(FLASH_COLOR, flash * 0.55);
    this.fog.density = this.cDensity;
    this.hemi.color.copy(this.cHemiSky).lerp(FLASH_COLOR, flash);
    this.hemi.groundColor.copy(this.cHemiGround).lerp(FLASH_COLOR, flash * 0.5);
    this.hemi.intensity = this.cHemiI + flash * 4.2;
    this.dirLight.color.copy(this.cDir).lerp(FLASH_COLOR, flash * 0.9);
    this.dirLight.intensity = this.cDirI + flash * 3.1;
    this.sunMat.color.copy(this.cSun);
    this.sunMat.opacity = this.cSunOpacity;
    this.sun.visible = this.cSunOpacity > 0.02;
    this.cloudMat.color.copy(this.cCloud).lerp(FLASH_COLOR, flash * 0.5);
    this.cloudMat.opacity = 0.26 + this.storm * 0.17;
  }

  private updateOcean(focusX: number, focusZ: number) {
    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.geometry.attributes.color as THREE.BufferAttribute;
    const amp = Math.max(0.2, this.waveAmplitude() * 1.32);
    const whitecap = 0.18 + this.storm * 0.52;
    const foam = this.cFoam;

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const h = this.waveHeight(focusX + lx, focusZ + lz);
      pos.setY(i, h);
      const hn = clamp((h + amp) / (2 * amp), 0, 1);
      const foamAmount = smoothstep(0.66, 0.95, hn) * whitecap;
      this.tmpColor.copy(this.cWater).lerp(this.cCrest, 0.16 + hn * 0.7).lerp(foam, foamAmount);
      col.setXYZ(i, this.tmpColor.r, this.tmpColor.g, this.tmpColor.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.mesh.position.set(focusX, 0, focusZ);
  }

  private updateSky(dt: number, focusX: number, focusZ: number, camera: THREE.PerspectiveCamera) {
    this.skyGroup.position.set(focusX, 0, focusZ);

    const col = this.skyGeo.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) {
      const ny = this.skyBaseY[i];
      const t = smoothstep(-0.1, 0.62, ny);
      this.tmpColor.copy(this.cHorizon).lerp(this.cZenith, t);
      if (ny < 0) this.tmpColor.lerp(this.cZenith, clamp(-ny * 2.2, 0, 1));
      col.setXYZ(i, this.tmpColor.r, this.tmpColor.g, this.tmpColor.b);
    }
    col.needsUpdate = true;

    camera.getWorldPosition(this.tmpVec);
    this.skyGroup.updateMatrixWorld();
    this.sun.lookAt(this.tmpVec);

    for (const cloud of this.clouds) {
      cloud.x += cloud.speed * dt;
      if (cloud.x > 300) cloud.x = -300;
      cloud.mesh.position.set(cloud.x, cloud.y, cloud.z);
      cloud.mesh.rotation.y += dt * 0.008;
    }
  }

  private updateRain(dt: number, focusX: number, focusZ: number) {
    const amount = clamp(this.storm, 0, 1);
    this.rain.visible = amount > 0.03;
    if (!this.rain.visible) return;
    this.rainMat.opacity = 0.52 * amount;
    this.rain.position.set(focusX, 0, focusZ);
    const pos = this.rain.geometry.attributes.position as THREE.BufferAttribute;
    const windX = -8.5;
    const windZ = -3.0;
    for (let i = 0; i < this.RAIN_COUNT; i++) {
      const d = this.drops[i];
      d.y -= d.speed * dt;
      d.x += windX * dt;
      d.z += windZ * dt;
      if (d.y < 0) {
        d.y = 30 + Math.random() * 7;
        d.x = (Math.random() - 0.5) * 62;
        d.z = (Math.random() - 0.5) * 62;
      }
      if (d.x < -31) d.x += 62;
      if (d.z < -31) d.z += 62;
      const lean = d.len * 0.3;
      const idx = i * 6;
      pos.setXYZ(i * 2, d.x, d.y, d.z);
      pos.setXYZ(i * 2 + 1, d.x - lean, d.y - d.len, d.z - lean * 0.34);
      void idx;
    }
    pos.needsUpdate = true;
  }

  private updateLightning(dt: number, focusX: number, focusZ: number, camera: THREE.PerspectiveCamera) {
    this.flash = Math.max(0, this.flash - dt / 0.12);
    if (this.boltTimer > 0) {
      this.boltTimer -= dt;
      if (this.boltTimer <= 0) this.bolt.visible = false;
    }

    if (!this.lightningEnabled || this.storm < 0.35) return;
    this.nextLightning -= dt;
    if (this.nextLightning > 0) return;

    this.nextLightning = 4.2 + Math.random() * 4.8;
    this.flash = 1;
    this.boltTimer = 0.14;
    this.buildBolt(focusX, focusZ, camera);
    if (this.onLightning) this.onLightning(0.22 + Math.random() * 0.55);
  }

  private buildBolt(focusX: number, focusZ: number, camera: THREE.PerspectiveCamera) {
    camera.getWorldDirection(this.tmpVec);
    this.tmpVec.y = 0;
    if (this.tmpVec.lengthSq() < 0.001) this.tmpVec.set(0, 0, 1);
    this.tmpVec.normalize();
    this.tmpVec2.set(-this.tmpVec.z, 0, this.tmpVec.x);
    const side = (Math.random() - 0.5) * 70;
    const dist = 78 + Math.random() * 35;
    const baseX = focusX + this.tmpVec.x * dist + this.tmpVec2.x * side;
    const baseZ = focusZ + this.tmpVec.z * dist + this.tmpVec2.z * side;
    const points: THREE.Vector3[] = [];
    let x = baseX + (Math.random() - 0.5) * 20;
    let z = baseZ + (Math.random() - 0.5) * 20;
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      points.push(new THREE.Vector3(x + (Math.random() - 0.5) * 7, lerp(105, 8, t), z + (Math.random() - 0.5) * 7));
      x += (Math.random() - 0.5) * 5;
      z += (Math.random() - 0.5) * 5;
    }
    this.bolt.geometry.dispose();
    this.bolt.geometry = new THREE.BufferGeometry().setFromPoints(points);
    this.bolt.visible = true;
  }
}
