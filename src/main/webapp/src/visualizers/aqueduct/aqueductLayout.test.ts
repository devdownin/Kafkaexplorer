// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it } from 'vitest';
import { buildAqueductLayout } from './aqueductLayout';
import type { TopicTopology } from '../types';

describe('aqueductLayout', () => {
  it('lays out topic channels and partition lanes centered around Z = 0', () => {
    const topics: TopicTopology[] = [
      {
        name: 'payment.transactions',
        dlqTopic: 'payment.transactions.dlq',
        cleanupPolicy: 'delete',
        retentionMs: 604_800_000,
        partitions: [
          { id: 0, leaderBrokerId: 1, replicaCount: 3, isrCount: 3 },
          { id: 1, leaderBrokerId: 2, replicaCount: 3, isrCount: 2 },
        ],
      },
      {
        name: 'orders.lifecycle',
        dlqTopic: null,
        cleanupPolicy: 'compact',
        retentionMs: null,
        partitions: [{ id: 0, leaderBrokerId: 1, replicaCount: 3, isrCount: 3 }],
      },
    ];

    const layout = buildAqueductLayout(topics, 5);
    expect(layout.topics).toHaveLength(2);
    expect(layout.lanes).toHaveLength(3);
    expect(layout.lanes[0].hasDlq).toBe(true);
    expect(layout.lanes[2].hasDlq).toBe(false);
    // Centered around 0: first lane negative Z, last lane positive Z
    expect(layout.lanes[0].z).toBeLessThan(0);
    expect(layout.lanes[2].z).toBeGreaterThan(0);
  });
});
