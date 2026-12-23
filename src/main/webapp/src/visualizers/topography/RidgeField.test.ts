// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it } from 'vitest';
import type { CompactTopographyTick, RidgeOptions } from '../types';
import { ORDER_HOLD_MS, RIDGE_COLUMNS, RidgeField, chooseRidges, niceCeiling, ridgeHeight } from './RidgeField';

type Row = [key: string, rate: number, heat?: number, flags?: { urp?: boolean; dlq?: boolean }];

function tick(timestamp: number, rows: Row[], lagMeasured = true): CompactTopographyTick {
  return {
    timestamp, windowSizeTicks: 120, lagMeasured,
    partitionIndex: rows.map(r => r[0]),
    metrics: {
      throughputNormalized: rows.map(() => 0),
      throughputRawMsgSec: rows.map(r => r[1]),
      lagHeatIndex: rows.map(r => r[2] ?? 0),
      lagRawOffsets: rows.map(r => Math.round((r[2] ?? 0) * 20_000)),
      isUnderReplicated: rows.map(r => (r[3]?.urp ? 1 : 0)),
      dlqActive: rows.map(r => (r[3]?.dlq ? 1 : 0)),
    },
  };
}

const OPTIONS: RidgeOptions = { sort: 'topic', scaleMode: 'linear', aggregate: 'auto', expandedTopic: null, maxRidges: 24 };
const LATEST = RIDGE_COLUMNS - 1;

describe('RidgeField', () => {
  it('keeps the newest tick on the right and leaves what was never measured empty', () => {
    const field = new RidgeField();
    field.load([tick(1000, [['a:0', 10]]), tick(2000, [['a:0', 30]])]);
    expect(field.sampleAt(0, LATEST)).toMatchObject({ rate: 30, timestamp: 2000 });
    expect(field.sampleAt(0, LATEST - 1)).toMatchObject({ rate: 10, timestamp: 1000 });
    // Not a rate of zero: nothing was read then.
    expect(field.sampleAt(0, LATEST - 2)).toBeNull();
    expect(field.timestampAt(LATEST - 2)).toBeNull();
  });

  it('draws a gap where a tick did not carry the partition', () => {
    const field = new RidgeField();
    field.load([tick(1000, [['a:0', 5]]), tick(2000, [['a:0', 5], ['b:0', 7]])]);
    expect(field.sampleAt(1, LATEST)?.rate).toBe(7);
    expect(field.sampleAt(1, LATEST - 1)).toBeNull();
  });

  it('holds its order between two sorts, then moves each history with its own row', () => {
    const field = new RidgeField();
    field.setOptions({ ...OPTIONS, sort: 'throughput' });
    field.load([tick(1000, [['a:0', 90], ['b:0', 10]])]);
    field.push(tick(2000, [['a:0', 10], ['b:0', 90]]));
    expect(field.rows.map(r => r.key)).toEqual(['a:0', 'b:0']);
    field.push(tick(1000 + ORDER_HOLD_MS, [['a:0', 10], ['b:0', 95]]));
    expect(field.rows.map(r => r.key)).toEqual(['b:0', 'a:0']);
    expect([2, 1, 0].map(back => field.sampleAt(0, LATEST - back)?.rate)).toEqual([10, 90, 95]);
  });

  it('draws one ridge per topic above 24 partitions, and splits the one that is opened', () => {
    const rows: Row[] = Array.from({ length: 30 }, (_, i) => [`t${i % 3}:${i}`, 10, i === 4 ? 0.9 : 0]);
    const field = new RidgeField();
    field.load([tick(1000, rows)]);
    expect(field.summary).toMatchObject({ shown: 3, total: 3, aggregated: true });
    expect(field.rows[1]).toMatchObject({ topic: 't1', aggregated: true, rate: 100, heat: 0.9 });
    field.setOptions({ ...OPTIONS, expandedTopic: 't1' });
    expect(field.rows.filter(r => r.topic === 't1')).toHaveLength(10);
    expect(field.rows.filter(r => r.topic !== 't1').every(r => r.aggregated)).toBe(true);
  });

  it('never drops what is in trouble to make room for what is busy', () => {
    const t = tick(1, [
      ['busy:0', 9000], ['busier:0', 9500], ['late:0', 1, 0.3], ['short:0', 1, 0, { urp: true }],
      ['dead:0', 1, 0, { dlq: true }], ['quiet:0', 2],
    ]);
    const kept = chooseRidges(t, { ...OPTIONS, maxRidges: 4 }).map(i => t.partitionIndex[i]);
    expect(kept).toEqual(['busier:0', 'dead:0', 'late:0', 'short:0']);
  });

  it('says a lag was not read', () => {
    const field = new RidgeField();
    field.load([tick(1, [['a:0', 1]], false)]);
    expect(field.rows[0].lagMeasured).toBe(false);
  });

  it('shares one readable ceiling between the ridges', () => {
    expect([0, 7, 1100, 1501, 32_000].map(niceCeiling)).toEqual([1, 8, 1500, 2000, 40_000]);
    expect(ridgeHeight(500, 1000, 'linear')).toBe(0.5);
    expect(ridgeHeight(500, 1000, 'log')).toBeGreaterThan(0.85);
    expect(ridgeHeight(2000, 1000, 'linear')).toBe(1);
  });
});
