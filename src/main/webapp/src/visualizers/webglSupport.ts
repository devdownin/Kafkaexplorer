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
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    }
    return false;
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
 * World width of a scene label. The labels were 3.4 to 4.4 units wide, which at the default
 * camera drew a topic name about sixty pixels across: present, and unreadable.
 */
export const LABEL_WIDTH = 7;

/**
 * Creates a crisp, lightweight billboard label sprite backed by an offscreen 2D CanvasTexture.
 * Returns null in non-browser / jsdom environments where 2D canvas context is unavailable.
 */
export function createTextSprite(
  text: string,
  accentColor = '#00f0ff',
  scaleWidth = 4.2,
): THREE.Sprite | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const label = text.length > 32 ? `${text.slice(0, 31)}…` : text;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Dark translucent pill background with subtle accent border
  ctx.fillStyle = 'rgba(6, 11, 20, 0.84)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(8, 12, canvas.width - 16, canvas.height - 24, 16);
  ctx.fill();
  ctx.stroke();

  // Left accent dot
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(34, canvas.height / 2, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#e6f1ff';
  ctx.font = '600 28px "JetBrains Mono", monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 54, canvas.height / 2 + 1, canvas.width - 74);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scaleWidth, scaleWidth * (canvas.height / canvas.width), 1);
  sprite.renderOrder = 20;
  return sprite;
}

/** Computes target camera world position for ISOMETRIC (35.264° X, 45° Y), TOP_DOWN, or FREE preset. */
export function computeCameraPresetPosition(
  mode: CameraMode,
  distance: number,
  target: THREE.Vector3 = new THREE.Vector3(0, 0, 0),
): THREE.Vector3 {
  if (mode === 'TOP_DOWN') {
    return new THREE.Vector3(target.x, target.y + distance * 1.25, target.z + 0.01);
  }
  if (mode === 'ISOMETRIC') {
    // True isometric angle: elevation ~35.264 deg, azimuth 45 deg
    const horizontal = distance * Math.cos(THREE.MathUtils.degToRad(35.264));
    const y = distance * Math.sin(THREE.MathUtils.degToRad(35.264));
    return new THREE.Vector3(
      target.x + horizontal * Math.SQRT1_2,
      target.y + y,
      target.z + horizontal * Math.SQRT1_2,
    );
  }
  return new THREE.Vector3(target.x + distance * 0.7, target.y + distance * 0.55, target.z + distance * 0.85);
}

/** Position a camera according to ISOMETRIC (35.264° X, 45° Y), TOP_DOWN, or FREE preset. */
export function applyCameraPreset(
  camera: THREE.PerspectiveCamera,
  mode: CameraMode,
  distance: number,
  target: THREE.Vector3 = new THREE.Vector3(0, 0, 0),
): void {
  camera.position.copy(computeCameraPresetPosition(mode, distance, target));
  camera.lookAt(target);
}

/** Smooth cubic ease-out camera & OrbitControls target interpolator (~320 ms). */
export class CameraTransition {
  private active = false;
  private elapsed = 0;
  private duration = 0.32;
  private readonly startPos = new THREE.Vector3();
  private readonly endPos = new THREE.Vector3();
  private readonly startTarget = new THREE.Vector3();
  private readonly endTarget = new THREE.Vector3();

  get isActive(): boolean {
    return this.active;
  }

  start(
    fromPos: THREE.Vector3,
    fromTarget: THREE.Vector3,
    toPos: THREE.Vector3,
    toTarget: THREE.Vector3,
    durationSec = 0.32,
  ): void {
    this.startPos.copy(fromPos);
    this.startTarget.copy(fromTarget);
    this.endPos.copy(toPos);
    this.endTarget.copy(toTarget);
    this.elapsed = 0;
    this.duration = Math.max(0.05, durationSec);
    this.active = true;
  }

  cancel(): void {
    this.active = false;
  }

  step(dt: number, camera: THREE.Camera, controlsTarget?: THREE.Vector3): boolean {
    if (!this.active) return false;
    this.elapsed += Math.max(0, dt);
    const t = Math.min(1, this.elapsed / this.duration);
    const eased = 1 - Math.pow(1 - t, 3);
    camera.position.lerpVectors(this.startPos, this.endPos, eased);
    if (controlsTarget) {
      controlsTarget.lerpVectors(this.startTarget, this.endTarget, eased);
      camera.lookAt(controlsTarget);
    } else {
      camera.lookAt(this.endTarget);
    }
    if (t >= 1) {
      this.active = false;
    }
    return true;
  }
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
