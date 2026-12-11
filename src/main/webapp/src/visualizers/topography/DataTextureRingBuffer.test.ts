// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it } from 'vitest';
import { DataTextureRingBuffer } from './DataTextureRingBuffer';
import type { CompactTopographyTick } from '../types';

describe('DataTextureRingBuffer', () => {
  it('writes circular RGBA columns and advances timeOffset without reallocating', () => {
    const buf = new DataTextureRingBuffer(4, 8);
    const mk = (ts: number, rate: number, heat: number, urp: number): CompactTopographyTick => ({
      timestamp: ts,
      windowSizeTicks: 4,
      partitionIndex: ['payment.transactions:0'],
      metrics: {
        throughputNormalized: [rate],
        throughputRawMsgSec: [rate * 1000],
        lagHeatIndex: [heat],
        lagRawOffsets: [Math.round(heat * 25_000)],
        isUnderReplicated: [urp],
      },
    });

    buf.pushTick(mk(1000, 0.2, 0.1, 0), 'topic', 'log');
    buf.pushTick(mk(2000, 0.8, 0.9, 1), 'topic', 'log');

    expect(buf.rowCount).toBe(1);
    expect(buf.timeOffset).toBeCloseTo(0.5);
    expect(buf.rows[0].topic).toBe('payment.transactions');
    expect(buf.rows[0].underReplicated).toBe(true);

    // Sample the most recent column (fraction ~0.99)
    const latest = buf.sampleAt(0, 0.99);
    expect(latest.height).toBeGreaterThan(0.75);
    expect(latest.heat).toBeGreaterThan(0.85);
    expect(latest.anomaly).toBe(true);
  });

  it('auto-aggregates topics when partition count exceeds 256 and expands a selected topic', () => {
    const buf = new DataTextureRingBuffer(4, 512);
    const partitionIndex: string[] = [];
    const throughputNormalized: number[] = [];
    const throughputRawMsgSec: number[] = [];
    const lagHeatIndex: number[] = [];
    const lagRawOffsets: number[] = [];
    const isUnderReplicated: number[] = [];

    for (let t = 0; t < 4; t++) {
      for (let p = 0; p < 70; p++) {
        partitionIndex.push(`topic-${t}:${p}`);
        throughputNormalized.push(0.2);
        throughputRawMsgSec.push(10);
        lagHeatIndex.push(0.1);
        lagRawOffsets.push(p === 0 ? 500 : 10);
        isUnderReplicated.push(t === 1 && p === 5 ? 1 : 0);
      }
    }
    const bigTick: CompactTopographyTick = {
      timestamp: 5000,
      windowSizeTicks: 4,
      partitionIndex,
      metrics: { throughputNormalized, throughputRawMsgSec, lagHeatIndex, lagRawOffsets, isUnderReplicated },
    };

    buf.pushTick(bigTick, 'topic', 'log', 'auto', null);
    expect(buf.isAggregated).toBe(true);
    expect(buf.rowCount).toBe(4);
    expect(buf.rows[0].aggregated).toBe(true);
    expect(buf.rows[0].latestRate).toBe(700);
    expect(buf.rows[1].underReplicated).toBe(true);

    buf.pushTick(bigTick, 'topic', 'log', 'auto', 'topic-0');
    expect(buf.rowCount).toBe(70 + 3);
    expect(buf.rows.some(r => r.topic === 'topic-0' && !r.aggregated && r.partitionId === 0)).toBe(true);
  });
});
