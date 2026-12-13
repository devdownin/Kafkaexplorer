// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CameraTransition, createPointerHoverThrottle } from './webglSupport';

describe('createPointerHoverThrottle', () => {
  it('coalesces high-frequency events and sub-threshold micro-movements', () => {
    const throttle = createPointerHoverThrottle(32, 4);

    // First sample is always accepted
    expect(throttle.shouldSample(100, 100, 1000)).toBe(true);
    // Too soon (< 32ms) even with large movement -> rejected
    expect(throttle.shouldSample(140, 140, 1015)).toBe(false);
    // Enough time (>= 32ms) but tiny movement (< 4px) -> rejected
    expect(throttle.shouldSample(101, 102, 1050)).toBe(false);
    // Enough time and enough movement -> accepted
    expect(throttle.shouldSample(110, 100, 1050)).toBe(true);

    throttle.reset();
    expect(throttle.shouldSample(110, 100, 1055)).toBe(true);
  });
});

describe('CameraTransition', () => {
  it('interpolates camera position and target smoothly and supports cancel', () => {
    const tr = new CameraTransition();
    const cam = new THREE.PerspectiveCamera();
    const target = new THREE.Vector3(0, 0, 0);

    tr.start(
      new THREE.Vector3(0, 0, 10),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(10, 20, 10),
      new THREE.Vector3(0, 2, 0),
      0.4,
    );
    expect(tr.isActive).toBe(true);
    expect(tr.step(0.2, cam, target)).toBe(true);
    // Cubic ease-out at t=0.5 is 0.875
    expect(cam.position.x).toBeCloseTo(8.75, 2);
    expect(target.y).toBeCloseTo(1.75, 2);

    expect(tr.step(0.2, cam, target)).toBe(true);
    expect(tr.isActive).toBe(false);
    expect(cam.position.x).toBeCloseTo(10, 2);
    expect(tr.step(0.1, cam, target)).toBe(false);

    tr.start(cam.position, target, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), 0.3);
    tr.cancel();
    expect(tr.isActive).toBe(false);
  });
});
