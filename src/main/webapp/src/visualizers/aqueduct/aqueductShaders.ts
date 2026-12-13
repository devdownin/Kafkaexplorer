// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { AQUEDUCT_LENGTH, MAX_AQUEDUCT_LANES } from './aqueductLayout';

/**
 * GPU Instanced particle vertex shader for Bioluminescent Aqueduct.
 * Animates up to 32k+ particles on the GPU with backpressure congestion slowdown,
 * sinusoidal turbulence and Cyan -> Amber -> Incandescent Orange color transition.
 */
export const AQUEDUCT_PARTICLE_VERTEX = /* glsl */ `
  #define MAX_LANES ${MAX_AQUEDUCT_LANES}

  attribute float aProgress;
  attribute float aLaneIndex;
  attribute float aSpeed;
  attribute float aSeed;

  uniform float uTime;
  // Packed per-lane state (x=laneZ, y=rate, z=backpressure, w=dlqRate) — 64 vec4 slots instead of 256
  uniform vec4 uLaneState[MAX_LANES];

  varying float vBackpressure;
  varying float vIsDlq;

  void main() {
    int lane = int(clamp(aLaneIndex, 0.0, float(MAX_LANES - 1)));
    vec4 st = uLaneState[lane];
    float laneZ = st.x;
    float rate = st.y;
    float bp = st.z;
    float dlq = st.w;

    // Activate only a fraction of particles proportional to normalized throughput;
    // clip inactive instances outside NDC in the vertex shader to avoid fragment discard & Early-Z loss.
    float threshold = clamp(rate, 0.03, 1.0);
    float isActive = step(aSeed, threshold);
    if (isActive < 0.5) {
      vBackpressure = 0.0;
      vIsDlq = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    // Advance along the aqueduct [0..1], slowing drastically inside the backpressure zone
    float rawProg = fract(aProgress + uTime * aSpeed * (0.25 + rate * 0.95));
    float jamStart = 1.0 - bp * 0.42;
    float inJam = smoothstep(jamStart - 0.05, jamStart + 0.05, rawProg);
    float progress = mix(rawProg, jamStart + (rawProg - jamStart) * (1.0 - bp * 0.55), inJam);

    float halfLen = ${(AQUEDUCT_LENGTH / 2).toFixed(2)};
    float x = mix(-halfLen, halfLen, progress);
    float zJitter = (fract(aSeed * 37.13) - 0.5) * 0.62;
    float yBase = 0.30 + fract(aSeed * 19.7) * 0.24;

    // Turbulence and vertical fluid accumulation against the sluice gate
    float turb = inJam * bp * sin(uTime * 6.5 + aSeed * 25.0) * 0.14;
    float pileY = inJam * bp * 0.35;

    // Divert a small fraction of particles toward the lateral DLQ spillway when dlq > 0
    float dlqBranch = step(0.92, aSeed) * step(0.01, dlq) * smoothstep(0.45, 0.75, rawProg);
    float z = laneZ + zJitter + turb + dlqBranch * 1.1;
    float y = yBase + pileY + dlqBranch * 0.45;

    vBackpressure = inJam * bp;
    vIsDlq = dlqBranch;

    // Elongate active particles along X into crisp bioluminescent light streaks that compress under backpressure
    float scaleX = (1.1 + rate * 1.4) * (1.0 - inJam * bp * 0.45);
    float scaleYZ = 0.52 + rate * 0.22;
    vec3 transformed = vec3(position.x * scaleX, position.y * scaleYZ, position.z * scaleYZ) + vec3(x, y, z);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
  }
`;

export const AQUEDUCT_PARTICLE_FRAGMENT = /* glsl */ `
  varying float vBackpressure;
  varying float vIsDlq;

  void main() {
    vec3 cyan = vec3(0.0, 0.94, 1.0);
    vec3 amber = vec3(1.0, 0.60, 0.0);
    vec3 orange = vec3(1.0, 0.20, 0.0);
    vec3 crimson = vec3(1.0, 0.0, 0.27);

    vec3 flowColor = vBackpressure < 0.5
      ? mix(cyan, amber, vBackpressure * 2.0)
      : mix(amber, orange, (vBackpressure - 0.5) * 2.0);
    vec3 finalColor = mix(flowColor, crimson, vIsDlq);
    gl_FragColor = vec4(finalColor * 0.62, 0.42);
  }
`;

/** Lightweight Fresnel glass channel shader (0.15 center, 0.65 glowing cyan rim). */
export const AQUEDUCT_GLASS_VERTEX = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

export const AQUEDUCT_GLASS_FRAGMENT = /* glsl */ `
  uniform vec3 uRimColor;
  uniform float uHighlight;

  varying vec3 vNormalWorld;
  varying vec3 vViewDir;

  void main() {
    float ndotv = abs(dot(normalize(vNormalWorld), normalize(vViewDir)));
    float fresnel = pow(1.0 - clamp(ndotv, 0.0, 1.0), 2.4);
    float alpha = mix(0.14, 0.65, fresnel) + uHighlight * 0.2;
    vec3 col = mix(uRimColor * 0.55, uRimColor * 1.4, fresnel + uHighlight * 0.4);
    gl_FragColor = vec4(col, clamp(alpha, 0.08, 0.85));
  }
`;
