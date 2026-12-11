// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

export const LOOM_MAX_THREADS = 64;
export const LOOM_LENGTH = 22;

/**
 * Warp thread vertex shader: computes standing-wave tension vibration y(x, t) = A * sin(n*pi*x/L) * sin(w*t + phi)
 * directly on the GPU, plus a luminous transverse shockwave during consumer group rebalancing.
 */
export const LOOM_THREAD_VERTEX = /* glsl */ `
  #define MAX_THREADS ${LOOM_MAX_THREADS}

  attribute float aThreadIndex;
  attribute vec3 aTopicColor;

  uniform float uTime;
  uniform float uLag[MAX_THREADS];
  uniform float uRebalance[MAX_THREADS];
  uniform float uThreadZ[MAX_THREADS];
  uniform float uDimmed[MAX_THREADS];

  varying vec3 vColor;
  varying float vLag;
  varying float vShock;
  varying float vDim;

  void main() {
    int idx = int(clamp(aThreadIndex, 0.0, float(MAX_THREADS - 1)));
    float lag = uLag[idx];
    float rebal = uRebalance[idx];
    float zBase = uThreadZ[idx];
    vDim = uDimmed[idx];

    // Normalized position along the thread [0..1]
    float u = uv.x;
    float harmonic = 1.0 + floor(lag * 3.0);
    float amplitude = lag * 0.42 + rebal * 0.32;
    float omega = 5.0 + lag * 18.0;
    float phase = float(idx) * 0.73;

    // Standing wave damped at both ends (ingestion reed & cloth beam)
    float standing = amplitude * sin(harmonic * 3.14159265 * u) * sin(omega * uTime + phase);

    // Transverse shockwave sweeping along the thread during REBALANCING
    float waveFront = fract(uTime * 1.4 + float(idx) * 0.05);
    float shock = rebal * exp(-pow((u - waveFront) * 10.0, 2.0));

    vLag = lag;
    vShock = shock;
    vColor = aTopicColor;

    vec3 pos = vec3(position.x, position.y + standing + shock * 0.22, position.z + zBase);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

export const LOOM_THREAD_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vLag;
  varying float vShock;
  varying float vDim;

  void main() {
    vec3 warm = vec3(1.0, 0.48, 0.08);
    vec3 shockWhite = vec3(1.0, 0.92, 0.65);
    vec3 col = mix(vColor, warm, clamp(vLag * 1.15, 0.0, 1.0));
    col = mix(col, shockWhite, clamp(vShock * 1.2, 0.0, 1.0));
    float alpha = mix(0.95, 0.14, vDim);
    gl_FragColor = vec4(col * (1.1 + vShock * 1.2), alpha);
  }
`;

/**
 * Procedural cross-hatch weaving shader on the Compacted Cloth Beam cylinder.
 * Compacted topics show bright persistent key-state knots; delete topics fade out over retention.
 */
export const LOOM_CLOTH_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const LOOM_CLOTH_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uCompactionMask[6];

  varying vec2 vUv;

  void main() {
    float bandIdx = clamp(floor(vUv.y * 6.0), 0.0, 5.0);
    float isCompact = uCompactionMask[int(bandIdx)];

    // Continuous winding UV scroll
    float scrollU = vUv.x * 16.0 - uTime * 0.85;
    float weaveX = sin(scrollU * 6.28318);
    float weaveY = sin(vUv.y * 60.0 * 3.14159);
    float crossHatch = smoothstep(-0.2, 0.85, weaveX * weaveY);

    vec3 baseCloth = vec3(0.07, 0.12, 0.22);
    vec3 cyanWeft = vec3(0.05, 0.85, 1.0);
    vec3 amberKey = vec3(1.0, 0.72, 0.22);

    // Persistent bright key-state knots for compacted topics; fading weave for delete topics
    float knots = step(0.86, fract(sin(floor(scrollU) * 12.9898 + floor(vUv.y * 36.0) * 78.233) * 43758.5453));
    float fade = mix(0.35 + 0.65 * fract(vUv.x), 1.0, isCompact);

    vec3 col = mix(baseCloth, cyanWeft * 0.65, crossHatch * 0.55 * fade);
    col += amberKey * knots * isCompact * 0.95;

    gl_FragColor = vec4(col, 1.0);
  }
`;
