// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import * as THREE from 'three';

/** Detect WebGL2 availability without leaving a dangling context. */
export function isWebGL2Available(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Recursively dispose geometries, materials, and sprite textures on a Three.js hierarchy. */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const spriteMat = mat as THREE.SpriteMaterial;
        if (spriteMat.map) spriteMat.map.dispose();
        mat.dispose();
      }
    }
  });
}

/**
 * Coalesces high-frequency pointermove events (120–240 Hz) before expensive 3D raycasting
 * and React tooltip state updates: skips samples faster than `minIntervalMs` or smaller than
 * `minDeltaPx` movement.
 */
export function createPointerHoverThrottle(minIntervalMs = 32, minDeltaPx = 4): {
  shouldSample: (clientX: number, clientY: number, nowMs?: number) => boolean;
  reset: () => void;
} {
  let lastTime = -Infinity;
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  return {
    shouldSample(clientX: number, clientY: number, nowMs = performance.now()): boolean {
      if (nowMs - lastTime < minIntervalMs) return false;
      if (!Number.isNaN(lastX) && Math.hypot(clientX - lastX, clientY - lastY) < minDeltaPx) {
        return false;
      }
      lastTime = nowMs;
      lastX = clientX;
      lastY = clientY;
      return true;
    },
    reset(): void {
      lastTime = -Infinity;
      lastX = Number.NaN;
      lastY = Number.NaN;
    },
  };
}
