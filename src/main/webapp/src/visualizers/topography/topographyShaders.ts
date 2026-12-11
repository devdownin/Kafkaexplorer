// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

/**
 * GPU Ridge Map (Joy Plot) shaders reading a single 128x512 RGBA DataTexture:
 * - R = normalized throughput altitude
 * - G = lag heat index (Blue -> Cyan -> Violet -> Magenta)
 * - B = under-replicated / DLQ anomaly pulse
 */
export const TOPOGRAPHY_RIDGE_VERTEX = /* glsl */ `
  attribute float aRowIndex;

  uniform sampler2D uHeightHeatTex;
  uniform float uTimeOffset;
  uniform float uMaxRows;
  uniform float uRowCount;
  uniform float uHeightScale;
  uniform float uZSpacing;

  varying float vHeat;
  varying float vHeight;
  varying float vAnomaly;
  varying float vIsTopEdge;
  varying float vUvX;

  void main() {
    float rowV = (aRowIndex + 0.5) / uMaxRows;
    float sampleU = fract(uv.x + uTimeOffset);

    // 3-tap horizontal smoothing for organic mountain ridges
    float du = 1.0 / 128.0;
    vec4 sL = texture2D(uHeightHeatTex, vec2(fract(sampleU - du), rowV));
    vec4 sC = texture2D(uHeightHeatTex, vec2(sampleU, rowV));
    vec4 sR = texture2D(uHeightHeatTex, vec2(fract(sampleU + du), rowV));

    float h = (sL.r * 0.2 + sC.r * 0.6 + sR.r * 0.2);
    float heat = sC.g;
    float anomaly = sC.b;

    vHeat = heat;
    vHeight = h;
    vAnomaly = anomaly;
    vIsTopEdge = uv.y;
    vUvX = uv.x;

    // uv.y == 0 -> opaque dark skirt base; uv.y == 1 -> displaced mountain ridge crest
    float y = uv.y * (0.08 + h * uHeightScale);
    float z = (aRowIndex - (uRowCount - 1.0) * 0.5) * uZSpacing;

    vec3 displaced = vec3(position.x, y, z);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

export const TOPOGRAPHY_RIDGE_FRAGMENT = /* glsl */ `
  uniform float uTime;

  varying float vHeat;
  varying float vHeight;
  varying float vAnomaly;
  varying float vIsTopEdge;
  varying float vUvX;

  vec3 thermalLut(float t) {
    vec3 blue    = vec3(0.0, 0.40, 1.0);
    vec3 cyan    = vec3(0.0, 0.94, 1.0);
    vec3 violet  = vec3(0.60, 0.0, 1.0);
    vec3 magenta = vec3(1.0, 0.0, 0.40);
    if (t < 0.33) return mix(blue, cyan, t / 0.33);
    if (t < 0.66) return mix(cyan, violet, (t - 0.33) / 0.33);
    return mix(violet, magenta, (t - 0.66) / 0.34);
  }

  void main() {
    vec3 heatColor = thermalLut(clamp(vHeat, 0.0, 1.0));
    vec3 darkOcclusion = vec3(0.02, 0.031, 0.063); // #050810 Unknown Pleasures skirt

    // Crisp neon crest line along the top 8% of the ribbon
    float crest = smoothstep(0.90, 0.985, vIsTopEdge);

    // Subtle topographic contour lines along the slope
    float contours = smoothstep(0.88, 0.96, abs(sin(vIsTopEdge * vHeight * 28.0))) * 0.16;

    vec3 slopeColor = mix(darkOcclusion, heatColor * 0.42, pow(vIsTopEdge, 1.8) * (0.35 + vHeight * 0.65));
    vec3 baseColor = slopeColor + heatColor * contours;

    // Anomaly pulsing dashed crest in amber/red when ISR < replicas or DLQ active
    float pulse = 0.5 + 0.5 * sin(uTime * 9.0 + vUvX * 40.0);
    vec3 crestColor = mix(heatColor * 1.45, vec3(1.0, 0.45, 0.05) * (0.7 + pulse * 0.9), vAnomaly);

    vec3 finalColor = mix(baseColor, crestColor, crest);
    gl_FragColor = vec4(finalColor, 1.0);
  }
`;
