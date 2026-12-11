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
});
