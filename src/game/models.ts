import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface ModelOptions {
  /** Target length along the Z axis (bow/stern). Wins over width and height. */
  length?: number;
  width?: number;
  height?: number;
  /** Yaw applied around the bottom-center pivot. Models face +Z at 0. */
  rotateY?: number;
  x?: number;
  y?: number;
  z?: number;
  flatShading?: boolean;
  tint?: THREE.ColorRepresentation;
}

const templateCache = new Map<string, Promise<THREE.Group | null>>();
let loader: GLTFLoader | null = null;

export function modelUrl(file: string) {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.replace(/\/$/, '')}/models/${file}`;
}

function getLoader() {
  if (!loader) loader = new GLTFLoader();
  return loader;
}

function loadTemplate(file: string) {
  const url = modelUrl(file);
  let pending = templateCache.get(url);
  if (!pending) {
    pending = getLoader()
      .loadAsync(url)
      .then((gltf) => gltf.scene)
      .catch((error) => {
        console.warn(`[models] Could not load ${file}. Keeping the procedural mesh.`, error);
        return null;
      });
    templateCache.set(url, pending);
  }
  return pending;
}

/**
 * Load a GLB and return a clean, self-contained group:
 * - scaled to the target length/width/height
 * - pivoted at the bottom-center so attach points stay simple
 * - facing +Z (game forward) unless rotateY is set
 * - shadows enabled and fog-aware
 * Returns null on any failure so callers keep their procedural fallback.
 */
export async function loadModel(file: string, opts: ModelOptions = {}): Promise<THREE.Group | null> {
  const template = await loadTemplate(file);
  if (!template) return null;

  try {
    const inner = template.clone(true);
    const clonedTextures = new Map<THREE.Texture, THREE.Texture>();

    inner.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry = mesh.geometry.clone();
      const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const mats = srcMats.map((src) => {
        const mat = (src as THREE.MeshStandardMaterial).clone();
        if (mat.map) {
          let tex = clonedTextures.get(mat.map);
          if (!tex) {
            tex = mat.map.clone();
            tex.needsUpdate = true;
            clonedTextures.set(mat.map, tex);
          }
          mat.map = tex;
        }
        if (opts.flatShading !== undefined) mat.flatShading = opts.flatShading;
        if (opts.tint) mat.color = new THREE.Color(opts.tint);
        mat.fog = true;
        mat.needsUpdate = true;
        return mat;
      });
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });

    inner.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(inner);
    if (box.isEmpty()) return null;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    let scale = 1;
    if (opts.length) scale = opts.length / Math.max(0.0001, size.z);
    else if (opts.width) scale = opts.width / Math.max(0.0001, size.x);
    else if (opts.height) scale = opts.height / Math.max(0.0001, size.y);

    // Bottom-center pivot: Y hits 0, X/Z are centered.
    inner.position.set(-center.x, -box.min.y, -center.z);

    const spin = new THREE.Group();
    spin.rotation.y = opts.rotateY ?? 0;
    spin.add(inner);

    const pivot = new THREE.Group();
    pivot.name = `model:${file}`;
    pivot.scale.setScalar(scale);
    pivot.position.set(opts.x ?? 0, opts.y ?? 0, opts.z ?? 0);
    pivot.add(spin);
    return pivot;
  } catch (error) {
    console.warn(`[models] Could not prepare ${file}. Keeping the procedural mesh.`, error);
    return null;
  }
}

/** Attach a normalized model to a parent object. Safe if the parent is removed first. */
export function attachModel(
  parent: THREE.Object3D,
  file: string,
  opts: ModelOptions = {},
  onReady?: (model: THREE.Group) => void,
): Promise<THREE.Group | null> {
  return loadModel(file, opts).then((model) => {
    if (!model) return null;
    if (parent.userData.disposed) {
      disposeObject(model);
      return null;
    }
    parent.add(model);
    onReady?.(model);
    return model;
  });
}

/** Free cloned geometries/materials/textures created for one attached model. */
export function disposeObject(root: THREE.Object3D) {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      std.map?.dispose();
      mat.dispose();
    }
  });
}
