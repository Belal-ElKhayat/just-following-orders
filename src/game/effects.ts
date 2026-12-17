import * as THREE from 'three';
import { randRange } from './types';

type ParticleKind = 'smoke' | 'fire' | 'spark' | 'water' | 'wood' | 'foam';

interface Particle {
  mesh: THREE.Mesh;
  active: boolean;
  kind: ParticleKind;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  drag: number;
  spin: number;
  grow: boolean;
}

const POOL_SIZE = 260;

interface BlastMesh {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

export class Effects {
  private pool: Particle[] = [];
  private materials: Record<ParticleKind, THREE.MeshBasicMaterial>;
  private geometry = new THREE.IcosahedronGeometry(0.11, 0);
  private blasts: BlastMesh[] = [];
  private ringGeo = new THREE.TorusGeometry(1, 0.07, 5, 18);
  private ballGeo = new THREE.IcosahedronGeometry(1, 1);

  constructor(scene: THREE.Scene) {
    const mat = (color: string, opacity: number, blending: THREE.Blending = THREE.NormalBlending) =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending,
      });
    this.materials = {
      smoke: mat('#7f8389', 0.58),
      fire: mat('#ff8a2a', 0.92, THREE.AdditiveBlending),
      spark: mat('#ffe08a', 0.95, THREE.AdditiveBlending),
      water: mat('#bfe3ff', 0.86),
      wood: mat('#9a642f', 1),
      foam: mat('#f4f8fb', 0.72),
    };

    for (let i = 0; i < POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.geometry, this.materials.smoke);
      mesh.visible = false;
      mesh.frustumCulled = true;
      scene.add(mesh);
      this.pool.push({
        mesh,
        active: false,
        kind: 'smoke',
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 1,
        gravity: 0,
        drag: 1,
        spin: 0,
        grow: false,
      });
    }

    const makeBlast = (mat: THREE.MeshBasicMaterial, isRing: boolean): BlastMesh => {
      const mesh = new THREE.Mesh(isRing ? this.ringGeo : this.ballGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      scene.add(mesh);
      return { mesh, mat, life: 0, maxLife: 1, startScale: 0.2, endScale: 4 };
    };
    // Two expanding low-poly fireballs and two shock rings for the keg blast.
    for (let i = 0; i < 2; i++) {
      this.blasts.push(
        makeBlast(
          new THREE.MeshBasicMaterial({
            color: i === 0 ? '#ffb347' : '#ff6a1f',
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            fog: false,
          }),
          false,
        ),
      );
    }
    for (let i = 0; i < 2; i++) {
      const ring = makeBlast(
        new THREE.MeshBasicMaterial({
          color: '#ffd27a',
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
        true,
      );
      ring.mesh.rotation.x = Math.PI / 2;
      this.blasts.push(ring);
    }
  }

  private spawn(
    kind: ParticleKind,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    gravity: number,
    drag: number,
    grow = false,
  ) {
    let chosen: Particle | null = null;
    for (const p of this.pool) {
      if (!p.active) {
        chosen = p;
        break;
      }
    }
    if (!chosen) chosen = this.pool[(Math.random() * POOL_SIZE) | 0];

    chosen.active = true;
    chosen.kind = kind;
    chosen.vx = vx;
    chosen.vy = vy;
    chosen.vz = vz;
    chosen.life = life;
    chosen.maxLife = life;
    chosen.size = size;
    chosen.gravity = gravity;
    chosen.drag = drag;
    chosen.spin = randRange(-4, 4);
    chosen.grow = grow;
    chosen.mesh.material = this.materials[kind];
    chosen.mesh.position.set(x, y, z);
    chosen.mesh.scale.setScalar(size);
    chosen.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    chosen.mesh.visible = true;
  }

  update(dt: number) {
    for (const p of this.pool) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vz *= damping;
      p.vy = p.vy * damping - p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.spin * dt;
      p.mesh.rotation.y += p.spin * 0.7 * dt;
      const t = p.life / p.maxLife;
      const scale = p.grow ? p.size * (1.6 - t * 1.2) : p.size * (0.25 + t * 0.75);
      p.mesh.scale.setScalar(scale);
    }

    for (const b of this.blasts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.life = 0;
        b.mesh.visible = false;
        continue;
      }
      const t = 1 - b.life / b.maxLife;
      const ease = 1 - Math.pow(1 - t, 2.4);
      const s = b.startScale + (b.endScale - b.startScale) * ease;
      b.mesh.scale.setScalar(s);
      b.mat.opacity = Math.pow(1 - t, 1.7);
    }
  }

  clear() {
    for (const p of this.pool) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const b of this.blasts) {
      b.life = 0;
      b.mesh.visible = false;
    }
  }

  /** Small low-poly white foam puff for ship wakes. */
  wakeFoam(x: number, y: number, z: number, vx: number, vz: number, scale = 1) {
    this.spawn(
      'foam',
      x + randRange(-0.35, 0.35) * scale,
      y,
      z + randRange(-0.35, 0.35) * scale,
      vx + randRange(-0.5, 0.5),
      randRange(0.25, 0.9),
      vz + randRange(-0.5, 0.5),
      randRange(0.7, 1.35),
      randRange(0.32, 0.62) * scale,
      -0.15,
      1.5,
      true,
    );
  }

  /** The big Act IV powder-keg blast: fireballs, shock rings, smoke, sparks, wood. */
  kegBlast(position: THREE.Vector3, scale = 1) {
    this.explosion(position, 2.6 * scale);
    const fireball = this.blasts[0];
    fireball.mesh.position.set(position.x, position.y + 0.35 * scale, position.z);
    fireball.life = fireball.maxLife = 0.85;
    fireball.startScale = 0.5 * scale;
    fireball.endScale = 4.8 * scale;
    fireball.mesh.visible = true;
    const core = this.blasts[1];
    core.mesh.position.set(position.x, position.y + 0.5 * scale, position.z);
    core.life = core.maxLife = 0.5;
    core.startScale = 0.4 * scale;
    core.endScale = 2.6 * scale;
    core.mesh.visible = true;
    const ringA = this.blasts[2];
    ringA.mesh.position.set(position.x, position.y + 0.25 * scale, position.z);
    ringA.mesh.rotation.set(Math.PI / 2, 0, 0);
    ringA.life = ringA.maxLife = 1.05;
    ringA.startScale = 0.6 * scale;
    ringA.endScale = 8.5 * scale;
    ringA.mesh.visible = true;
    const ringB = this.blasts[3];
    ringB.mesh.position.set(position.x, position.y + 1.1 * scale, position.z);
    ringB.mesh.rotation.set(Math.PI / 2, 0, 0);
    ringB.life = ringB.maxLife = 1.35;
    ringB.startScale = 0.4 * scale;
    ringB.endScale = 6.5 * scale;
    ringB.mesh.visible = true;

    // Heavy timber and extra smoke thrown wide from the deck.
    for (let i = 0; i < 26; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = randRange(4, 14) * scale;
      this.spawn(
        'wood',
        position.x + randRange(-0.6, 0.6),
        position.y + randRange(0, 0.5),
        position.z + randRange(-0.6, 0.6),
        Math.cos(angle) * speed,
        randRange(5, 14) * scale,
        Math.sin(angle) * speed,
        randRange(1.0, 2.1),
        randRange(0.45, 1.05) * scale,
        13,
        0.18,
      );
    }
    for (let i = 0; i < 20; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = randRange(1.5, 6) * scale;
      this.spawn(
        'smoke',
        position.x + randRange(-0.8, 0.8),
        position.y + randRange(0.2, 1.4),
        position.z + randRange(-0.8, 0.8),
        Math.cos(angle) * speed,
        randRange(1.5, 5.5) * scale,
        Math.sin(angle) * speed,
        randRange(1.6, 3.4),
        randRange(1.4, 2.8) * scale,
        -0.5,
        1.0,
        true,
      );
    }
  }

  muzzle(position: THREE.Vector3, dir: THREE.Vector3) {
    for (let i = 0; i < 10; i++) {
      this.spawn(
        'smoke',
        position.x + dir.x * (0.5 + i * 0.16) + randRange(-0.15, 0.15),
        position.y + randRange(-0.1, 0.25),
        position.z + dir.z * (0.5 + i * 0.16) + randRange(-0.15, 0.15),
        dir.x * randRange(2.5, 6.5) + randRange(-1.2, 1.2),
        randRange(0.4, 1.8),
        dir.z * randRange(2.5, 6.5) + randRange(-1.2, 1.2),
        randRange(0.9, 1.7),
        randRange(0.8, 1.5),
        -0.5,
        1.5,
        true,
      );
    }
    for (let i = 0; i < 6; i++) {
      this.spawn(
        'fire',
        position.x,
        position.y,
        position.z,
        dir.x * randRange(5, 12) + randRange(-2, 2),
        randRange(0.5, 3),
        dir.z * randRange(5, 12) + randRange(-2, 2),
        randRange(0.16, 0.36),
        randRange(0.35, 0.75),
        2,
        1.5,
      );
    }
  }

  splash(position: THREE.Vector3, scale = 1) {
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = randRange(1.2, 4.4) * scale;
      this.spawn(
        i % 4 === 0 ? 'foam' : 'water',
        position.x + randRange(-0.3, 0.3),
        position.y + 0.1,
        position.z + randRange(-0.3, 0.3),
        Math.cos(angle) * speed,
        randRange(3.2, 7.4) * scale,
        Math.sin(angle) * speed,
        randRange(0.45, 0.95),
        randRange(0.45, 1.15) * scale,
        15,
        0.35,
      );
    }
    for (let i = 0; i < 5; i++) {
      this.spawn(
        'foam',
        position.x + randRange(-0.6, 0.6),
        position.y + 0.15,
        position.z + randRange(-0.6, 0.6),
        randRange(-1.2, 1.2),
        randRange(0.8, 2.2),
        randRange(-1.2, 1.2),
        randRange(0.6, 1.2) * scale,
        randRange(0.7, 1.3) * scale,
        1,
        1.2,
        true,
      );
    }
  }

  woodHit(position: THREE.Vector3, scale = 1) {
    for (let i = 0; i < 12; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = randRange(2.5, 7) * scale;
      this.spawn(
        'wood',
        position.x,
        position.y,
        position.z,
        Math.cos(angle) * speed,
        randRange(2.2, 7.5) * scale,
        Math.sin(angle) * speed,
        randRange(0.45, 0.95),
        randRange(0.35, 0.95) * scale,
        16,
        0.2,
      );
    }
    for (let i = 0; i < 7; i++) {
      this.spawn(
        'fire',
        position.x,
        position.y,
        position.z,
        randRange(-4.5, 4.5) * scale,
        randRange(1, 6) * scale,
        randRange(-4.5, 4.5) * scale,
        randRange(0.22, 0.55),
        randRange(0.5, 1.15) * scale,
        4,
        1.4,
      );
      this.spawn(
        'smoke',
        position.x + randRange(-0.4, 0.4),
        position.y + randRange(0, 0.6),
        position.z + randRange(-0.4, 0.4),
        randRange(-1.2, 1.2),
        randRange(1.2, 2.8),
        randRange(-1.2, 1.2),
        randRange(0.8, 1.5),
        randRange(0.8, 1.5) * scale,
        -0.7,
        1.2,
        true,
      );
    }
  }

  explosion(position: THREE.Vector3, scale = 1) {
    for (let i = 0; i < 28; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = randRange(2, 9) * scale;
      this.spawn(
        'fire',
        position.x + randRange(-0.5, 0.5) * scale,
        position.y + randRange(-0.3, 0.8) * scale,
        position.z + randRange(-0.5, 0.5) * scale,
        Math.cos(angle) * speed,
        randRange(2, 10) * scale,
        Math.sin(angle) * speed,
        randRange(0.35, 0.9),
        randRange(0.7, 1.8) * scale,
        3,
        1.1,
      );
    }
    for (let i = 0; i < 24; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = randRange(1, 5) * scale;
      this.spawn(
        'smoke',
        position.x + randRange(-1, 1) * scale,
        position.y + randRange(0, 1.2) * scale,
        position.z + randRange(-1, 1) * scale,
        Math.cos(angle) * speed,
        randRange(1, 4.5) * scale,
        Math.sin(angle) * speed,
        randRange(1.2, 2.6),
        randRange(1.3, 2.6) * scale,
        -0.8,
        1.0,
        true,
      );
    }
    for (let i = 0; i < 22; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = randRange(5, 15) * scale;
      this.spawn(
        'spark',
        position.x,
        position.y + 0.3 * scale,
        position.z,
        Math.cos(angle) * speed,
        randRange(3, 13) * scale,
        Math.sin(angle) * speed,
        randRange(0.45, 1.1),
        randRange(0.22, 0.5),
        11,
        0.3,
      );
    }
    for (let i = 0; i < 14; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = randRange(3, 9) * scale;
      this.spawn(
        'wood',
        position.x,
        position.y + 0.2,
        position.z,
        Math.cos(angle) * speed,
        randRange(4, 11) * scale,
        Math.sin(angle) * speed,
        randRange(0.8, 1.5),
        randRange(0.4, 0.95) * scale,
        14,
        0.25,
      );
    }
  }

  wetSparks(position: THREE.Vector3) {
    for (let i = 0; i < 4; i++) {
      this.spawn(
        'fire',
        position.x + randRange(-0.5, 0.5),
        position.y,
        position.z + randRange(-0.5, 0.5),
        randRange(-1, 1),
        randRange(1.5, 3.5),
        randRange(-1, 1),
        randRange(0.3, 0.6),
        randRange(0.4, 0.9),
        1,
        1.2,
      );
      this.spawn(
        'smoke',
        position.x + randRange(-0.6, 0.6),
        position.y + 0.3,
        position.z + randRange(-0.6, 0.6),
        randRange(-0.8, 0.8),
        randRange(1.2, 2.6),
        randRange(-0.8, 0.8),
        randRange(0.9, 1.6),
        randRange(1, 1.8),
        -0.6,
        1.3,
        true,
      );
    }
  }
}
