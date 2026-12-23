// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { CompactTopographyTick } from '../types';
import { RIDGE_COLUMNS, RidgeField, type RidgeRow } from './RidgeField';
import { fitText, placeLabels, type AnnotatedRow } from './ridgeAnnotations';
import { RIDGE_SPAN, fitCamera, layoutRidges, rowDepth, screenRect, timeGuides } from './ridgeLayout';

const compact = (timestamp: number): CompactTopographyTick => ({
  timestamp, windowSizeTicks: 120, partitionIndex: ['a:0'],
  metrics: { throughputNormalized: [0], throughputRawMsgSec: [1], lagHeatIndex: [0], lagRawOffsets: [0], isUnderReplicated: [0] },
});

describe('ridge layout', () => {
  it.each([
    ['FRONT', 1160, 820, 8], ['FRONT', 1160, 820, 24], ['FRONT', 390, 700, 12], ['FRONT', 1900, 600, 1],
    ['ANGLED', 1160, 820, 24],
  ] as const)('keeps every corner of a %s scene inside a %ix%i canvas with %i ridges', (mode, width, height, rows) => {
    const rect = screenRect(width, height, 56);
    const layout = layoutRidges(rows, rect.right - rect.left, rect.bottom - rect.top);
    const camera = new THREE.PerspectiveCamera(10, width / height, 10, 3000);
    camera.updateProjectionMatrix();
    fitCamera(camera, mode, layout, rows, { width, height }, rect);
    const xs: number[] = [];
    for (const row of [0, rows - 1]) for (const x of [-1, 1]) for (const y of [0, layout.height]) {
      const v = new THREE.Vector3(x * RIDGE_SPAN / 2, y, rowDepth(row, rows, layout.spacing)).project(camera);
      const px = (v.x + 1) / 2 * width;
      const py = (1 - v.y) / 2 * height;
      xs.push(px);
      expect(px).toBeGreaterThan(rect.left - 2);
      expect(px).toBeLessThan(rect.right + 2);
      expect(py).toBeGreaterThan(rect.top - 2);
      expect(py).toBeLessThan(rect.bottom + 2);
    }
    // And it uses the room: the scene is not a stamp in the middle of the page.
    if (mode === 'FRONT') expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan((rect.right - rect.left) * 0.8);
  });

  it('marks round durations before the newest tick', () => {
    const field = new RidgeField();
    expect(timeGuides(field)).toEqual([]);
    field.load(Array.from({ length: 40 }, (_, i) => compact(1_000_000 + i * 1000)));
    const guides = timeGuides(field);
    expect(guides.map(g => g.label)).toEqual(['latest', '−30 s', '−1 min', '−1 min 30 s']);
    expect(guides[1].column).toBeCloseTo(RIDGE_COLUMNS - 1 - 30);
  });

  it('never lays a label over another, and keeps the ones that matter', () => {
    const at = (y: number, over: Partial<RidgeRow>): AnnotatedRow => ({
      start: { x: 0, y }, end: { x: 1, y },
      row: {
        key: 'k', topic: 't', partitionId: 0, aggregated: false, rate: 0, lag: 0, heat: 0,
        underReplicated: false, dlqActive: false, lagMeasured: true, ...over,
      },
    });
    const rows = [at(0, { rate: 900 }), at(6, { heat: 0.9 }), at(12, { rate: 50 }), at(40, {})];
    expect(placeLabels(rows, -1, -1)).toEqual([1, 3]);
    expect(placeLabels(rows, 2, -1)).toEqual([2, 3]);
  });

  it('cuts a long name in the middle, where topics of one team are alike', () => {
    const measure = (s: string) => s.length;
    expect(fitText('team.orders.shipped', 30, measure)).toBe('team.orders.shipped');
    expect(fitText('team.orders.shipped', 11, measure)).toBe('team.…ipped');
  });
});
