import * as THREE from 'three';
import type { GameAudio } from '../audio';
import type { ModalContent, UI } from '../ui';
import { Effects } from './effects';
import { attachModel } from './models';
import { Ocean } from './ocean';
import {
  buildBottle,
  buildDuck,
  buildEnemyShip,
  buildManifestCrate,
  buildPlayerShip,
  buildWhale,
  standard,
  type EnemyShipRig,
  type FloatPropRig,
  type PlayerShipRig,
} from './ship';
import {
  ACT_META,
  BOTTLE_TEXT,
  CANNONS,
  CANNON_DEFAULT_ELEV,
  CANNON_ELEV_MAX,
  CANNON_ELEV_MIN,
  CANNON_MUZZLE_OFFSET,
  CANNON_PIVOT_HEIGHT,
  CANNON_SPEED,
  ENDINGS,
  MANIFEST_TEXT,
  SHIP,
  clamp,
  damp,
  randRange,
  type ActNumber,
  type ActiveMode,
  type CannonKey,
  type EnemyKind,
  type EndingKind,
  type GameMode,
} from './types';

const GRAVITY = -9.8;
const UP = new THREE.Vector3(0, 1, 0);
const DOT_COUNT = 12;

interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  rig: EnemyShipRig;
  group: THREE.Group;
  hp: number;
  maxHp: number;
  name: string;
  radius: number;
  centerHeight: number;
  anchorHeading: number;
  stationF: number;
  stationR: number;
  speed: number;
  interval: number;
  damage: number;
  flightTime: number;
  spread: number;
  cooldown: number;
  fuse: number | null;
  fuseSide: 'port' | 'starboard';
  dying: boolean;
  sinkT: number;
  smokeTimer: number;
  heading: number;
}

interface BarrelEntity {
  group: THREE.Group;
  active: boolean;
  hp: number;
  anchorHeading: number;
  stationF: number;
  stationR: number;
  phase: number;
}

interface BallEntity {
  mesh: THREE.Mesh;
  active: boolean;
  owner: 'player' | 'enemy';
  vx: number;
  vy: number;
  vz: number;
  life: number;
  damage: number;
  spinX: number;
  spinZ: number;
}

interface WakeStrip {
  mesh: THREE.Mesh;
  back: number;
  side: number;
  spread: number;
  angle: number;
}

interface Interactable {
  id: 'helm' | CannonKey | 'hatch' | 'manifest' | 'bottle';
  label: string;
  x: number;
  z: number;
  range: number;
}

type ParticleOpts = { terrain?: boolean };

export class Game {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly ocean: Ocean;
  readonly effects: Effects;
  readonly shipRig: PlayerShipRig;

  mode: GameMode = 'MENU';
  pausedFrom: ActiveMode = 'FREE_ROAM';
  act: ActNumber = 1;
  actTime = 0;
  runTime = 0;
  shotsFired = 0;
  shotsHit = 0;
  hull = 100;
  maxHull = 100;
  manifestRead = false;
  bottleRead = false;
  lastEnding: EndingKind | null = null;

  private readonly ui: UI;
  private readonly audio: GameAudio;
  private readonly canvas: HTMLCanvasElement;
  private lastFrameTime = performance.now();

  // Ship state (the player ship is the game's moving origin).
  private shipPos = new THREE.Vector3();
  private shipVelocity = new THREE.Vector3();
  private heading = 0;
  private shipY = 0;
  private shipPitch = 0;
  private shipRoll = 0;
  private steerInput = 0;

  // First-person state, in ship-local coordinates.
  private player: { x: number; z: number; yaw: number; pitch: number } = { x: SHIP.start.x, z: SHIP.start.z, yaw: Math.PI, pitch: -0.05 };
  private preStation: { x: number; z: number; yaw: number; pitch: number } = { x: SHIP.start.x, z: SHIP.start.z, yaw: Math.PI, pitch: -0.05 };
  private bobPhase = 0;
  private spyglassAmount = 0;
  private spyglassWasActive = false;
  private lastSpyglassShown = 0;

  // Input.
  private keys = new Set<string>();
  private rightMouseDown = false;
  private leftDown = false;
  private locked = false;
  private ignoreNextUnlock = false;

  // Station / cannon state.
  private currentCannon: CannonKey | null = null;
  private cannonOffset = 0;
  private cannonElev = CANNON_DEFAULT_ELEV;
  private reload = 0;
  private reloadDuration = 2.5;
  private recoil = 0;
  private lastReloadShown = -1;

  // World entities and effects.
  private enemies: EnemyEntity[] = [];
  private barrels: BarrelEntity[] = [];
  private balls: BallEntity[] = [];
  private enemyId = 0;
  private advanceTimer = 0;
  private advanceToAct: ActNumber | null = null;
  private pendingEnding: { kind: EndingKind; timer: number } | null = null;
  private kegExploded = false;
  private mutinyDone = false;
  private captainLookTimer = 0;
  private creakTimer = 5;
  private countdown = 25;
  private countdownActive = false;
  private visualTime = 0;
  private shake = 0;
  private hitstop = 0;
  private slowmo = 0;
  private wakeTimer = 0;
  private readonly islandGroup = new THREE.Group();

  // Story flags.
  private order1Given = false;
  private order2Given = false;
  private order3Given = false;
  private manifestActive = false;
  private bottleActive = false;
  private bottleRespawn = 999;
  private pendingManifestAdvance = false;
  private modalOpen = false;
  private lastPrompt: string | null = null;
  private lastHullShown = -1;
  private lastStormSound = -1;

  // Collectibles and props.
  private duckRig: FloatPropRig;
  private bottleRig: FloatPropRig;
  private manifestRig: FloatPropRig;
  private whale: FloatPropRig & { tail: THREE.Object3D };
  private duckPos = new THREE.Vector3();
  private bottlePos = new THREE.Vector3();
  private manifestPos = new THREE.Vector3();
  private whaleActive = false;
  private whaleT = 0;
  private whaleCooldown = 0;
  private whaleBase = new THREE.Vector3();
  private whaleDir = new THREE.Vector3(0, 0, 1);
  private horizonLookTime = 0;

  // Trajectory dots, wake, pooled balls, temp objects.
  private dots: THREE.Mesh[] = [];
  private dotMat: THREE.MeshBasicMaterial;
  private ballPool: BallEntity[] = [];
  private wakeStrips: WakeStrip[] = [];
  private wakeMat: THREE.MeshBasicMaterial;
  private playerBallMat: THREE.MeshStandardMaterial;
  private enemyBallMat: THREE.MeshStandardMaterial;
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpC = new THREE.Vector3();
  private tmpD = new THREE.Vector3();
  private tmpLook = new THREE.Matrix4();

  constructor(canvas: HTMLCanvasElement, ui: UI, audio: GameAudio) {
    this.canvas = canvas;
    this.ui = ui;
    this.audio = audio;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(56, window.innerWidth / Math.max(1, window.innerHeight), 0.08, 900);
    this.camera.rotation.order = 'YXZ';

    this.ocean = new Ocean(this.scene);
    this.ocean.onLightning = (delay) => this.audio.thunder(delay);

    this.shipRig = buildPlayerShip();
    this.scene.add(this.shipRig.group);
    this.shipRig.group.add(this.camera);
    this.effects = new Effects(this.scene);

    this.dotMat = new THREE.MeshBasicMaterial({
      color: '#ffd27a',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: false,
    });
    const dotGeo = new THREE.IcosahedronGeometry(0.11, 1);
    for (let i = 0; i < DOT_COUNT; i++) {
      const dot = new THREE.Mesh(dotGeo, this.dotMat);
      dot.visible = false;
      dot.frustumCulled = false;
      this.scene.add(dot);
      this.dots.push(dot);
    }

    this.playerBallMat = standard('#161d27', {
      metalness: 0.55,
      roughness: 0.4,
      emissive: '#ffb347',
      emissiveIntensity: 0.32,
    });
    this.enemyBallMat = standard('#2b1c14', {
      emissive: '#ff6a1f',
      emissiveIntensity: 2.1,
      roughness: 0.45,
    });
    const ballGeo = new THREE.IcosahedronGeometry(0.24, 1);
    for (let i = 0; i < 18; i++) {
      const mesh = new THREE.Mesh(ballGeo, this.playerBallMat);
      mesh.visible = false;
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.ballPool.push({
        mesh,
        active: false,
        owner: 'player',
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        damage: 0,
        spinX: 0,
        spinZ: 0,
      });
    }

    // Wake foam strips behind the stern.
    this.wakeMat = new THREE.MeshBasicMaterial({
      color: '#fff0dc',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wakeDefs: { w: number; l: number; back: number; side: number; spread: number; angle: number }[] = [
      { w: 0.6, l: 9.5, back: 13.2, side: -1, spread: 1.35, angle: 0.12 },
      { w: 0.6, l: 9.5, back: 13.2, side: 1, spread: 1.35, angle: -0.12 },
      { w: 0.85, l: 6.2, back: 11.9, side: 0, spread: 0, angle: 0 },
    ];
    for (const def of wakeDefs) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(def.w, def.l), this.wakeMat);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.wakeStrips.push({ mesh, back: def.back, side: def.side, spread: def.spread, angle: def.angle });
    }

    // Distant low-poly island silhouettes on the horizon. They travel with the
    // ship's world position so they stay far outside playable space.
    this.scene.add(this.islandGroup);
    const islandDefs: { file: string; x: number; z: number; width: number; rot: number }[] = [
      { file: 'rocks-a.glb', x: -105, z: -90, width: 34, rot: 0.6 },
      { file: 'rocks-b.glb', x: 118, z: -54, width: 42, rot: 2.4 },
      { file: 'rocks-c.glb', x: -86, z: 112, width: 28, rot: 4.1 },
    ];
    for (const def of islandDefs) {
      attachModel(
        this.islandGroup,
        def.file,
        { width: def.width, rotateY: def.rot, x: def.x, y: -2.4, z: def.z, tint: '#33475c' },
        (model) => {
          model.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh) mesh.castShadow = false;
          });
        },
      );
    }

    // Props and collectibles.
    this.duckRig = buildDuck();
    this.bottleRig = buildBottle();
    this.manifestRig = buildManifestCrate();
    this.whale = buildWhale();
    this.scene.add(this.duckRig.group, this.bottleRig.group, this.manifestRig.group, this.whale.group);
    this.duckRig.group.visible = false;
    this.bottleRig.group.visible = false;
    this.manifestRig.group.visible = false;

    this.ui.bind({
      onStart: () => this.startRun(),
      onResume: () => this.resumeGame(),
      onEndingPrimary: () => this.handleEndingPrimary(),
      onEndingMenu: () => this.enterMenu(),
      onPauseMenu: () => this.enterMenu(),
      onMuteToggle: () => this.toggleMute(),
      onModalClose: () => this.closeModal(),
    });
    this.ui.setMuted(this.audio.isMuted);

    this.bindEvents();
    this.enterMenu(true);
    this.lastFrameTime = performance.now();
    requestAnimationFrame(this.loop);
  }

  // ------------------------------------------------------------------
  // Events and main loop
  // ------------------------------------------------------------------

  private isActive(mode: GameMode = this.mode): mode is ActiveMode {
    return mode === 'FREE_ROAM' || mode === 'HELM' || mode === 'CANNON';
  }

  private readonly loop = () => {
    requestAnimationFrame(this.loop);
    const now = performance.now();
    const rawDt = Math.min(Math.max(0, (now - this.lastFrameTime) / 1000), 0.05);
    this.lastFrameTime = now;
    let dt = rawDt;
    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - rawDt);
      dt *= 0.05;
    }
    if (this.slowmo > 0) {
      this.slowmo = Math.max(0, this.slowmo - rawDt);
      dt *= 0.36;
    }
    if (this.mode === 'MENU') {
      this.updateMenu(dt);
    } else if (this.isActive() && !this.modalOpen) {
      this.updateActive(dt);
    }
    this.renderer.render(this.scene, this.camera);
  };

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private readonly onResize = () => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
  };

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (this.modalOpen) {
      if (!e.repeat && ['KeyE', 'Enter', 'Space', 'Escape'].includes(e.code)) {
        e.preventDefault();
        this.closeModal();
      }
      return;
    }
    if (e.code === 'Escape') {
      if (this.mode === 'PAUSED') {
        e.preventDefault();
        this.resumeGame();
      } else if (this.isActive()) {
        e.preventDefault();
        if (document.pointerLockElement === this.canvas) {
          document.exitPointerLock();
        } else {
          this.pauseGame();
        }
      }
      return;
    }
    if (!this.isActive() || e.metaKey || e.ctrlKey || e.altKey) return;
    if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyE') {
      this.handleInteract();
    } else if (e.code === 'Space' && this.mode === 'CANNON') {
      this.firePlayerCannon();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly onMouseDown = (e: MouseEvent) => {
    if (!this.isActive() || this.modalOpen) return;
    const pointerLocked = document.pointerLockElement === this.canvas;
    if (!pointerLocked) {
      // Fallback for browsers or embedded views that block pointer lock:
      // drag to look, and cannons still fire on a plain click.
      if (e.button === 2) {
        e.preventDefault();
        this.rightMouseDown = true;
        return;
      }
      if (e.button !== 0) return;
      if (this.mode === 'CANNON') {
        e.preventDefault();
        this.firePlayerCannon();
        return;
      }
      this.leftDown = true;
      if (e.target === this.canvas) {
        e.preventDefault();
        this.requestLock();
      }
      return;
    }
    if (e.button === 0) {
      this.leftDown = true;
      if (this.mode === 'CANNON') {
        e.preventDefault();
        this.firePlayerCannon();
      }
    } else if (e.button === 2) {
      e.preventDefault();
      this.rightMouseDown = true;
    }
  };

  private readonly onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.leftDown = false;
    if (e.button === 2) this.rightMouseDown = false;
  };

  private readonly onMouseMove = (e: MouseEvent) => {
    if (this.mode !== 'FREE_ROAM' || this.modalOpen) return;
    const pointerLocked = document.pointerLockElement === this.canvas;
    // With pointer lock, the mouse always looks. Without it, hold a mouse
    // button (left or right) and drag to look around.
    if (!pointerLocked && !this.leftDown && !this.rightMouseDown) return;
    const sensitivity = 0.0013 * (1 - this.spyglassAmount * 0.62);
    this.player.yaw -= e.movementX * sensitivity;
    this.player.pitch = clamp(this.player.pitch - e.movementY * sensitivity, -1.32, 1.32);
  };

  private readonly onContextMenu = (e: MouseEvent) => {
    if (this.isActive() || this.mode === 'PAUSED') e.preventDefault();
  };

  private readonly onBlur = () => {
    this.keys.clear();
    this.leftDown = false;
    this.rightMouseDown = false;
  };

  private readonly onPointerLockChange = () => {
    const locked = document.pointerLockElement === this.canvas;
    this.locked = locked;
    if (locked) return;
    this.keys.clear();
    this.leftDown = false;
    this.rightMouseDown = false;
    if (this.ignoreNextUnlock) {
      this.ignoreNextUnlock = false;
      return;
    }
    if (this.isActive() && !this.modalOpen) this.pauseGame();
  };

  private readonly onPointerLockError = () => {
    this.locked = false;
    if (this.isActive() && !this.modalOpen) this.ui.toast('Mouse capture blocked — hold and drag to look.', 3600);
  };

  private readonly onVisibilityChange = () => {
    if (document.hidden) {
      this.keys.clear();
      this.rightMouseDown = false;
      if (this.isActive() && !this.modalOpen) this.pauseGame();
    }
  };

  private requestLock() {
    if (this.mode === 'MENU' || this.mode === 'ENDING') return;
    if (document.pointerLockElement === this.canvas) return;
    try {
      const result = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          if (this.isActive() && !this.modalOpen) this.ui.toast('Mouse capture blocked — hold and drag to look.', 3600);
        });
      }
    } catch {
      if (this.isActive() && !this.modalOpen) this.ui.toast('Mouse capture blocked — hold and drag to look.', 3600);
    }
  }

  private releasePointer() {
    if (document.pointerLockElement === this.canvas) {
      this.ignoreNextUnlock = true;
      document.exitPointerLock();
    }
  }

  private toggleMute() {
    this.audio.unlock();
    const next = !this.audio.isMuted;
    this.audio.setMuted(next);
    this.ui.setMuted(next);
    if (!next) this.audio.ui();
  }

  private lookLocal(pos: THREE.Vector3, target: THREE.Vector3) {
    this.camera.position.copy(pos);
    this.tmpLook.lookAt(pos, target, UP);
    this.camera.quaternion.setFromRotationMatrix(this.tmpLook);
  }

  private updateMenu(dt: number) {
    this.visualTime += dt;
    this.heading += dt * 0.016;
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const speed = 4.8;
    this.shipPos.x += fx * speed * dt;
    this.shipPos.z += fz * speed * dt;
    this.shipVelocity.set(fx * speed, 0, fz * speed);

    this.ocean.update(dt, this.shipPos.x, this.shipPos.z, this.camera);
    this.applyShipTransform(dt, true);
    this.updateCommonVisuals(dt, true);
    this.updateWake(dt);
    this.updateFloatingProps(dt);
    this.updateWhale(dt);
    this.effects.update(dt);
    this.hideDots();

    this.camera.fov = damp(this.camera.fov, 50, 3, dt);
    this.camera.updateProjectionMatrix();
    const sway = Math.sin(this.visualTime * 0.08) * 0.35;
    this.tmpA.set(7.6 + sway, 4.2 + Math.sin(this.visualTime * 0.11) * 0.12, -4.9 + sway * 0.4);
    this.tmpB.set(3.15, 3.95, 4.35);
    this.lookLocal(this.tmpA, this.tmpB);
    this.camera.rotateZ(-0.025);
  }

  // ------------------------------------------------------------------
  // Active gameplay: ship motion, first-person movement, visuals
  // ------------------------------------------------------------------

  private updateActive(dt: number) {
    this.runTime += dt;
    this.actTime += dt;

    if (this.pendingEnding) {
      this.pendingEnding.timer -= dt;
      if (this.pendingEnding.timer <= 0) {
        const kind = this.pendingEnding.kind;
        this.pendingEnding = null;
        this.finishRun(kind);
        return;
      }
    }

    this.updateSteeringAndAim(dt);
    this.updatePlayerWalk(dt);
    this.ocean.update(dt, this.shipPos.x, this.shipPos.z, this.camera);
    this.applyShipTransform(dt, false);
    this.updateCommonVisuals(dt, false);
    this.updateWake(dt);
    this.updateStory(dt);
    if (this.mode === 'ENDING') return;

    this.updateCamera(dt);
    this.updateHUD(dt);

    const stormTarget = Math.round(clamp(this.ocean.storm, 0, 1) * 20) / 20;
    if (stormTarget !== this.lastStormSound) {
      this.lastStormSound = stormTarget;
      this.audio.setStorm(stormTarget);
    }
  }

  private updateSteeringAndAim(dt: number) {
    this.steerInput = 0;
    if (this.mode === 'HELM' && !this.pendingEnding) {
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.steerInput += 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.steerInput -= 1;
      if (this.steerInput !== 0) {
        this.heading += this.steerInput * 0.72 * dt;
      }
    }

    const speed = 6.2 - this.ocean.storm * 0.6 + (this.mode === 'HELM' ? 0.4 : 0);
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    this.shipPos.x += fx * speed * dt;
    this.shipPos.z += fz * speed * dt;
    this.shipVelocity.set(fx * speed, 0, fz * speed);

    if (this.mode === 'CANNON' && this.currentCannon) {
      const def = CANNONS[this.currentCannon];
      const swivel = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
      if (swivel !== 0) {
        this.cannonOffset = clamp(this.cannonOffset + swivel * def.swivelSign * 1.28 * dt, -def.swivelLimit, def.swivelLimit);
      }
      const lift = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
      if (lift !== 0) {
        this.cannonElev = clamp(this.cannonElev + lift * 0.72 * dt, CANNON_ELEV_MIN, CANNON_ELEV_MAX);
      }
      if (this.reload > 0) {
        const before = this.reload;
        this.reload = Math.max(0, this.reload - dt);
        if (before > 0 && this.reload <= 0) {
          this.audio.reloadReady();
        }
      }
    }

    this.recoil = damp(this.recoil, 0, 9, dt);
    if (this.currentCannon) this.applyCannonPose();
  }

  private applyCannonPose() {
    if (!this.currentCannon) return;
    const rig = this.shipRig.cannons[this.currentCannon];
    // The mount already carries baseYaw, so the pivot only adds the swivel offset.
    // This keeps the visible barrel aligned with the trajectory dots and the shot.
    rig.pivot.rotation.set(-this.cannonElev, this.cannonOffset, 0, 'YXZ');
    rig.pivot.position.z = 0.05 - this.recoil * 0.22;
  }

  private barrelDirLocal(yaw: number, elev: number, out: THREE.Vector3) {
    const c = Math.cos(elev);
    out.set(Math.sin(yaw) * c, Math.sin(elev), Math.cos(yaw) * c);
    return out;
  }

  private pivotLocalFor(key: CannonKey, out: THREE.Vector3) {
    const def = CANNONS[key];
    out.set(def.x, def.mountY + CANNON_PIVOT_HEIGHT, def.z + 0.05);
    return out;
  }

  private updatePlayerWalk(dt: number) {
    if (this.mode !== 'FREE_ROAM' || this.modalOpen) return;
    let f = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    let s = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    if (f === 0 && s === 0) return;

    const len = Math.hypot(f, s);
    f /= len;
    s /= len;
    const yaw = this.player.yaw;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const speed = 4.2;

    let x = this.player.x + (fwdX * f + rightX * s) * speed * dt;
    let z = this.player.z + (fwdZ * f + rightZ * s) * speed * dt;
    z = clamp(z, SHIP.bounds.minZ, SHIP.bounds.maxZ);
    const narrow = z > 5.9 ? ((z - 5.9) / (SHIP.bounds.maxZ - 5.9)) * 1.22 : 0;
    const maxX = SHIP.bounds.maxX - narrow;
    x = clamp(x, -maxX, maxX);

    // The mast is solid.
    let dx = x - SHIP.mast.x;
    let dz = z - SHIP.mast.z;
    const dist = Math.hypot(dx, dz);
    if (dist < SHIP.mast.radius) {
      if (dist < 0.0001) {
        dx = 0.001;
        dz = -1;
      }
      x = SHIP.mast.x + (dx / Math.max(0.0001, dist)) * SHIP.mast.radius;
      z = SHIP.mast.z + (dz / Math.max(0.0001, dist)) * SHIP.mast.radius;
      x = clamp(x, -maxX, maxX);
      z = clamp(z, SHIP.bounds.minZ, SHIP.bounds.maxZ);
    }

    this.player.x = x;
    this.player.z = z;
    this.bobPhase += dt * 8.6;
  }

  private applyShipTransform(dt: number, menu: boolean) {
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);
    const waveAt = (localX: number, localZ: number) =>
      this.ocean.waveHeight(this.shipPos.x + rx * localX + fx * localZ, this.shipPos.z + rz * localX + fz * localZ);

    const hC = waveAt(0, 0);
    const hB = waveAt(0, 5.4);
    const hS = waveAt(0, -5.4);
    const hP = waveAt(-2.9, 0);
    const hSt = waveAt(2.9, 0);
    const targetPitch = -Math.atan2(hB - hS, 10.8) * 0.82;
    const targetRoll = Math.atan2(hP - hSt, 5.8) * 0.78 + (menu ? 0 : this.steerInput * -0.055);

    this.shipPitch = damp(this.shipPitch, targetPitch, menu ? 2.2 : 2.9, dt);
    this.shipRoll = damp(this.shipRoll, targetRoll, menu ? 2.1 : 2.7, dt);
    this.shipY = damp(this.shipY, (hB + hS + hP + hSt + 2 * hC) / 6, 4.3, dt);

    this.shipRig.group.position.set(this.shipPos.x, this.shipY, this.shipPos.z);
    this.shipRig.group.rotation.set(this.shipPitch, this.heading, this.shipRoll, 'YXZ');
    this.shipRig.group.updateMatrixWorld(true);
  }

  private updateCommonVisuals(dt: number, menu: boolean) {
    const t = this.visualTime;
    const rig = this.shipRig;
    this.islandGroup.position.set(this.shipPos.x, 0, this.shipPos.z);

    // Sail billows more in the storm.
    rig.sail.scale.z = 1 + Math.sin(t * 1.5) * 0.07 + this.ocean.storm * 0.16;
    rig.sail.rotation.y = Math.sin(t * 0.9) * 0.025;
    rig.helmWheel.rotation.z = damp(rig.helmWheel.rotation.z, -this.heading * 2.1, 5, dt);

    // Hatch: locked and dark until Act 3, then it creaks and glows.
    const unlocked = !menu && this.act >= 3;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
    rig.hatch.glowMat.opacity = damp(rig.hatch.glowMat.opacity, unlocked ? 0.22 + pulse * 0.28 : 0, 4, dt);
    rig.hatch.light.intensity = damp(rig.hatch.light.intensity, unlocked ? 3.5 + pulse * 3.5 : 0, 4, dt);
    rig.hatch.lid.rotation.x = damp(rig.hatch.lid.rotation.x, unlocked ? -0.1 - Math.sin(t * 2.3) * 0.025 : 0, 3, dt);
    rig.hatch.lid.position.y = damp(rig.hatch.lid.position.y, unlocked ? 0.215 + Math.sin(t * 2.4) * 0.012 : 0.16, 3, dt);
    rig.hatch.bars.position.y = damp(rig.hatch.bars.position.y, unlocked ? 0.17 + Math.sin(t * 2.6) * 0.015 : 0.13, 3, dt);
    if (unlocked) {
      this.creakTimer -= dt;
      if (this.creakTimer <= 0) {
        this.creakTimer = randRange(5.5, 9.5);
        this.audio.creak();
      }
    }

    // Captain turns toward the player while barking orders.
    if (!this.kegExploded) {
      rig.captain.visible = true;
      let targetYaw = 0;
      if (this.captainLookTimer > 0) {
        this.captainLookTimer = Math.max(0, this.captainLookTimer - dt);
        const dx = this.player.x - SHIP.captain.x;
        const dz = this.player.z - SHIP.captain.z;
        targetYaw = clamp(Math.atan2(dx, dz), -0.78, 0.78);
      }
      rig.captain.rotation.y = damp(rig.captain.rotation.y, targetYaw, 4.5, dt);
      rig.captain.rotation.z = Math.sin(t * 1.1) * 0.012;
    }
    rig.captainLantern.intensity = 22 + Math.sin(t * 8.7) * 1.8 + Math.sin(t * 13.1) * 1.1;

    // Powder keg: dull red until Act 4, then pulsing like a warning beacon.
    const kegHot = !menu && this.act === 4 && !this.kegExploded;
    const hotPulse = 0.5 + 0.5 * Math.sin(t * 7.2);
    rig.keg.bandMat.emissiveIntensity = damp(rig.keg.bandMat.emissiveIntensity, kegHot ? 1.5 + hotPulse * 1.1 : 0.22, 5, dt);
    rig.keg.light.intensity = damp(rig.keg.light.intensity, kegHot ? 7 + hotPulse * 7 : 0, 5, dt);
    rig.keg.fuseMat.emissiveIntensity = damp(rig.keg.fuseMat.emissiveIntensity, kegHot ? 1.2 + hotPulse * 1.6 : 0, 5, dt);
  }

  private updateWake(dt: number) {
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);
    for (const strip of this.wakeStrips) {
      const x = this.shipPos.x - fx * strip.back + rx * strip.side * strip.spread;
      const z = this.shipPos.z - fz * strip.back + rz * strip.side * strip.spread;
      strip.mesh.position.set(x, this.ocean.waveHeight(x, z) + 0.11, z);
      strip.mesh.rotation.set(-Math.PI / 2, this.heading + strip.angle, 0, 'YXZ');
    }
    this.wakeMat.opacity = 0.2 + this.ocean.storm * 0.08;

    // Foam puffs trailing the player and enemy hulls. More sea state = more foam.
    this.wakeTimer -= dt;
    if (this.wakeTimer > 0) return;
    this.wakeTimer = 0.085;
    const sea = 0.8 + this.ocean.storm * 0.65 + this.ocean.mist * 0.25;
    this.tmpA.set(0, 0, -9.2);
    this.shipRig.group.localToWorld(this.tmpA);
    this.effects.wakeFoam(
      this.tmpA.x,
      this.ocean.waveHeight(this.tmpA.x, this.tmpA.z) + 0.1,
      this.tmpA.z,
      -fx * 1.4,
      -fz * 1.4,
      sea,
    );
    const side = Math.random() < 0.5 ? -1 : 1;
    this.tmpB.set(side * 2.25, 0, 8.4);
    this.shipRig.group.localToWorld(this.tmpB);
    this.effects.wakeFoam(
      this.tmpB.x,
      this.ocean.waveHeight(this.tmpB.x, this.tmpB.z) + 0.08,
      this.tmpB.z,
      rx * side * 1.8 + fx * 1.2,
      rz * side * 1.8 + fz * 1.2,
      sea * 0.75,
    );
    for (const e of this.enemies) {
      if (e.dying) continue;
      const back = e.kind === 'sloop' ? 4.4 : 7.2;
      const ex = e.group.position.x - Math.sin(e.heading) * back;
      const ez = e.group.position.z - Math.cos(e.heading) * back;
      this.effects.wakeFoam(
        ex,
        this.ocean.waveHeight(ex, ez) + 0.09,
        ez,
        -Math.sin(e.heading) * 1.1,
        -Math.cos(e.heading) * 1.1,
        sea * (e.kind === 'sloop' ? 0.9 : 1.25),
      );
    }
  }

  private stationPoint(f: number, r: number, out: THREE.Vector3, anchorHeading = this.heading) {
    const fx = Math.sin(anchorHeading);
    const fz = Math.cos(anchorHeading);
    const rx = Math.cos(anchorHeading);
    const rz = -Math.sin(anchorHeading);
    return out.set(this.shipPos.x + fx * f + rx * r, 0, this.shipPos.z + fz * f + rz * r);
  }

  private updateFloatingProps(dt: number) {
    const t = this.visualTime;
    const menu = this.mode === 'MENU';

    if (menu) {
      this.duckRig.group.visible = false;
      this.bottleRig.group.visible = false;
      this.manifestRig.group.visible = false;
      return;
    }

    // Pacific Duck: a tiny rubber duck bobbing off the port side.
    this.stationPoint(3.8 + Math.sin(t * 0.16) * 1.3, -6.8, this.tmpA);
    this.duckPos.x = damp(this.duckPos.x, this.tmpA.x, 1.0, dt);
    this.duckPos.z = damp(this.duckPos.z, this.tmpA.z, 1.0, dt);
    this.duckRig.group.position.set(this.duckPos.x, this.ocean.waveHeight(this.duckPos.x, this.duckPos.z) + 0.06, this.duckPos.z);
    this.duckRig.group.rotation.set(Math.sin(t * 1.8) * 0.12, this.heading + 0.55 + Math.sin(t * 0.4) * 0.2, Math.cos(t * 1.5) * 0.15, 'YXZ');
    this.duckRig.group.visible = true;

    // Message in a Bottle.
    if (this.bottleActive) {
      this.stationPoint(5.2 + Math.sin(t * 0.23) * 0.45, -4.65, this.tmpA);
      this.bottlePos.x = damp(this.bottlePos.x, this.tmpA.x, 1.8, dt);
      this.bottlePos.z = damp(this.bottlePos.z, this.tmpA.z, 1.8, dt);
      this.bottleRig.group.position.set(this.bottlePos.x, this.ocean.waveHeight(this.bottlePos.x, this.bottlePos.z) + 0.26 + Math.sin(t * 1.5) * 0.04, this.bottlePos.z);
      this.bottleRig.group.rotation.set(Math.sin(t * 1.6) * 0.16, this.heading + 0.8 + Math.sin(t * 0.3) * 0.25, Math.sin(t * 1.3) * 0.12, 'YXZ');
      this.bottleRig.group.visible = true;
    } else {
      this.bottleRig.group.visible = false;
      if (this.bottleRespawn > 0 && this.bottleRespawn < 900) {
        this.bottleRespawn -= dt;
        if (this.bottleRespawn <= 0) {
          this.bottleActive = true;
          this.bottleRespawn = 999;
          this.stationPoint(1.5 + randRange(-0.5, 0.5), -5.05, this.bottlePos);
          this.bottleRig.group.visible = true;
        }
      }
    }
    if (this.bottleRig.glowMat) {
      this.bottleRig.glowMat.opacity = 0.12 + 0.06 * Math.sin(t * 2.7);
    }
    if (this.bottleRig.glint && this.bottleRig.glintMat) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.1 + 0.4);
      this.bottleRig.glint.position.y = 1.0 + Math.sin(t * 1.9) * 0.1;
      this.bottleRig.glint.scale.setScalar(0.5 + pulse * 0.32);
      this.bottleRig.glintMat.opacity = 0.35 + pulse * 0.45;
      this.bottleRig.glintMat.rotation = t * 0.35;
    }

    // Floating Manifest Crate in Act 3.
    if (this.manifestActive) {
      this.stationPoint(0.95 + Math.sin(t * 0.17) * 0.25, -4.8, this.tmpB);
      this.manifestPos.x = damp(this.manifestPos.x, this.tmpB.x, 1.7, dt);
      this.manifestPos.z = damp(this.manifestPos.z, this.tmpB.z, 1.7, dt);
      this.manifestRig.group.position.set(this.manifestPos.x, this.ocean.waveHeight(this.manifestPos.x, this.manifestPos.z) + 0.36 + Math.sin(t * 1.4) * 0.05, this.manifestPos.z);
      this.manifestRig.group.rotation.set(Math.sin(t * 1.1) * 0.12, t * 0.35, Math.sin(t * 0.9) * 0.12, 'YXZ');
      this.manifestRig.group.visible = true;
      if (this.manifestRig.glowMat) this.manifestRig.glowMat.opacity = 0.1 + 0.09 * (0.5 + 0.5 * Math.sin(t * 3.6));
      if (this.manifestRig.light) this.manifestRig.light.intensity = 5.5 + 2.5 * Math.sin(t * 3.6);
      if (this.manifestRig.glint && this.manifestRig.glintMat) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.5 + 1.7);
        this.manifestRig.glint.position.y = 1.22 + Math.sin(t * 1.7 + 0.8) * 0.12;
        this.manifestRig.glint.scale.setScalar(0.58 + pulse * 0.36);
        this.manifestRig.glintMat.opacity = 0.32 + pulse * 0.48;
        this.manifestRig.glintMat.rotation = -t * 0.28;
      }
    } else {
      this.manifestRig.group.visible = false;
    }
  }

  private updateWhale(dt: number) {
    if (this.whaleActive) {
      this.whaleT += dt / 6.5;
      if (this.whaleT >= 1) {
        this.whaleActive = false;
        this.whale.group.visible = false;
        return;
      }
      const t = this.whaleT;
      const { x, z } = this.whaleBase;
      const lift = Math.sin(t * Math.PI) * 11.5 - 5.5;
      this.whale.group.position.set(x, this.ocean.waveHeight(x, z) + lift, z);
      this.whale.group.rotation.set(-0.95 + t * 1.9, Math.atan2(this.whaleDir.x, this.whaleDir.z), Math.sin(t * Math.PI * 2) * 0.16, 'YXZ');
      this.whale.tail.rotation.x = Math.sin(t * 30) * 0.28;
    } else if (this.whaleCooldown > 0) {
      this.whaleCooldown -= dt;
    }
  }

  private updateHorizonWatch(dt: number) {
    this.horizonLookTime = Math.max(0, this.horizonLookTime - dt * 0.6);
    if (this.act < 2 || this.whaleActive || this.whaleCooldown > 0) return;
    if (this.mode !== 'FREE_ROAM' && this.mode !== 'HELM') return;
    if (this.pendingEnding || this.kegExploded) return;

    this.camera.getWorldDirection(this.tmpA);
    // Generous cone around the horizon so wave sway does not break the watch.
    if (Math.abs(this.tmpA.y) > 0.3) return;
    this.horizonLookTime += dt * 1.5;
    if (this.horizonLookTime < 1.35) return;

    this.horizonLookTime = 0;
    this.whaleCooldown = 38;
    const angle = Math.atan2(this.tmpA.x, this.tmpA.z) + randRange(-0.3, 0.3);
    this.whaleDir.set(Math.sin(angle), 0, Math.cos(angle));
    const fogAmount = clamp(this.ocean.mist + this.ocean.storm, 0, 1);
    const dist = 120 - 66 * fogAmount;
    this.whaleBase.set(this.shipPos.x + this.whaleDir.x * dist, 0, this.shipPos.z + this.whaleDir.z * dist);
    this.whaleBase.y = this.ocean.waveHeight(this.whaleBase.x, this.whaleBase.z);
    this.whaleActive = true;
    this.whaleT = 0;
    this.whale.group.visible = true;
    const splashAt = this.tmpB.set(this.whaleBase.x, this.whaleBase.y, this.whaleBase.z);
    this.effects.splash(splashAt, 3.4);
  }

  private updateCamera(dt: number) {
    let wantSpy = false;
    let targetFov = 70;

    if (this.mode === 'FREE_ROAM') {
      const moving = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => this.keys.has(k));
      const bob = moving ? Math.sin(this.bobPhase) * 0.028 : 0;
      this.tmpA.set(this.player.x, SHIP.deckY + SHIP.eyeHeight + bob, this.player.z);
      this.camera.position.copy(this.tmpA);
      this.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');
      wantSpy = !this.modalOpen && (this.rightMouseDown || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
      targetFov = wantSpy ? 24 : 70;
    } else if (this.mode === 'HELM') {
      // High above the wheel and in front of the wheelhouse, looking forward
      // over the deck and bow for a clear panoramic view of the horizon.
      this.tmpA.set(Math.sin(this.visualTime * 0.32) * 0.09, SHIP.quarterY + 1.74, -6.02);
      this.tmpB.set(0, SHIP.deckY + 2.1, 9.5);
      this.lookLocal(this.tmpA, this.tmpB);
      targetFov = 70;
    } else if (this.mode === 'CANNON' && this.currentCannon) {
      const key = this.currentCannon;
      const def = CANNONS[key];
      const yaw = def.baseYaw + this.cannonOffset;
      const dir = this.barrelDirLocal(yaw, this.cannonElev, this.tmpC);
      const horiz = this.tmpD.set(dir.x, 0, dir.z).normalize();
      const pivot = this.pivotLocalFor(key, this.tmpA);
      const isBow = key === 'bow';
      // Side guns sit close behind and well above the breech so the gunwale and
      // railing stay below the view even when swivelled far aft toward the keg.
      const back = (isBow ? 2.58 : 1.72) + this.recoil * 0.45;
      const bowShift = isBow ? 0.72 : 0;
      const camX = clamp(pivot.x - horiz.x * back + bowShift, -2.85, 2.85);
      const camZ = clamp(pivot.z - horiz.z * back, isBow ? -6.0 : -5.85, isBow ? 6.65 : 6.2);
      const camY = pivot.y + (isBow ? 1.4 : 1.72) - this.recoil * 0.07;
      const tx = pivot.x + dir.x * 18;
      const ty = pivot.y + dir.y * 18;
      const tz = pivot.z + dir.z * 18;
      this.tmpB.set(camX, camY, camZ);
      this.tmpA.set(tx, ty, tz);
      this.lookLocal(this.tmpB, this.tmpA);
      this.camera.rotateZ(Math.sin(this.visualTime * 55) * 0.018 * this.recoil);
      targetFov = isBow ? 66 : 64;
    }

    if (wantSpy !== this.spyglassWasActive) {
      if (wantSpy) this.audio.click();
      this.spyglassWasActive = wantSpy;
    }
    this.spyglassAmount = damp(this.spyglassAmount, wantSpy ? 1 : 0, 11, dt);
    if (Math.abs(this.spyglassAmount - this.lastSpyglassShown) > 0.004 || (this.spyglassAmount < 0.004 && this.lastSpyglassShown > 0.004)) {
      this.lastSpyglassShown = this.spyglassAmount;
      this.ui.setSpyglass(this.spyglassAmount);
    }

    const prevFov = this.camera.fov;
    this.camera.fov = damp(this.camera.fov, targetFov, 13, dt);
    if (Math.abs(this.camera.fov - prevFov) > 0.0005) {
      this.camera.updateProjectionMatrix();
    }

    if (this.shake > 0.001) {
      this.camera.position.x += randRange(-1, 1) * this.shake * 0.18;
      this.camera.position.y += randRange(-1, 1) * this.shake * 0.14;
      this.camera.position.z += randRange(-1, 1) * this.shake * 0.18;
      this.camera.rotateZ(randRange(-1, 1) * this.shake * 0.026);
      this.shake = Math.max(0, this.shake - dt * 2.1);
    }

    this.updateDots();
    this.updateHorizonWatch(dt);
  }

  private hideDots() {
    for (const dot of this.dots) dot.visible = false;
  }

  private updateDots() {
    const show = this.mode === 'CANNON' && this.currentCannon !== null && !this.pendingEnding && !this.kegExploded && !this.modalOpen;
    if (!show || !this.currentCannon) {
      this.hideDots();
      return;
    }
    const def = CANNONS[this.currentCannon];
    const yaw = def.baseYaw + this.cannonOffset;
    // tmpD holds the barrel direction until the velocity is built in tmpC.
    const dirLocal = this.barrelDirLocal(yaw, this.cannonElev, this.tmpD);
    const pivot = this.pivotLocalFor(this.currentCannon, this.tmpB);
    this.tmpA.copy(pivot).addScaledVector(dirLocal, CANNON_MUZZLE_OFFSET);
    this.shipRig.group.localToWorld(this.tmpA);
    this.tmpC.copy(dirLocal).applyQuaternion(this.shipRig.group.quaternion).multiplyScalar(CANNON_SPEED + (this.act >= 3 ? 1.5 : 0));

    for (let i = 0; i < DOT_COUNT; i++) {
      const t = 0.085 + (i + 1) * 0.1;
      this.tmpD.copy(this.tmpA).addScaledVector(this.tmpC, t);
      this.tmpD.y += 0.5 * GRAVITY * t * t;
      const dot = this.dots[i];
      const water = this.ocean.waveHeight(this.tmpD.x, this.tmpD.z);
      if (this.tmpD.y < water + 0.1 && t > 0.3) {
        dot.visible = false;
        continue;
      }
      dot.position.copy(this.tmpD);
      dot.scale.setScalar(1.0 - i * 0.045);
      dot.visible = true;
    }
  }

  private updateHUD(dt: number) {
    void dt;
    this.ui.setCompass(this.heading);
    const hp = Math.ceil(this.hull);
    if (hp !== this.lastHullShown) {
      this.lastHullShown = hp;
      this.ui.setHull(this.hull, this.maxHull);
    }
    if (this.countdownActive) this.ui.setCountdown(this.countdown);

    if (this.mode === 'CANNON' && this.currentCannon) {
      if (this.reload > 0) {
        const progress = clamp(1 - this.reload / this.reloadDuration, 0, 1);
        const pct = Math.round(progress * 100);
        if (pct !== this.lastReloadShown) {
          this.lastReloadShown = pct;
          this.ui.setReload(progress);
        }
      } else if (this.lastReloadShown !== -2) {
        this.lastReloadShown = -2;
        this.ui.setReload(null);
      }
    } else if (this.lastReloadShown !== -2) {
      this.lastReloadShown = -2;
      this.ui.setReload(null);
    }

    if (this.mode === 'FREE_ROAM') {
      const near = this.findNearest();
      const label = near ? near.label : null;
      if (label !== this.lastPrompt) {
        this.lastPrompt = label;
        this.ui.setPrompt(label);
      }
    } else if (this.lastPrompt !== null) {
      this.lastPrompt = null;
      this.ui.setPrompt(null);
    }
  }

  private findNearest(): Interactable | null {
    const list: Interactable[] = [
      { id: 'helm', label: 'Take the helm', x: SHIP.helmStation.x, z: SHIP.helmStation.z, range: 1.3 },
      { id: 'port', label: 'Man the port cannon', x: CANNONS.port.stationX, z: CANNONS.port.stationZ, range: 1.38 },
      { id: 'starboard', label: 'Man the starboard cannon', x: CANNONS.starboard.stationX, z: CANNONS.starboard.stationZ, range: 1.38 },
      { id: 'bow', label: 'Man the bow swivel cannon', x: CANNONS.bow.stationX, z: CANNONS.bow.stationZ, range: 1.4 },
      { id: 'hatch', label: this.act >= 3 ? 'Inspect the cargo hatch' : 'Try the cargo hatch', x: SHIP.hatch.x, z: SHIP.hatch.interactZ, range: 1.45 },
    ];
    if (this.manifestActive) {
      list.push({ id: 'manifest', label: 'Inspect the floating manifest crate', x: -2.55, z: 0.95, range: 1.55 });
    }
    if (this.bottleActive) {
      list.push({ id: 'bottle', label: 'Read the message in a bottle', x: -2.55, z: 5.2, range: 1.55 });
    }
    let best: Interactable | null = null;
    let bestDist = Infinity;
    for (const item of list) {
      const d = Math.hypot(this.player.x - item.x, this.player.z - item.z);
      if (d <= item.range && d < bestDist) {
        best = item;
        bestDist = d;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------
  // Interactions, documents, and story progression
  // ------------------------------------------------------------------

  private handleInteract() {
    if (this.mode === 'HELM' || this.mode === 'CANNON') {
      this.leaveStation();
      return;
    }
    const near = this.findNearest();
    if (!near) return;
    if (near.id === 'helm') {
      this.enterStation('HELM');
    } else if (near.id === 'port' || near.id === 'starboard' || near.id === 'bow') {
      this.enterStation('CANNON', near.id);
    } else if (near.id === 'hatch') {
      this.inspectHatch();
    } else if (near.id === 'manifest') {
      this.readManifest('crate');
    } else if (near.id === 'bottle') {
      this.readBottle();
    }
  }

  private enterStation(mode: 'HELM' | 'CANNON', cannon?: CannonKey) {
    if (mode === 'CANNON' && !cannon) return;
    this.preStation = { x: this.player.x, z: this.player.z, yaw: this.player.yaw, pitch: this.player.pitch };
    this.keys.clear();
    this.rightMouseDown = false;
    this.lastPrompt = null;
    this.ui.setPrompt(null);

    if (mode === 'HELM') {
      this.player.x = SHIP.helmStation.x;
      this.player.z = SHIP.helmStation.z;
      this.currentCannon = null;
      this.mode = 'HELM';
      this.ui.setMode('HELM');
      this.ui.setReload(null);
      this.lastReloadShown = -2;
    } else if (cannon) {
      const def = CANNONS[cannon];
      this.player.x = def.stationX;
      this.player.z = def.stationZ;
      this.currentCannon = cannon;
      this.cannonOffset = 0;
      this.cannonElev = CANNON_DEFAULT_ELEV;
      this.reload = 0;
      this.lastReloadShown = -1;
      this.recoil = 0;
      this.applyCannonPose();
      this.mode = 'CANNON';
      this.ui.setMode('CANNON');
      this.ui.toast(`${def.label} manned. A/D swivel · W/S elevate · Click or Space to fire.`, 3600);
    }
    this.audio.ui();
  }

  private leaveStation() {
    if (this.mode !== 'HELM' && this.mode !== 'CANNON') return;
    this.mode = 'FREE_ROAM';
    this.currentCannon = null;
    this.reload = 0;
    this.lastReloadShown = -2;
    this.ui.setReload(null);
    this.hideDots();
    this.keys.clear();
    this.rightMouseDown = false;
    this.player.x = clamp(this.preStation.x, SHIP.bounds.minX, SHIP.bounds.maxX);
    this.player.z = clamp(this.preStation.z, SHIP.bounds.minZ, SHIP.bounds.maxZ);
    this.player.yaw = this.preStation.yaw;
    this.player.pitch = this.preStation.pitch;
    this.ui.setMode('FREE_ROAM');
    this.audio.ui();
  }

  private inspectHatch() {
    if (this.act < 3) {
      this.audio.creak();
      this.ui.toast('The cargo hatch is barred from the inside. The Captain keeps the key.', 3200);
      return;
    }
    this.readManifest('hatch');
  }

  private readManifest(source: 'crate' | 'hatch') {
    this.audio.paperRustle(true);
    const first = !this.manifestRead;
    if (first) {
      this.manifestRead = true;
      this.ui.setClues(this.cluesFound());
      this.manifestActive = false;
      this.manifestRig.group.visible = false;
      if (this.act === 3) {
        this.pendingManifestAdvance = true;
        this.audio.creak();
      }
    }
    this.openModal({
      eyebrow: source === 'crate' ? 'Flotsam · Act III' : 'Cargo Hatch · Below Deck',
      title: source === 'crate' ? 'Manifest #44' : 'Cargo Hatch',
      body: MANIFEST_TEXT,
      foot:
        source === 'crate'
          ? 'The crate’s glow fades as you pocket the page. Those ships are not raiders.'
          : 'The iron bars have worked themselves loose. Someone wanted the gunner to read this.',
      tone: 'manifest',
    });
  }

  private readBottle() {
    if (!this.bottleActive) return;
    this.audio.paperRustle();
    this.bottleActive = false;
    this.bottleRig.group.visible = false;
    this.bottleRespawn = 34;
    if (!this.bottleRead) {
      this.bottleRead = true;
      this.ui.setClues(this.cluesFound());
    }
    this.openModal({
      eyebrow: 'Flotsam · Message in a Bottle',
      title: 'A Note from M. Barnaby',
      body: BOTTLE_TEXT,
      foot: 'The green glass glows faintly in your hand. You tuck the note into your coat.',
      tone: 'bottle',
    });
  }

  private openModal(content: ModalContent) {
    this.modalOpen = true;
    this.keys.clear();
    this.rightMouseDown = false;
    this.spyglassWasActive = false;
    this.spyglassAmount = 0;
    this.lastSpyglassShown = 0;
    this.ui.setSpyglass(0);
    this.lastPrompt = null;
    this.ui.setPrompt(null);
    this.ui.showModal(content);
    this.releasePointer();
  }

  private closeModal() {
    if (!this.modalOpen) return;
    this.modalOpen = false;
    this.ui.hideModal();
    if (this.pendingManifestAdvance && this.act === 3) {
      this.advanceTimer = 1.8;
      this.advanceToAct = 4;
      this.ui.setObjective('The manifest is true. The “raiders” are a rescue fleet. Brace yourself.');
    }
    this.pendingManifestAdvance = false;
    if (this.isActive()) this.requestLock();
    this.audio.ui();
  }

  private cluesFound() {
    return (this.manifestRead ? 1 : 0) + (this.bottleRead ? 1 : 0);
  }

  private bark(eyebrow: string, text: string, duration = 8500, lookTime = 4.2) {
    this.ui.showOrder(eyebrow, text, duration);
    this.audio.bell();
    this.captainLookTimer = lookTime;
  }

  private startAct(n: ActNumber, immediateWeather = false) {
    this.clearEntities();
    this.effects.clear();
    this.act = n;
    this.actTime = 0;
    this.advanceTimer = 0;
    this.advanceToAct = null;
    this.pendingEnding = null;
    this.pendingManifestAdvance = false;
    this.manifestActive = false;
    this.manifestRig.group.visible = false;
    this.countdownActive = false;
    this.ui.setCountdown(null);
    this.ui.setTargetHealth(null, null);
    this.ocean.setAct(n, immediateWeather);
    this.ui.setAct(n);

    if (n === 1) {
      this.order1Given = false;
      this.ui.setObjective('Stand by for the Captain’s orders.');
      this.ui.hideOrder();
    } else if (n === 2) {
      this.order2Given = false;
      this.spawnEnemy('sloop');
      this.ui.setObjective('A lantern-lit sloop is closing through the mist.');
      this.ui.toast('The fog thickens. Something with a lantern is out there.', 3600);
    } else if (n === 3) {
      this.order3Given = false;
      this.creakTimer = 2.4;
      if (!this.manifestRead) {
        this.manifestActive = true;
        this.stationPoint(-1.4, -5.2, this.manifestPos);
        this.ui.setObjective('Inspect the glowing Manifest Crate by the port rail — or check the Cargo Hatch.');
      } else {
        this.ui.setObjective('Check the loose Cargo Hatch near the mast.');
      }
      this.ui.toast('Rain and lightning. The Cargo Hatch is rattling.', 3600);
    } else {
      this.kegExploded = false;
      this.mutinyDone = false;
      this.shipRig.keg.group.visible = true;
      this.shipRig.captain.visible = true;
      this.creakTimer = 3.5;
      this.countdown = 25;
      this.countdownActive = true;
      this.ui.setCountdown(this.countdown);
      this.spawnEnemy('frigate');
      this.ui.setObjective('Sink the rescue frigate — or turn a cannon on the Captain’s Powder Keg.');
      this.bark('Act IV · Captain’s Orders', 'THEIR RESCUE FLEET! FIRE AT WILL—SINK THEM ALL!', 9500, 6.5);
      this.ui.toast('25 seconds. Four shots sink the frigate. Or one shot at the glowing red keg.', 5200);
      this.audio.creak();
    }
  }

  private updateStory(dt: number) {
    if (this.act === 1) {
      if (!this.order1Given && this.actTime >= 4) {
        this.order1Given = true;
        this.spawnBarrels();
        this.ui.setObjective('Sink the 3 supply barrels.');
        this.bark(
          'Act I · Captain’s Orders',
          'Test the iron, gunner! Man a cannon [E] and sink those three supply barrels.',
          9000,
          5,
        );
        this.ui.toast('Three supply barrels bob ahead. Find a cannon marked [E].', 4200);
      }
    } else if (this.act === 2) {
      if (!this.order2Given && this.actTime >= 0.95) {
        this.order2Given = true;
        this.bark('Act II · Captain’s Orders', "Privateer raiders off the bow! Sink 'em before they close in!", 9000, 5.5);
      }
    } else if (this.act === 3) {
      if (!this.order3Given && this.actTime >= 1.5) {
        this.order3Given = true;
        this.bark(
          'Act III · Captain’s Orders',
          'The storm’s on us! A glowing manifest crate is drifting off the port rail—inspect it, or check the Cargo Hatch!',
          9500,
          5.5,
        );
        this.ui.toast('Look for a glow by the port rail. The Cargo Hatch is near the mast.', 4200);
      }
    } else if (this.act === 4) {
      if (this.countdownActive && !this.pendingEnding) {
        this.countdown -= dt;
        if (this.countdown <= 0) {
          this.countdown = 0;
          this.countdownActive = false;
          this.triggerCaptainJustice();
          return;
        }
      }
    }

    if (this.advanceTimer > 0) {
      this.advanceTimer -= dt;
      if (this.advanceTimer <= 0) {
        const next = this.advanceToAct;
        this.advanceToAct = null;
        if (next) {
          this.startAct(next);
          return;
        }
      }
    }

    this.updateBarrels(dt);
    this.updateEnemies(dt);
    this.updateBalls(dt);
    if (this.mode === 'ENDING') return;
    this.updateFloatingProps(dt);
    this.updateWhale(dt);
    this.effects.update(dt);
  }

  // ------------------------------------------------------------------
  // Supply barrels, cannon fire, and projectiles
  // ------------------------------------------------------------------

  private makeBarrel() {
    const group = new THREE.Group();
    const visual = new THREE.Group();
    group.add(visual);
    const body = standard('#8a5a34');
    const band = standard('#c23b2e', { emissive: '#5e100b', emissiveIntensity: 0.25 });
    const top = standard('#a87443');
    const addCyl = (parent: THREE.Object3D, rt: number, rb: number, h: number, mat: THREE.Material, y: number) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 8), mat);
      mesh.position.y = y;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    addCyl(visual, 0.44, 0.5, 1.05, body, 0.55);
    addCyl(visual, 0.49, 0.51, 0.12, band, 0.2);
    addCyl(visual, 0.47, 0.48, 0.12, band, 0.9);
    addCyl(visual, 0.36, 0.4, 0.08, top, 1.1);
    attachModel(group, 'barrel.glb', { height: 1.05, rotateY: 0.2 }, () => {
      visual.visible = false;
    });
    const pole = addCyl(group, 0.026, 0.026, 0.95, top, 1.58);
    pole.castShadow = false;
    const flagMat = new THREE.MeshStandardMaterial({
      color: '#ffd27a',
      emissive: '#ffb347',
      emissiveIntensity: 1.15,
      side: THREE.DoubleSide,
      flatShading: true,
    });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.28), flagMat);
    flag.position.set(0.24, 1.86, 0);
    flag.castShadow = false;
    group.add(flag);
    return group;
  }

  private spawnBarrels() {
    const defs = [
      { f: 16.5, r: -4.2, phase: 0.2 },
      { f: 20.5, r: 0.8, phase: 2.1 },
      { f: 24.5, r: 5.0, phase: 4.0 },
    ];
    for (const d of defs) {
      const group = this.makeBarrel();
      this.scene.add(group);
      const at = this.stationPoint(d.f, d.r, this.tmpA, this.heading);
      group.position.set(at.x, this.ocean.waveHeight(at.x, at.z) + 0.12, at.z);
      this.barrels.push({ group, active: true, hp: 1, anchorHeading: this.heading, stationF: d.f, stationR: d.r, phase: d.phase });
    }
  }

  private updateBarrels(dt: number) {
    const t = this.visualTime;
    for (const b of this.barrels) {
      if (!b.active) continue;
      this.stationPoint(b.stationF, b.stationR, this.tmpA, b.anchorHeading);
      const p = b.group.position;
      const dx = this.tmpA.x - p.x;
      const dz = this.tmpA.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.02) {
        const step = Math.min(dist, 8.6 * dt);
        p.x += (dx / dist) * step;
        p.z += (dz / dist) * step;
      }
      p.y = this.ocean.waveHeight(p.x, p.z) + 0.1 + Math.sin(t * 1.8 + b.phase) * 0.06;
      b.group.rotation.set(Math.sin(t * 1.3 + b.phase) * 0.12, b.phase + t * 0.05, Math.sin(t * 1.5 + b.phase) * 0.15, 'YXZ');
    }
  }

  private destroyBarrel(barrel: BarrelEntity) {
    barrel.active = false;
    barrel.group.visible = false;
    const at = barrel.group.position;
    this.tmpA.set(at.x, at.y + 0.55, at.z);
    this.effects.woodHit(this.tmpA, 0.95);
    this.effects.splash(at, 0.8);
    this.hitstop = Math.max(this.hitstop, 0.045);
    this.audio.woodHit();
    this.audio.splash();
    const remaining = this.barrels.filter((b) => b.active).length;
    if (remaining > 0) {
      this.ui.setObjective(`Sink the supply barrels — ${remaining} of 3 remain.`);
    } else {
      this.ui.setObjective('All three barrels shattered. The mist stirs ahead…');
      this.ui.toast('Direct hit! All three supply barrels are gone.', 3200);
      this.advanceTimer = 1.7;
      this.advanceToAct = 2;
    }
  }

  private spawnBall(owner: 'player' | 'enemy', pos: THREE.Vector3, vel: THREE.Vector3, damage = 0) {
    let ball = this.ballPool.find((b) => !b.active);
    if (!ball) ball = this.ballPool[0];
    ball.active = true;
    ball.owner = owner;
    ball.vx = vel.x;
    ball.vy = vel.y;
    ball.vz = vel.z;
    ball.life = 0;
    ball.damage = damage;
    ball.spinX = randRange(-5, 5);
    ball.spinZ = randRange(-5, 5);
    ball.mesh.material = owner === 'player' ? this.playerBallMat : this.enemyBallMat;
    ball.mesh.position.copy(pos);
    ball.mesh.scale.setScalar(owner === 'player' ? 0.85 : 1.08);
    ball.mesh.visible = true;
    return ball;
  }

  private deactivateBall(ball: BallEntity) {
    ball.active = false;
    ball.mesh.visible = false;
  }

  private firePlayerCannon() {
    if (this.mode !== 'CANNON' || !this.currentCannon || this.pendingEnding || this.kegExploded) return;
    if (this.reload > 0) {
      this.audio.click();
      return;
    }
    const def = CANNONS[this.currentCannon];
    const yaw = def.baseYaw + this.cannonOffset;
    const dirLocal = this.barrelDirLocal(yaw, this.cannonElev, this.tmpA);
    const pivot = this.pivotLocalFor(this.currentCannon, this.tmpB);
    this.tmpC.copy(pivot).addScaledVector(dirLocal, CANNON_MUZZLE_OFFSET);
    this.shipRig.group.localToWorld(this.tmpC);
    const muzzle = this.tmpC;
    const dirWorld = this.tmpD.copy(dirLocal).applyQuaternion(this.shipRig.group.quaternion).normalize();
    const velocity = dirWorld.clone().multiplyScalar(CANNON_SPEED + (this.act >= 3 ? 1.5 : 0));
    this.spawnBall('player', muzzle, velocity);
    this.shotsFired += 1;
    this.reloadDuration = this.act >= 3 ? 1.75 : 2.5;
    this.reload = this.reloadDuration;
    this.lastReloadShown = -1;
    this.recoil = 1;
    this.shake = Math.max(this.shake, 0.2);
    this.hitstop = Math.max(this.hitstop, 0.04);
    this.applyCannonPose();
    this.effects.muzzle(muzzle, dirWorld);
    this.audio.cannon();
    this.ui.setReload(0);
  }

  private updateBalls(dt: number) {
    for (const ball of this.ballPool) {
      if (!ball.active) continue;
      ball.life += dt;
      ball.vy += GRAVITY * dt;
      const p = ball.mesh.position;
      p.x += ball.vx * dt;
      p.y += ball.vy * dt;
      p.z += ball.vz * dt;
      ball.mesh.rotation.x += ball.spinX * dt;
      ball.mesh.rotation.z += ball.spinZ * dt;

      let consumed = false;
      if (ball.owner === 'player') {
        // The Captain’s powder keg is a fair target only in Act 4.
        if (this.act === 4 && !this.kegExploded && !this.pendingEnding) {
          this.tmpA.set(SHIP.keg.x, SHIP.keg.targetY, SHIP.keg.z);
          this.shipRig.group.localToWorld(this.tmpA);
          const reach = SHIP.keg.radius + 0.25;
          if (p.distanceToSquared(this.tmpA) <= reach * reach) {
            this.shotsHit += 1;
            this.deactivateBall(ball);
            this.triggerMutiny();
            consumed = true;
          }
        }
        if (!consumed) {
          for (const b of this.barrels) {
            if (!b.active) continue;
            const bp = b.group.position;
            this.tmpA.set(bp.x, bp.y + 0.6, bp.z);
            if (p.distanceToSquared(this.tmpA) <= 1.5 * 1.5) {
              this.shotsHit += 1;
              this.deactivateBall(ball);
              this.destroyBarrel(b);
              consumed = true;
              break;
            }
          }
        }
        if (!consumed) {
          for (const e of this.enemies) {
            if (e.dying) continue;
            this.tmpA.copy(e.group.position);
            this.tmpA.y += e.centerHeight;
            const reach = e.radius + 0.25;
            if (p.distanceToSquared(this.tmpA) <= reach * reach) {
              this.shotsHit += 1;
              this.effects.woodHit(p, e.kind === 'frigate' ? 1.5 : 1);
              this.hitstop = Math.max(this.hitstop, 0.055);
              this.audio.woodHit();
              this.deactivateBall(ball);
              this.hitEnemy(e, 25);
              consumed = true;
              break;
            }
          }
        }
      } else {
        // Incoming shot against the player's hull.
        const cy = this.shipY + 1.3;
        const dx = p.x - this.shipPos.x;
        const dy = p.y - cy;
        const dz = p.z - this.shipPos.z;
        if (dx * dx + dy * dy + dz * dz <= 3.75 * 3.75) {
          this.effects.woodHit(p, 0.85);
          this.audio.hullHit();
          this.deactivateBall(ball);
          this.damageHull(ball.damage);
          consumed = true;
          if (this.mode === 'ENDING') return;
        }
      }
      if (consumed) continue;

      const water = this.ocean.waveHeight(p.x, p.z);
      const dx = p.x - this.shipPos.x;
      const dz = p.z - this.shipPos.z;
      if (p.y <= water + 0.06) {
        p.y = water + 0.06;
        this.effects.splash(p, ball.owner === 'enemy' ? 1.25 : 1);
        if (dx * dx + dz * dz < 70 * 70) this.audio.splash();
        this.deactivateBall(ball);
      } else if (ball.life > 9 || dx * dx + dz * dz > 170 * 170) {
        this.deactivateBall(ball);
      }
    }
  }

  // ------------------------------------------------------------------
  // Enemy ships: emergence, buoyancy, telegraph, and return fire
  // ------------------------------------------------------------------

  private dampAngle(current: number, target: number, lambda: number, dt: number) {
    let diff = (target - current + Math.PI) % (Math.PI * 2);
    if (diff < 0) diff += Math.PI * 2;
    diff -= Math.PI;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  private spawnEnemy(kind: EnemyKind) {
    const rig = buildEnemyShip(kind);
    const group = rig.group;
    const anchorHeading = this.heading;
    const sloop = kind === 'sloop';
    const stationF = sloop ? 33 : 34;
    const stationR = sloop ? -5.5 : 2.5;
    const spawnF = sloop ? 44 : 45;
    const spawnR = sloop ? -7.5 : 5.0;
    this.stationPoint(spawnF, spawnR, this.tmpA, anchorHeading);
    group.position.set(this.tmpA.x, this.ocean.waveHeight(this.tmpA.x, this.tmpA.z), this.tmpA.z);
    const startHeading = anchorHeading + (sloop ? -0.28 : 0.22);
    group.rotation.set(0, startHeading, 0, 'YXZ');
    this.scene.add(group);

    const enemy: EnemyEntity = {
      id: ++this.enemyId,
      kind,
      rig,
      group,
      hp: sloop ? 50 : 100,
      maxHp: sloop ? 50 : 100,
      name: sloop ? 'Privateer Sloop' : 'Rescue Frigate',
      radius: sloop ? 2.7 : 4.2,
      centerHeight: sloop ? 1.0 : 1.7,
      anchorHeading,
      stationF,
      stationR,
      speed: 7.8,
      interval: sloop ? 6 : 3.5,
      damage: sloop ? 12 : 22,
      flightTime: sloop ? 2.2 : 1.9,
      spread: sloop ? 2.8 : 2.2,
      cooldown: sloop ? 3.8 : 2.4,
      fuse: null,
      fuseSide: 'starboard',
      dying: false,
      sinkT: 0,
      smokeTimer: 0,
      heading: startHeading,
    };
    this.enemies.push(enemy);
    this.ui.setTargetHealth(enemy.name, 1);
    return enemy;
  }

  private updateEnemies(dt: number) {
    const t = this.visualTime;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const g = e.group;
      const sloop = e.kind === 'sloop';

      if (e.dying) {
        e.sinkT += dt;
        e.smokeTimer -= dt;
        if (e.smokeTimer <= 0) {
          e.smokeTimer = sloop ? 0.18 : 0.11;
          this.tmpA.copy(g.position);
          this.tmpA.y += Math.max(-0.5, e.centerHeight - e.sinkT * 0.35);
          this.effects.wetSparks(this.tmpA);
        }
        const wave = this.ocean.waveHeight(g.position.x, g.position.z);
        g.position.y = wave - 0.2 - Math.max(0, e.sinkT - 0.15) * 1.35;
        g.rotation.set(
          e.sinkT * 0.22,
          e.heading,
          Math.min(1.15, e.sinkT * 0.55) * (sloop ? -1 : 1),
          'YXZ',
        );
        g.updateMatrixWorld(true);
        if (e.sinkT > 2.75) {
          this.disposeGroup(g);
          this.enemies.splice(i, 1);
        }
        continue;
      }

      // Keep station relative to the sea and the player's translation.
      this.stationPoint(e.stationF, e.stationR, this.tmpA, e.anchorHeading);
      const dx = this.tmpA.x - g.position.x;
      const dz = this.tmpA.z - g.position.z;
      const dist = Math.hypot(dx, dz);
      const stationYaw = e.anchorHeading + (sloop ? -0.28 : 0.22);
      let desiredHeading = stationYaw;
      if (dist > 0.9) {
        const step = Math.min(dist, e.speed * dt);
        g.position.x += (dx / dist) * step;
        g.position.z += (dz / dist) * step;
        if (dist > 4) desiredHeading = Math.atan2(dx, dz);
      }
      e.heading = this.dampAngle(e.heading, desiredHeading, 1.5, dt);

      // Bob, pitch, and roll on the same waves as the player.
      const fx = Math.sin(e.heading);
      const fz = Math.cos(e.heading);
      const rx = Math.cos(e.heading);
      const rz = -Math.sin(e.heading);
      const halfL = sloop ? 3.0 : 5.4;
      const halfW = sloop ? 1.25 : 2.0;
      const px = g.position.x;
      const pz = g.position.z;
      const hC = this.ocean.waveHeight(px, pz);
      const hB = this.ocean.waveHeight(px + fx * halfL, pz + fz * halfL);
      const hS = this.ocean.waveHeight(px - fx * halfL, pz - fz * halfL);
      const hP = this.ocean.waveHeight(px - rx * halfW, pz - rz * halfW);
      const hSt = this.ocean.waveHeight(px + rx * halfW, pz + rz * halfW);
      const targetY = (hB + hS + hP + hSt + 2 * hC) / 6 + (sloop ? 0.14 : 0.3);
      const targetPitch = -Math.atan2(hB - hS, halfL * 2) * 0.72;
      const targetRoll = Math.atan2(hP - hSt, halfW * 2) * 0.72;
      g.position.y = damp(g.position.y, targetY, 3.3, dt);
      g.rotation.set(
        damp(g.rotation.x, targetPitch, 2.6, dt),
        e.heading,
        damp(g.rotation.z, targetRoll, 2.6, dt),
        'YXZ',
      );
      g.updateMatrixWorld(true);

      // Lanterns and halos burn brighter through the storm murk.
      const storm = clamp(this.ocean.storm, 0, 1);
      e.rig.lanternGlowMat.opacity = 0.5 + storm * 0.5 + Math.sin(t * 7 + e.id) * 0.07;
      e.rig.lanternGlow.scale.setScalar((sloop ? 2.4 : 3.2) * (1 + storm * 0.7));
      e.rig.lanternLight.intensity = (sloop ? 26 : 42) * (1 + storm * 0.95);

      // Firing is frozen once an ending is in motion.
      if (this.pendingEnding) {
        e.fuse = null;
        e.rig.fuse.port.visible = false;
        e.rig.fuse.starboard.visible = false;
        continue;
      }

      if (e.fuse !== null) {
        e.fuse -= dt;
        const side = e.fuseSide;
        const fuseGroup = e.rig.fuse[side];
        fuseGroup.visible = true;
        const stormBoost = 1 + clamp(this.ocean.storm, 0, 1) * 0.65;
        const flick = (0.9 + 0.3 * Math.sin(t * 46 + e.id)) * stormBoost;
        fuseGroup.scale.setScalar(flick);
        e.rig.fuseMat[side].opacity = 0.72 + 0.28 * Math.sin(t * 39 + e.id * 2);
        if (e.fuse <= 0) {
          fuseGroup.visible = false;
          e.fuse = null;
          // The 1.2 s fuse is part of the firing interval, so shots land about
          // every 6 s (sloop) or 3.5 s (frigate).
          e.cooldown = Math.max(0.8, e.interval - 1.2);
          this.enemyFire(e, side);
        }
      } else {
        e.cooldown -= dt;
        if (e.cooldown <= 0) {
          const sideVecX = Math.cos(e.heading);
          const sideVecZ = -Math.sin(e.heading);
          const toPlayerX = this.shipPos.x - g.position.x;
          const toPlayerZ = this.shipPos.z - g.position.z;
          e.fuseSide = toPlayerX * sideVecX + toPlayerZ * sideVecZ >= 0 ? 'starboard' : 'port';
          e.fuse = 1.2;
          e.rig.fuse.port.visible = e.fuseSide === 'port';
          e.rig.fuse.starboard.visible = e.fuseSide === 'starboard';
        }
      }
    }
  }

  private enemyFire(enemy: EnemyEntity, side: 'port' | 'starboard') {
    enemy.group.updateMatrixWorld(true);
    const start = enemy.rig.fuse[side].getWorldPosition(new THREE.Vector3());
    const T = enemy.flightTime;
    const target = this.tmpA.set(this.shipPos.x, this.shipY + 1.35, this.shipPos.z);
    target.addScaledVector(this.shipVelocity, T * 0.92);
    target.x += randRange(-enemy.spread, enemy.spread);
    target.z += randRange(-enemy.spread, enemy.spread);
    const vel = new THREE.Vector3(
      (target.x - start.x) / T,
      (target.y - start.y - 0.5 * GRAVITY * T * T) / T,
      (target.z - start.z) / T,
    );
    this.spawnBall('enemy', start, vel, enemy.damage);
    const dir = vel.clone().normalize();
    this.effects.muzzle(start, dir);
    this.audio.cannon();
  }

  private hitEnemy(e: EnemyEntity, dmg: number) {
    if (e.dying) return;
    e.hp = Math.max(0, e.hp - dmg);
    if (e.hp > 0) {
      this.ui.setTargetHealth(e.name, e.hp / e.maxHp);
      this.ui.toast(`${e.name} hull: ${e.hp} / ${e.maxHp}`, 1900);
      return;
    }

    e.dying = true;
    e.sinkT = 0;
    e.smokeTimer = 0;
    e.fuse = null;
    e.rig.fuse.port.visible = false;
    e.rig.fuse.starboard.visible = false;
    const at = this.tmpA.copy(e.group.position);
    at.y += e.centerHeight;
    this.effects.explosion(at, e.kind === 'frigate' ? 2.0 : 1.25);
    this.audio.explosion();
    this.shake = Math.max(this.shake, e.kind === 'frigate' ? 0.55 : 0.35);
    this.ui.setTargetHealth(null, null);
    this.hideDots();

    if (e.kind === 'sloop') {
      this.ui.setObjective('The privateer sloop is going down!');
      this.ui.toast('Direct hit! The sloop is sinking.', 2600);
      this.advanceTimer = 2.2;
      this.advanceToAct = 3;
    } else {
      this.ui.setObjective('The rescue frigate is sinking!');
      this.ui.toast('The frigate is going down. The Captain will remember this.', 3000);
      this.countdownActive = false;
      this.ui.setCountdown(null);
      this.pendingEnding = { kind: 'loyal', timer: 2.1 };
    }
  }

  // ------------------------------------------------------------------
  // Damage, endings, pause, and run lifecycle
  // ------------------------------------------------------------------

  private damageHull(amount: number) {
    if (!this.isActive() || this.modalOpen || this.pendingEnding || this.hull <= 0) return;
    this.hull = Math.max(0, this.hull - amount);
    this.lastHullShown = Math.ceil(this.hull);
    this.ui.setHull(this.hull, this.maxHull);
    this.ui.damage();
    this.shake = Math.max(this.shake, 0.65);
    this.hitstop = Math.max(this.hitstop, 0.05);
    this.ui.toast(`Hull hit! −${amount} HP`, 1800);
    if (this.hull <= 0) this.finishRun('sunk');
  }

  private triggerMutiny() {
    if (this.act !== 4 || this.kegExploded || this.pendingEnding) return;
    this.kegExploded = true;
    this.mutinyDone = true;
    this.countdownActive = false;
    this.ui.setCountdown(null);
    this.ui.setTargetHealth(null, null);
    this.ui.setObjective('The powder keg is lit!');
    this.hideDots();
    // Slow-motion beat before the Broken Chain summary card.
    this.pendingEnding = { kind: 'mutiny', timer: 0.62 };
    this.slowmo = 1.05;
    this.keys.clear();
    this.rightMouseDown = false;
    this.reload = 0;
    this.lastReloadShown = -2;
    this.ui.setReload(null);

    this.shipRig.captain.visible = false;
    this.shipRig.keg.group.visible = false;
    this.tmpA.set(SHIP.keg.x, SHIP.keg.targetY, SHIP.keg.z);
    this.shipRig.group.localToWorld(this.tmpA);
    this.effects.kegBlast(this.tmpA, 1.25);
    this.audio.explosion();
    this.audio.woodHit();
    this.ui.flash(1);
    this.shake = 1.75;
  }

  private triggerCaptainJustice() {
    if (this.act !== 4 || this.pendingEnding) return;
    this.audio.bell();
    this.ui.flash(0.35);
    this.finishRun('captain');
  }

  private finishRun(kind: EndingKind) {
    if (this.mode === 'ENDING') return;
    const info = ENDINGS[kind];
    this.lastEnding = kind;
    this.mode = 'ENDING';
    this.pendingEnding = null;
    this.countdownActive = false;
    this.currentCannon = null;
    this.keys.clear();
    this.rightMouseDown = false;
    this.modalOpen = false;
    this.hideDots();
    this.releasePointer();
    this.audio.setCreaking(false);

    this.ui.hideModal();
    this.ui.hidePause();
    this.ui.hideOrder();
    this.ui.setSpyglass(0);
    this.ui.setReload(null);
    this.ui.setPrompt(null);
    this.ui.setCountdown(null);
    this.ui.setTargetHealth(null, null);
    this.ui.setMode('ENDING');
    this.ui.showHud(false);

    this.ui.showEnding(info, {
      time: this.runTime,
      shots: this.shotsFired,
      hits: this.shotsHit,
      clues: this.cluesFound(),
      ending: info.title,
      endingKind: kind,
      hull: Math.max(0, Math.ceil(this.hull)),
    });
    this.audio.ui();
  }

  private handleEndingPrimary() {
    const kind = this.lastEnding;
    this.audio.unlock();
    if (kind && ENDINGS[kind].canRetry) {
      this.retryAct();
    } else {
      this.startRun();
    }
  }

  private pauseGame() {
    if (!this.isActive()) return;
    this.pausedFrom = this.mode as ActiveMode;
    this.mode = 'PAUSED';
    this.keys.clear();
    this.rightMouseDown = false;
    this.spyglassWasActive = false;
    this.spyglassAmount = 0;
    this.lastSpyglassShown = 0;
    this.ui.setSpyglass(0);
    this.lastPrompt = null;
    this.ui.setPrompt(null);
    this.ui.setMode('PAUSED');
    this.ui.showPause();
    this.releasePointer();
  }

  private resumeGame() {
    if (this.mode !== 'PAUSED') return;
    this.mode = this.pausedFrom;
    this.lastFrameTime = performance.now();
    this.ui.hidePause();
    this.ui.setMode(this.mode);
    this.requestLock();
    this.audio.ui();
  }

  private startRun() {
    this.audio.unlock();
    this.ui.hideMenu();
    this.ui.hideEnding();
    this.ui.hidePause();
    this.ui.hideModal();
    this.modalOpen = false;
    this.pendingManifestAdvance = false;
    this.pendingEnding = null;
    this.clearEntities();
    this.effects.clear();

    this.act = 1;
    this.actTime = 0;
    this.runTime = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.hull = 100;
    this.maxHull = 100;
    this.lastHullShown = -1;
    this.manifestRead = false;
    this.bottleRead = false;
    this.lastEnding = null;
    this.order1Given = false;
    this.order2Given = false;
    this.order3Given = false;
    this.manifestActive = false;
    this.bottleActive = true;
    this.bottleRespawn = 999;
    this.countdown = 25;
    this.countdownActive = false;
    this.advanceTimer = 0;
    this.advanceToAct = null;
    this.kegExploded = false;
    this.mutinyDone = false;
    this.captainLookTimer = 0;
    this.creakTimer = 5;
    this.horizonLookTime = 0;
    this.whaleCooldown = 0;
    this.whaleActive = false;
    this.whale.group.visible = false;
    this.reload = 0;
    this.recoil = 0;
    this.shake = 0;
    this.hitstop = 0;
    this.slowmo = 0;
    this.currentCannon = null;
    this.lastReloadShown = -2;
    this.cannonOffset = 0;
    this.cannonElev = CANNON_DEFAULT_ELEV;
    this.lastPrompt = null;
    this.spyglassAmount = 0;
    this.spyglassWasActive = false;
    this.lastSpyglassShown = 0;
    this.ui.setSpyglass(0);

    this.heading = 0;
    this.shipPos.set(0, 0, 0);
    this.shipVelocity.set(0, 0, 0);
    this.shipY = 0;
    this.shipPitch = 0;
    this.shipRoll = 0;
    this.steerInput = 0;
    this.player = { x: SHIP.start.x, z: SHIP.start.z, yaw: Math.PI, pitch: -0.05 };
    this.preStation = { ...this.player };
    this.bobPhase = 0;
    this.keys.clear();
    this.rightMouseDown = false;

    this.mode = 'FREE_ROAM';
    this.pausedFrom = 'FREE_ROAM';
    this.shipRig.group.visible = true;
    this.shipRig.keg.group.visible = true;
    this.shipRig.captain.visible = true;
    this.resetPropPositions();

    this.ocean.setAct(1, true);
    this.audio.setStorm(0);
    this.lastStormSound = 0;
    this.audio.setCreaking(true);
    this.ocean.lightningEnabled = false;

    this.ui.showHud(true);
    this.ui.setMode('FREE_ROAM');
    this.ui.setHull(100, 100);
    this.ui.setClues(0);
    this.ui.setTargetHealth(null, null);
    this.ui.setPrompt(null);
    this.ui.setReload(null);
    this.ui.setCountdown(null);
    this.ui.setClues(0);
    this.camera.fov = 70;
    this.camera.updateProjectionMatrix();

    this.startAct(1);
    this.requestLock();
    this.audio.ui();
  }

  private retryAct() {
    const act = this.act;
    this.audio.unlock();
    this.ui.hideEnding();
    this.ui.hideModal();
    this.ui.hidePause();
    this.modalOpen = false;
    this.pendingManifestAdvance = false;
    this.pendingEnding = null;
    this.lastEnding = null;
    this.clearEntities();
    this.effects.clear();

    this.hull = this.maxHull;
    this.lastHullShown = -1;
    this.reload = 0;
    this.recoil = 0;
    this.shake = 0;
    this.currentCannon = null;
    this.lastReloadShown = -2;
    this.cannonOffset = 0;
    this.cannonElev = CANNON_DEFAULT_ELEV;
    this.countdown = 25;
    this.countdownActive = false;
    this.advanceTimer = 0;
    this.advanceToAct = null;
    this.keys.clear();
    this.rightMouseDown = false;
    this.spyglassAmount = 0;
    this.spyglassWasActive = false;
    this.lastSpyglassShown = 0;
    this.ui.setSpyglass(0);
    this.player = { x: SHIP.start.x, z: SHIP.start.z, yaw: Math.PI, pitch: -0.05 };
    this.preStation = { ...this.player };
    this.bobPhase = 0;
    this.kegExploded = false;
    this.mutinyDone = false;
    this.shipRig.keg.group.visible = true;
    this.shipRig.captain.visible = true;
    this.captainLookTimer = 0;
    this.horizonLookTime = 0;
    this.whaleCooldown = 0;
    this.whaleActive = false;
    this.whale.group.visible = false;
    this.manifestActive = false;
    this.manifestRig.group.visible = false;
    this.lastPrompt = null;

    this.mode = 'FREE_ROAM';
    this.pausedFrom = 'FREE_ROAM';
    this.ui.showHud(true);
    this.ui.setMode('FREE_ROAM');
    this.ui.setHull(this.hull, this.maxHull);
    this.ui.setClues(this.cluesFound());
    this.ui.setPrompt(null);
    this.ui.setReload(null);
    this.ui.setCountdown(null);
    this.ui.hideOrder();
    this.camera.fov = 70;
    this.camera.updateProjectionMatrix();

    this.startAct(act, true);
    this.audio.setCreaking(true);
    this.requestLock();
    this.audio.ui();
  }

  private enterMenu(initial = false) {
    this.clearEntities();
    this.effects.clear();
    this.pendingEnding = null;
    this.pendingManifestAdvance = false;
    this.modalOpen = false;
    this.advanceTimer = 0;
    this.advanceToAct = null;
    this.countdownActive = false;
    this.lastEnding = null;
    this.mode = 'MENU';
    this.pausedFrom = 'FREE_ROAM';
    this.keys.clear();
    this.rightMouseDown = false;
    this.currentCannon = null;
    this.reload = 0;
    this.recoil = 0;
    this.shake = 0;
    this.hitstop = 0;
    this.slowmo = 0;
    this.steerInput = 0;
    this.lastPrompt = null;
    this.lastReloadShown = -2;
    this.lastStormSound = 0;
    this.spyglassAmount = 0;
    this.spyglassWasActive = false;
    this.lastSpyglassShown = 0;
    this.ui.setSpyglass(0);

    this.act = 1;
    this.kegExploded = false;
    this.mutinyDone = false;
    this.manifestRead = false;
    this.bottleRead = false;
    this.manifestActive = false;
    this.bottleActive = false;
    this.bottleRespawn = 999;
    this.whaleActive = false;
    this.whale.group.visible = false;
    this.horizonLookTime = 0;
    this.whaleCooldown = 0;
    this.captainLookTimer = 0;

    this.shipRig.keg.group.visible = true;
    this.shipRig.captain.visible = true;
    this.shipRig.hatch.glowMat.opacity = 0;
    this.shipRig.hatch.light.intensity = 0;
    this.shipRig.hatch.lid.rotation.x = 0;
    this.shipRig.hatch.lid.position.y = 0.16;
    this.shipRig.hatch.bars.position.y = 0.13;
    this.shipRig.keg.bandMat.emissiveIntensity = 0.22;
    this.shipRig.keg.light.intensity = 0;
    this.shipRig.keg.fuseMat.emissiveIntensity = 0;

    this.heading = 0;
    this.shipPos.set(0, 0, 0);
    this.shipVelocity.set(0, 0, 0);
    this.shipY = 0;
    this.shipPitch = 0;
    this.shipRoll = 0;
    this.player = { x: SHIP.start.x, z: SHIP.start.z, yaw: Math.PI, pitch: -0.05 };
    this.preStation = { ...this.player };

    this.ocean.setMenu(true);
    this.audio.setStorm(0);
    this.audio.setCreaking(false);
    this.releasePointer();

    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();
    this.ui.showMenu();
    this.ui.setMode('MENU');
    if (!initial) this.audio.ui();
  }

  private clearEntities() {
    for (const e of this.enemies) this.disposeGroup(e.group);
    this.enemies = [];
    for (const b of this.barrels) this.disposeGroup(b.group);
    this.barrels = [];
    for (const ball of this.ballPool) {
      ball.active = false;
      ball.mesh.visible = false;
    }
    this.manifestActive = false;
    this.manifestRig.group.visible = false;
  }

  private disposeGroup(root: THREE.Object3D) {
    root.userData.disposed = true;
    root.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          const std = mat as THREE.MeshStandardMaterial;
          std.map?.dispose();
          mat.dispose();
        }
      }
    });
    root.removeFromParent();
  }

  private resetPropPositions() {
    this.stationPoint(3.8, -6.8, this.duckPos, this.heading);
    this.stationPoint(5.2, -4.65, this.bottlePos, this.heading);
    this.stationPoint(-1.4, -5.2, this.manifestPos, this.heading);
    this.duckPos.y = 0;
    this.bottlePos.y = 0;
    this.manifestPos.y = 0;
    this.duckRig.group.visible = false;
    this.bottleRig.group.visible = false;
    this.manifestRig.group.visible = false;
  }
}
