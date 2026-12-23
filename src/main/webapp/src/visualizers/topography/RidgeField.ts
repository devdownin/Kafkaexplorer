// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import type { CompactTopographyTick, RidgeOptions, RidgeSummary } from '../types';
import {
  HEAT_WARNING,
  TOPOGRAPHY_AGGREGATE_THRESHOLD,
  aggregateCompactTickByTopic,
  sortTopographyRows,
} from '../visualizerLogic';

/** Time columns drawn: the ticks the server and the page both keep, two minutes at the default poll. */
export const RIDGE_COLUMNS = 120;
/** Most ridges ever drawn, "all" included: past this a ridge is thinner than its own line. */
export const RIDGE_ROWS_MAX = 128;
/**
 * How long an order holds. Sorting on every tick made two topics of similar rate trade places
 * every second, which is movement that says nothing about either of them.
 */
export const ORDER_HOLD_MS = 15_000;

export interface RidgeRow {
  key: string;
  topic: string;
  partitionId: number;
  aggregated: boolean;
  rate: number;
  lag: number;
  heat: number;
  underReplicated: boolean;
  dlqActive: boolean;
  /** False when the consumer groups could not be read: this row's lag is unknown, not zero. */
  lagMeasured: boolean;
}

export interface RidgeSample {
  timestamp: number;
  rate: number;
  lag: number;
  heat: number;
}

/** Floats per cell: rate, heat, lag, and 1 where the cell was measured. */
const STRIDE = 4;

/** Rounds up to a figure a person can read off a scale. */
export function niceCeiling(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find(s => s * magnitude >= value) ?? 10;
  return step * magnitude;
}

/** A ridge's height in [0, 1]. The ceiling is shared by every ridge, so heights compare. */
export function ridgeHeight(rate: number, ceiling: number, scale: RidgeOptions['scaleMode']): number {
  const safe = Math.max(0, rate);
  const h = scale === 'log' ? Math.log1p(safe) / Math.log1p(ceiling) : safe / ceiling;
  return Math.min(1, h);
}

/**
 * Which rows are drawn, and in what order. Everything in trouble comes first (behind, short of
 * replicas, or with a DLQ receiving), then the busiest: a quiet topic that is failing is what the
 * page is for, and must not be the one the cap drops.
 */
export function chooseRidges(tick: CompactTopographyTick, options: RidgeOptions): number[] {
  const m = tick.metrics;
  const max = Math.min(RIDGE_ROWS_MAX, Math.max(1, options.maxRidges));
  if (tick.partitionIndex.length <= max) return sortTopographyRows(tick, options.sort);
  const score = (i: number) => {
    // The partitions of a topic the user opened were asked for by name.
    const opened = options.expandedTopic !== null && tick.partitionIndex[i].startsWith(`${options.expandedTopic}:`);
    const troubled = m.lagHeatIndex[i] >= HEAT_WARNING || m.isUnderReplicated[i] > 0 || (m.dlqActive?.[i] ?? 0) > 0;
    return (opened ? 2e12 : troubled ? 1e12 : 0) + (m.throughputRawMsgSec[i] ?? 0);
  };
  const kept = new Set(
    tick.partitionIndex.map((_, i) => i).sort((a, b) => score(b) - score(a) || a - b).slice(0, max),
  );
  return sortTopographyRows(tick, options.sort).filter(i => kept.has(i));
}

/**
 * The figures behind the scene: one row per ridge, one column per tick, newest on the right.
 * `data` is a circular buffer uploaded as is to a float texture, so a tick writes one column.
 * It holds measured rates rather than heights: the scale is applied when drawing, and a scale
 * that moves does not have to rewrite the past.
 */
export class RidgeField {
  readonly data = new Float32Array(RIDGE_COLUMNS * RIDGE_ROWS_MAX * STRIDE);
  private readonly timestamps = new Float64Array(RIDGE_COLUMNS);
  private history: CompactTopographyTick[] = [];
  private writeCol = 0;
  private rowMeta: RidgeRow[] = [];
  private orderedAt = -Infinity;
  private candidates = 0;
  private grouped = false;
  private top = 1;
  private options: RidgeOptions = {
    sort: 'topic', scaleMode: 'linear', aggregate: 'auto', expandedTopic: null, maxRidges: 24,
  };

  get rows(): readonly RidgeRow[] { return this.rowMeta; }
  /** Column of the oldest tick: where x = 0 reads from. */
  get firstColumn(): number { return this.writeCol; }
  get ceiling(): number { return this.top; }

  get summary(): RidgeSummary {
    return { shown: this.rowMeta.length, total: this.candidates, aggregated: this.grouped, ceiling: this.top };
  }

  setOptions(options: RidgeOptions): void {
    const o = this.options;
    const same = o.sort === options.sort && o.aggregate === options.aggregate
      && o.expandedTopic === options.expandedTopic && o.maxRidges === options.maxRidges;
    this.options = { ...options };
    if (!same) this.rebuild();
  }

  load(history: readonly CompactTopographyTick[]): void {
    this.history = history.slice(-RIDGE_COLUMNS);
    this.rebuild();
  }

  push(tick: CompactTopographyTick): void {
    this.history = [...this.history.slice(-(RIDGE_COLUMNS - 1)), tick];
    const shaped = this.shape(tick);
    const known = new Set(shaped.partitionIndex);
    const rowsGone = this.rowMeta.some(r => !known.has(r.key));
    if (rowsGone || shaped.partitionIndex.length !== this.candidates
      || tick.timestamp - this.orderedAt >= ORDER_HOLD_MS) {
      this.rebuild();
      return;
    }
    this.writeColumn(shaped);
    this.measureCeiling();
  }

  /** What was measured at a column counted from the left, or null where nothing was. */
  sampleAt(row: number, column: number): RidgeSample | null {
    if (row < 0 || row >= this.rowMeta.length || column < 0 || column >= RIDGE_COLUMNS) return null;
    const col = (this.writeCol + column) % RIDGE_COLUMNS;
    const i = (row * RIDGE_COLUMNS + col) * STRIDE;
    if (this.data[i + 3] === 0) return null;
    return { timestamp: this.timestamps[col], rate: this.data[i], heat: this.data[i + 1], lag: this.data[i + 2] };
  }

  timestampAt(column: number): number | null {
    return this.timestamps[(this.writeCol + column) % RIDGE_COLUMNS] || null;
  }

  heightAt(row: number, column: number): number | null {
    const s = this.sampleAt(row, column);
    return s ? ridgeHeight(s.rate, this.top, this.options.scaleMode) : null;
  }

  private shape(tick: CompactTopographyTick): CompactTopographyTick {
    const { aggregate, expandedTopic } = this.options;
    this.grouped = aggregate === 'topic'
      || (aggregate === 'auto' && tick.partitionIndex.length > TOPOGRAPHY_AGGREGATE_THRESHOLD);
    return this.grouped ? aggregateCompactTickByTopic(tick, expandedTopic) : tick;
  }

  /** Chooses the rows from the latest tick, then replays the history into them. */
  private rebuild(): void {
    this.data.fill(0);
    this.timestamps.fill(0);
    this.writeCol = 0;
    this.rowMeta = [];
    this.candidates = 0;
    this.top = 1;
    const latest = this.history[this.history.length - 1];
    if (!latest) return;
    const shaped = this.shape(latest);
    this.candidates = shaped.partitionIndex.length;
    this.orderedAt = latest.timestamp;
    this.rowMeta = chooseRidges(shaped, this.options).map(i => {
      const key = shaped.partitionIndex[i];
      const sep = key.lastIndexOf(':');
      const aggregated = key.endsWith(':*');
      return {
        key, aggregated,
        topic: sep > 0 ? key.slice(0, sep) : key,
        partitionId: aggregated ? -1 : Number(key.slice(sep + 1)) || 0,
        rate: 0, lag: 0, heat: 0, underReplicated: false, dlqActive: false, lagMeasured: true,
      };
    });
    for (const tick of this.history) this.writeColumn(this.shape(tick));
    this.shape(latest);
    this.measureCeiling();
  }

  private writeColumn(tick: CompactTopographyTick): void {
    const col = this.writeCol;
    const m = tick.metrics;
    const index = new Map(tick.partitionIndex.map((k, i) => [k, i]));
    this.timestamps[col] = tick.timestamp;
    this.rowMeta.forEach((row, r) => {
      const at = (r * RIDGE_COLUMNS + col) * STRIDE;
      const src = index.get(row.key);
      if (src === undefined) {
        // This partition was not in that tick: a hole, never a rate of zero.
        this.data.fill(0, at, at + STRIDE);
        return;
      }
      row.rate = m.throughputRawMsgSec[src] ?? 0;
      row.lag = m.lagRawOffsets[src] ?? 0;
      row.heat = m.lagHeatIndex[src] ?? 0;
      row.underReplicated = (m.isUnderReplicated[src] ?? 0) > 0;
      row.dlqActive = (m.dlqActive?.[src] ?? 0) > 0;
      row.lagMeasured = tick.lagMeasured !== false;
      this.data[at] = row.rate;
      this.data[at + 1] = row.heat;
      this.data[at + 2] = row.lag;
      this.data[at + 3] = 1;
    });
    this.writeCol = (col + 1) % RIDGE_COLUMNS;
  }

  private measureCeiling(): void {
    let max = 0;
    const end = this.rowMeta.length * RIDGE_COLUMNS * STRIDE;
    for (let i = 0; i < end; i += STRIDE) if (this.data[i] > max) max = this.data[i];
    this.top = niceCeiling(max);
  }
}
