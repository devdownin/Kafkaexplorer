// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import type { HoveredEntity, RidgeSummary, SelectedEntity, TopographyOptions } from '../types';
import { RIDGE_COLUMNS, type RidgeField, type RidgeRow } from './RidgeField';

/** The row of the selected topic or partition, or -1. */
export function findRow(
  rows: readonly RidgeRow[],
  { selectedTopic, selectedPartitionId }: Pick<TopographyOptions, 'selectedTopic' | 'selectedPartitionId'>,
): number {
  if (!selectedTopic) return -1;
  return rows.findIndex(r => r.topic === selectedTopic
    && (r.aggregated || r.partitionId === selectedPartitionId));
}

/**
 * What a ridge says at one instant. Only what the compact row carries: this used to answer
 * "ISR 1/3" or "3/3" from a single flag, which were figures nobody had read.
 */
export function entityAt(
  field: RidgeField, row: number, column = RIDGE_COLUMNS - 1,
): Omit<HoveredEntity, 'clientX' | 'clientY'> & { entity: SelectedEntity } {
  const meta = field.rows[row];
  const sample = field.sampleAt(row, column);
  return {
    entity: {
      kind: 'partition',
      topic: meta.topic,
      partitionId: meta.aggregated ? undefined : meta.partitionId,
      aggregated: meta.aggregated,
      producerRateMsgPerSec: sample?.rate,
      lagOffsets: meta.lagMeasured ? sample?.lag : undefined,
    },
    timestampMs: sample?.timestamp,
  };
}

export function sameRidges(a: RidgeSummary | null, b: RidgeSummary): boolean {
  return a !== null && a.shown === b.shown && a.total === b.total
    && a.aggregated === b.aggregated && a.ceiling === b.ceiling;
}
