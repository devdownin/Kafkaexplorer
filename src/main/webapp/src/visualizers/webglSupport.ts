// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { CameraMode } from './types';

/** Detect WebGL2 availability without leaving a dangling context. */
export function isWebGL2Available(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    return gl !== null;
  } catch {
    return false;
  }
}

export interface BloomRig {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  renderPass: RenderPass;
  resize(width: number, height: number): void;
  dispose(): void;
}

export function createBloomRig(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
  bloom: { threshold: number; strength: number; radius: number },
): BloomRig {
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, width), Math.max(1, height)),
    bloom.strength,
    bloom.radius,
    bloom.threshold,
  );
  composer.addPass(renderPass);
  composer.addPass(bloomPass);

  return {
    composer,
    bloomPass,
    renderPass,
    resize(w: number, h: number) {
      composer.setSize(Math.max(1, w), Math.max(1, h));
      bloomPass.resolution.set(Math.max(1, w), Math.max(1, h));
    },
    dispose() {
      bloomPass.dispose();
      composer.dispose();
    },
  };
}

/** Recursively dispose geometries and materials on a Three.js hierarchy to prevent GPU VRAM leaks. */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        mat.dispose();
      }
    }
  });
}

/** Position a camera according to ISOMETRIC (35.264° X, 45° Y), TOP_DOWN, or FREE preset. */
export function applyCameraPreset(
  camera: THREE.PerspectiveCamera,
  mode: CameraMode,
  distance: number,
  target: THREE.Vector3 = new THREE.Vector3(0, 0, 0),
): void {
  if (mode === 'TOP_DOWN') {
    camera.position.set(target.x, target.y + distance * 1.25, target.z + 0.01);
  } else if (mode === 'ISOMETRIC') {
    // True isometric angle: elevation ~35.264 deg, azimuth 45 deg
    const horizontal = distance * Math.cos(THREE.MathUtils.degToRad(35.264));
    const y = distance * Math.sin(THREE.MathUtils.degToRad(35.264));
    camera.position.set(
      target.x + horizontal * Math.SQRT1_2,
      target.y + y,
      target.z + horizontal * Math.SQRT1_2,
    );
  } else {
    camera.position.set(target.x + distance * 0.7, target.y + distance * 0.55, target.z + distance * 0.85);
  }
  camera.lookAt(target);
}
