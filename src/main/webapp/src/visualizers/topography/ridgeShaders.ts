// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

/**
 * One vertical ribbon per ridge, its top edge at the measured rate. Colour is spent on one fact
 * only, how far behind the consumers are; a ridge that keeps up stays slate.
 */
export const RIDGE_VERTEX = /* glsl */ `
  precision highp sampler2D;
  attribute float aRow;

  uniform sampler2D uField;
  uniform int uFirstColumn;
  uniform int uColumns;
  uniform float uRows;
  uniform float uSpacing;
  uniform float uHeight;
  uniform float uDrop;
  uniform float uCeiling;
  uniform bool uLog;

  varying float vY;
  varying float vTop;
  varying float vHeat;
  varying float vMeasured;
  varying float vRow;

  void main() {
    int column = (int(uv.x * float(uColumns - 1) + 0.5) + uFirstColumn) % uColumns;
    vec4 cell = texelFetch(uField, ivec2(column, int(aRow + 0.5)), 0);
    float h = uLog ? log(1.0 + cell.r) / log(1.0 + uCeiling) : cell.r / uCeiling;
    vTop = min(1.0, h) * uHeight;
    vY = uv.y > 0.5 ? vTop : -uDrop;
    vHeat = cell.g;
    vMeasured = cell.a;
    vRow = aRow;
    float z = (aRow - (uRows - 1.0) * 0.5) * uSpacing;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, vY, z, 1.0);
  }
`;

export const RIDGE_FRAGMENT = /* glsl */ `
  uniform float uHeight;
  uniform float uLinePx;
  uniform float uSelected;
  uniform float uHovered;
  uniform vec3 uBackground;
  uniform vec3 uCalm;
  uniform vec3 uWarning;
  uniform vec3 uCritical;
  uniform float uHeatWarning;

  varying float vY;
  varying float vTop;
  varying float vHeat;
  varying float vMeasured;
  varying float vRow;

  void main() {
    // A tick that did not carry this partition is a gap in the ridge, not a rate of zero.
    if (vMeasured < 0.999) discard;

    float heat = clamp(vHeat, 0.0, 1.0);
    vec3 tone = heat < uHeatWarning
      ? mix(uCalm, uWarning, smoothstep(uHeatWarning * 0.6, uHeatWarning, heat))
      : mix(uWarning, uCritical, (heat - uHeatWarning) / (1.0 - uHeatWarning));

    float picked = max(1.0 - step(0.5, abs(vRow - uSelected)), 0.6 * (1.0 - step(0.5, abs(vRow - uHovered))));

    // A line of constant width in pixels, whatever the height of the ridge under it.
    float below = vTop - vY;
    float px = below / max(1e-6, length(vec2(dFdx(below), dFdy(below))));
    float width = uLinePx * (1.0 + 0.5 * picked);
    float line = 1.0 - smoothstep(width - 0.5, width + 0.5, px);

    float lift = clamp(vY / uHeight, 0.0, 1.0);
    vec3 face = mix(uBackground, tone, 0.05 + 0.26 * sqrt(lift) + 0.10 * picked);
    vec3 crest = mix(tone, vec3(1.0), 0.55 * picked);
    gl_FragColor = vec4(mix(face, crest, line), mix(0.8, 1.0, line));
  }
`;
