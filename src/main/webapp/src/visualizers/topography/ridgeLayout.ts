// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import * as THREE from 'three';
import type { CameraMode } from '../types';
import { RIDGE_COLUMNS, type RidgeField } from './RidgeField';

/** World width of the time axis. */
export const RIDGE_SPAN = 32;
/** How far a ridge's face goes below its own zero line, so a flat one still draws a line. */
export const RIDGE_DROP = 0.3;

const ELEVATION = THREE.MathUtils.degToRad(40);
/**
 * How far a full-height peak rises, in rows. Past one it starts to cover the row behind it, and
 * at two a quiet topic behind a busy one was never seen at all.
 */
const OVERLAP = 1.25;

/** Screen area the scene must fit in, in CSS pixels from the canvas' top left. */
export interface ScreenRect { left: number; top: number; right: number; bottom: number }

export interface RidgeLayout { spacing: number; height: number }

/**
 * Row spacing and peak height that fill an area of this shape. The depth follows the screen
 * instead of the number of rows: four ridges or forty take the same space, and neither runs off
 * the edge.
 */
export function layoutRidges(rows: number, widthPx: number, heightPx: number): RidgeLayout {
  const total = RIDGE_SPAN * Math.min(2.2, Math.max(0.25, heightPx / Math.max(1, widthPx)));
  const spacing = total / (Math.sin(ELEVATION) * (Math.max(1, rows) - 1 + OVERLAP));
  const height = Math.min(OVERLAP * spacing * Math.tan(ELEVATION), (0.45 * total) / Math.cos(ELEVATION));
  return { spacing, height };
}

/** Depth of a row: the first one is at the back, so the list reads from top to bottom. */
export function rowDepth(row: number, rows: number, spacing: number): number {
  return (row - (rows - 1) / 2) * spacing;
}

export function columnX(column: number): number {
  return (column / (RIDGE_COLUMNS - 1) - 0.5) * RIDGE_SPAN;
}

/** What is left of the canvas around the controls (`topInset` px of them), the names and the legend. */
export function screenRect(width: number, height: number, topInset: number): ScreenRect {
  const narrow = width < 640;
  return narrow
    ? { left: 12, right: width - 12, top: topInset + 16, bottom: height - 96 }
    : { left: 200, right: width - 185, top: topInset + 12, bottom: height - 72 };
}

export function cameraDirection(mode: CameraMode): THREE.Vector3 {
  const azimuth = mode === 'ANGLED' ? THREE.MathUtils.degToRad(28) : 0;
  const flat = Math.cos(ELEVATION);
  return new THREE.Vector3(Math.sin(azimuth) * flat, Math.sin(ELEVATION), Math.cos(azimuth) * flat);
}

/**
 * Places the camera so the whole scene fits `rect`, whatever the direction. The old camera stood
 * at a distance guessed from the row count, and the scene ran off three sides of the page.
 */
export function fitCamera(
  camera: THREE.PerspectiveCamera,
  mode: CameraMode,
  layout: RidgeLayout,
  rows: number,
  viewport: { width: number; height: number },
  rect: ScreenRect,
): THREE.Vector3 {
  const direction = cameraDirection(mode);
  const depth = Math.abs(rowDepth(0, rows, layout.spacing));
  const corners: THREE.Vector3[] = [];
  for (const x of [-RIDGE_SPAN / 2, RIDGE_SPAN / 2]) {
    corners.push(new THREE.Vector3(x, -RIDGE_DROP, depth), new THREE.Vector3(x, layout.height, -depth));
    corners.push(new THREE.Vector3(x, layout.height, depth), new THREE.Vector3(x, -RIDGE_DROP, -depth));
  }
  const target = new THREE.Vector3();
  let distance = 90;
  const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const wantW = Math.max(40, rect.right - rect.left);
  const wantH = Math.max(40, rect.bottom - rect.top);
  const v = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  for (let i = 0; i < 12; i++) {
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const corner of corners) {
      v.copy(corner).project(camera);
      const x = (v.x + 1) / 2 * viewport.width;
      const y = (1 - v.y) / 2 * viewport.height;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const worldPerPx = (2 * distance * halfFov) / viewport.height;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    target.addScaledVector(right, ((minX + maxX) / 2 - (rect.left + rect.right) / 2) * worldPerPx);
    target.addScaledVector(up, -((minY + maxY) / 2 - (rect.top + rect.bottom) / 2) * worldPerPx);
    distance *= Math.max((maxX - minX) / wantW, (maxY - minY) / wantH);
  }
  camera.position.copy(target).addScaledVector(direction, distance);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  return target;
}

export interface TimeGuide { column: number; label: string }

const GUIDE_STEPS_S = [5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];

function ago(seconds: number): string {
  if (seconds < 60) return `−${seconds} s`;
  return seconds % 60 === 0 ? `−${seconds / 60} min` : `−${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** Where the time axis is marked: round durations before the newest tick, from real timestamps. */
export function timeGuides(field: RidgeField): TimeGuide[] {
  const last = RIDGE_COLUMNS - 1;
  const newest = field.timestampAt(last);
  if (newest === null) return [];
  let first = last;
  while (first > 0 && field.timestampAt(first - 1) !== null) first -= 1;
  const guides: TimeGuide[] = [{ column: last, label: 'latest' }];
  if (first === last) return guides;
  const perColumn = (newest - (field.timestampAt(first) ?? newest)) / (last - first);
  if (perColumn <= 0) return guides;
  const windowS = (perColumn * last) / 1000;
  const step = GUIDE_STEPS_S.find(s => windowS / s <= 5) ?? GUIDE_STEPS_S[GUIDE_STEPS_S.length - 1];
  for (let s = step; s <= windowS; s += step) {
    guides.push({ column: last - (s * 1000) / perColumn, label: ago(s) });
  }
  return guides;
}
