// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import type { CompactTopographyTick, ScaleMode, TopographyAggregateMode, TopographySort } from '../types';
import {
  aggregateCompactTickByTopic,
  normalizeThroughput,
  sortTopographyRows,
  TOPOGRAPHY_AGGREGATE_THRESHOLD,
} from '../visualizerLogic';

export const TOPOGRAPHY_WIDTH = 128;
export const TOPOGRAPHY_MAX_ROWS = 512;

export interface TopographyRowMeta {
  key: string;
  topic: string;
  partitionId: number;
  aggregated: boolean;
  latestRate: number;
  latestLag: number;
  underReplicated: boolean;
}

/**
 * Circular RGBA pixel buffer (128 time columns x 512 partition rows) feeding a single
 * THREE.DataTexture without per-tick reallocations:
 * - R: normalized throughput altitude [0..255]
 * - G: consumer lag thermal heat [0..255]
 * - B: anomaly flag (under-replicated / DLQ) [0 or 255]
 * - A: 255
 */
export class DataTextureRingBuffer {
  readonly width: number;
  readonly maxRows: number;
  readonly data: Uint8Array;
  private readonly scratch: Uint8Array;

  private writeCol = 0;
  private rowOrder: string[] = [];
  private rowIndexByKey = new Map<string, number>();
  private latestMeta: TopographyRowMeta[] = [];
  private timestamps: number[] = [];
  private aggregatedActive = false;

  constructor(width = TOPOGRAPHY_WIDTH, maxRows = TOPOGRAPHY_MAX_ROWS) {
    this.width = width;
    this.maxRows = maxRows;
    this.data = new Uint8Array(width * maxRows * 4);
    this.scratch = new Uint8Array(width * maxRows * 4);
    this.timestamps = new Array<number>(width).fill(0);
    for (let i = 3; i < this.data.length; i += 4) {
      this.data[i] = 255;
    }
  }

  /** Normalized UV X offset so uv.x = 0 maps to oldest tick and uv.x = 1 maps to newest. */
  get timeOffset(): number {
    return this.writeCol / this.width;
  }

  get rowCount(): number {
    return this.rowOrder.length;
  }

  get rows(): readonly TopographyRowMeta[] {
    return this.latestMeta;
  }

  get isAggregated(): boolean {
    return this.aggregatedActive;
  }

  timestampAtFraction(fraction: number): number {
    const col = (this.writeCol + Math.floor(Math.min(0.999, Math.max(0, fraction)) * this.width)) % this.width;
    return this.timestamps[col] ?? 0;
  }

  /** Read back a pixel sample for 2D fallback or crosshair inspection. */
  sampleAt(row: number, fraction: number): { height: number; heat: number; anomaly: boolean } {
    if (row < 0 || row >= this.rowOrder.length) return { height: 0, heat: 0, anomaly: false };
    const col = (this.writeCol + Math.floor(Math.min(0.999, Math.max(0, fraction)) * this.width)) % this.width;
    const idx = (row * this.width + col) * 4;
    return {
      height: this.data[idx] / 255,
      heat: this.data[idx + 1] / 255,
      anomaly: this.data[idx + 2] > 127,
    };
  }

  /** Push one compact telemetry tick into the circular texture column. */
  pushTick(
    rawTick: CompactTopographyTick,
    sort: TopographySort,
    scaleMode: ScaleMode,
    aggregateMode: TopographyAggregateMode = 'auto',
    expandedTopic: string | null = null,
  ): void {
    const shouldAggregate = aggregateMode === 'topic'
      || (aggregateMode === 'auto' && rawTick.partitionIndex.length > TOPOGRAPHY_AGGREGATE_THRESHOLD);
    this.aggregatedActive = shouldAggregate;
    const tick = shouldAggregate ? aggregateCompactTickByTopic(rawTick, expandedTopic) : rawTick;

    const orderedIndices = sortTopographyRows(tick, sort).slice(0, this.maxRows);
    const nextKeys = orderedIndices.map(i => tick.partitionIndex[i]);

    // If the row order changed (topology update or dynamic sort switch), permute existing
    // historical columns into the new row slots so past ticks stay bound to their own partition.
    const orderChanged = nextKeys.length !== this.rowOrder.length
      || nextKeys.some((k, i) => k !== this.rowOrder[i]);
    if (orderChanged) {
      if (this.rowOrder.length > 0) {
        const rowBytes = this.width * 4;
        for (let newRow = 0; newRow < nextKeys.length; newRow++) {
          const oldIdx = this.rowIndexByKey.get(nextKeys[newRow]);
          const dstStart = newRow * rowBytes;
          if (oldIdx !== undefined) {
            this.scratch.set(this.data.subarray(oldIdx * rowBytes, (oldIdx + 1) * rowBytes), dstStart);
          } else {
            this.scratch.fill(0, dstStart, dstStart + rowBytes);
            for (let p = dstStart + 3; p < dstStart + rowBytes; p += 4) {
              this.scratch[p] = 255;
            }
          }
        }
        const activeBytes = nextKeys.length * rowBytes;
        this.data.set(this.scratch.subarray(0, activeBytes), 0);
        const prevBytes = this.rowOrder.length * rowBytes;
        if (prevBytes > activeBytes) {
          this.data.fill(0, activeBytes, prevBytes);
          for (let p = activeBytes + 3; p < prevBytes; p += 4) {
            this.data[p] = 255;
          }
        }
      }
      this.rowOrder = nextKeys;
      this.rowIndexByKey.clear();
      nextKeys.forEach((k, i) => this.rowIndexByKey.set(k, i));
    }

    const col = this.writeCol;
    this.timestamps[col] = tick.timestamp;
    const metas: TopographyRowMeta[] = new Array(orderedIndices.length);

    for (let row = 0; row < orderedIndices.length; row++) {
      const src = orderedIndices[row];
      const key = tick.partitionIndex[src];
      const rawRate = tick.metrics.throughputRawMsgSec[src] ?? 0;
      const h = scaleMode === 'log'
        ? (tick.metrics.throughputNormalized[src] ?? normalizeThroughput(rawRate, 'log'))
        : normalizeThroughput(rawRate, 'linear');
      const heat = tick.metrics.lagHeatIndex[src] ?? 0;
      const urp = (tick.metrics.isUnderReplicated[src] ?? 0) > 0 || (tick.metrics.dlqActive?.[src] ?? 0) > 0;

      const pixelIdx = (row * this.width + col) * 4;
      this.data[pixelIdx] = Math.round(Math.min(1, Math.max(0, h)) * 255);
      this.data[pixelIdx + 1] = Math.round(Math.min(1, Math.max(0, heat)) * 255);
      this.data[pixelIdx + 2] = urp ? 255 : 0;
      this.data[pixelIdx + 3] = 255;

      const sep = key.lastIndexOf(':');
      const suffix = sep > 0 ? key.substring(sep + 1) : '';
      const isTopicAggregate = suffix === '*';
      metas[row] = {
        key,
        topic: sep > 0 ? key.substring(0, sep) : key,
        partitionId: isTopicAggregate ? -1 : (sep > 0 ? Number(suffix) || 0 : 0),
        aggregated: isTopicAggregate,
        latestRate: rawRate,
        latestLag: tick.metrics.lagRawOffsets[src] ?? 0,
        underReplicated: urp,
      };
    }

    this.latestMeta = metas;
    this.writeCol = (this.writeCol + 1) % this.width;
  }

  /** Replay a historical batch (e.g. from /api/flow-telemetry/history) cleanly. */
  loadHistory(
    history: readonly CompactTopographyTick[],
    sort: TopographySort,
    scaleMode: ScaleMode,
    aggregateMode: TopographyAggregateMode = 'auto',
    expandedTopic: string | null = null,
  ): void {
    this.data.fill(0);
    for (let i = 3; i < this.data.length; i += 4) this.data[i] = 255;
    this.writeCol = 0;
    this.rowOrder = [];
    this.rowIndexByKey.clear();
    const slice = history.slice(-this.width);
    for (const tick of slice) {
      this.pushTick(tick, sort, scaleMode, aggregateMode, expandedTopic);
    }
  }
}
