// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { describe, expect, it } from 'vitest';
import {
  AdaptiveFpsGovernor,
  aggregateCompactTickByTopic,
  bioluminescentColorHex,
  buildFlowSnapshotJson,
  buildFlowStudioQuery,
  buildSparklinePath,
  compactFromTick,
  computeBackpressure,
  detectFlowHotspots,
  flattenTelemetryRows,
  flowRowsToCsv,
  historyUpTo,
  rankTopologyByActivity,
  normalizeThroughput,
  readFlowStudioQuery,
  refreshSelectedEntity,
  selectTopTopics,
  sortTopographyRows,
  summarizeClusterTick,
  thermalColorRgb,
} from './visualizerLogic';
import type { CompactTopographyTick, FlowTelemetryTick, FlowTopology, TopicTelemetry } from './types';

describe('visualizerLogic', () => {
  it('round-trips view, topics, and mock flag through URL query', () => {
    const q = buildFlowStudioQuery('topography', ['payment.transactions', 'orders.lifecycle'], true);
    expect(readFlowStudioQuery(q)).toEqual({
      view: 'topography',
      topics: ['payment.transactions', 'orders.lifecycle'],
      mock: true,
    });
    expect(readFlowStudioQuery('')).toEqual({ view: 'aqueduct', topics: [], mock: false });
  });

  it('normalizes throughput logarithmically and linearly within [0, 1]', () => {
    expect(normalizeThroughput(0, 'log')).toBe(0);
    expect(normalizeThroughput(500, 'log')).toBeGreaterThan(0.5);
    expect(normalizeThroughput(1_000_000, 'log')).toBe(1);
    expect(normalizeThroughput(5_000, 'linear', 10_000)).toBeCloseTo(0.5);
    expect(computeBackpressure(12_500, 25_000)).toBeCloseTo(0.5);
    expect(computeBackpressure(99_000, 25_000)).toBe(1);
  });

  it('selects Top-N most active topics and respects explicit selection', () => {
    const mk = (name: string, rate: number, lag: number): TopicTelemetry => ({
      name, dlqTopic: null, dlqRateMsgPerSec: 0, cleanupPolicy: 'delete',
      partitions: [{
        id: 0, leaderBrokerId: 1, isrCount: 3, replicaCount: 3,
        producerRateMsgPerSec: rate, compactionActive: false,
        consumers: [{ groupId: 'g', lagOffsets: lag, lagDelayMs: 0, consumeRateMsgPerSec: rate, state: 'STABLE', status: 'HEALTHY' }],
      }],
    });
    const list = [mk('quiet', 10, 0), mk('hot', 9000, 100), mk('laggy', 500, 50_000)];
    expect(selectTopTopics(list, 2).map(t => t.name)).toEqual(['hot', 'laggy']);
    expect(selectTopTopics(list, 2, ['quiet']).map(t => t.name)).toEqual(['quiet']);
  });

  it('sorts topography rows by topic, lag, or throughput', () => {
    const tick: CompactTopographyTick = {
      timestamp: 1, windowSizeTicks: 120,
      partitionIndex: ['b:0', 'a:0', 'c:0'],
      metrics: {
        throughputNormalized: [0.2, 0.9, 0.5],
        throughputRawMsgSec: [200, 9000, 500],
        lagHeatIndex: [0.9, 0.1, 0.4],
        lagRawOffsets: [40_000, 100, 5_000],
        isUnderReplicated: [0, 0, 0],
      },
    };
    expect(sortTopographyRows(tick, 'topic')).toEqual([1, 0, 2]);
    expect(sortTopographyRows(tick, 'lag')).toEqual([0, 2, 1]);
    expect(sortTopographyRows(tick, 'throughput')).toEqual([1, 2, 0]);
  });

  it('aggregates compact ticks by topic and supports expanding a single topic', () => {
    const tick: CompactTopographyTick = {
      timestamp: 42, windowSizeTicks: 120,
      partitionIndex: ['orders:0', 'orders:1', 'payments:0', 'payments:1'],
      metrics: {
        throughputNormalized: [0.2, 0.3, 0.4, 0.5],
        throughputRawMsgSec: [100, 250, 400, 600],
        lagHeatIndex: [0.1, 0.8, 0.2, 0.3],
        lagRawOffsets: [50, 20_000, 100, 500],
        isUnderReplicated: [0, 1, 0, 0],
      },
    };

    const agg = aggregateCompactTickByTopic(tick);
    expect(agg.partitionIndex).toEqual(['orders:*', 'payments:*']);
    expect(agg.metrics.throughputRawMsgSec).toEqual([350, 1000]);
    expect(agg.metrics.lagRawOffsets).toEqual([20_000, 500]);
    expect(agg.metrics.isUnderReplicated).toEqual([1, 0]);

    const expanded = aggregateCompactTickByTopic(tick, 'orders');
    expect(expanded.partitionIndex).toEqual(['orders:0', 'orders:1', 'payments:*']);
    expect(expanded.metrics.throughputRawMsgSec).toEqual([100, 250, 1000]);
  });

  it('produces valid thermal and bioluminescent colors and throttles FPS below 45 for 3s', () => {
    expect(thermalColorRgb(0)).toEqual([0, 102, 255]);
    expect(thermalColorRgb(1)).toEqual([255, 0, 102]);
    expect(bioluminescentColorHex(0)).toBe('#00f0ff');
    expect(bioluminescentColorHex(1)).toBe('#ff3300');

    const gov = new AdaptiveFpsGovernor();
    expect(gov.sample(40, 1.5)).toBe(1.0);
    expect(gov.sample(40, 1.6)).toBeCloseTo(0.65);
    expect(gov.sample(60, 1.0)).toBeCloseTo(0.65);
  });

  it('detects and ranks DLQ, URP, rebalance, and high-lag hotspots', () => {
    const tick: FlowTelemetryTick = {
      timestamp: 1000,
      simulated: true,
      cluster: { throughputMsgPerSec: 1200, activeBrokers: 3, totalPartitions: 2, rebalancingActive: true },
      topics: [{
        name: 'orders.events',
        dlqTopic: 'orders.events.dlq',
        dlqRateMsgPerSec: 12,
        cleanupPolicy: 'delete',
        partitions: [
          {
            id: 0, leaderBrokerId: 1, isrCount: 2, replicaCount: 3, producerRateMsgPerSec: 800, compactionActive: false,
            consumers: [{ groupId: 'g1', lagOffsets: 25_000, lagDelayMs: 150_000, consumeRateMsgPerSec: 400, state: 'REBALANCING', status: 'REBALANCING' }],
          },
          {
            id: 1, leaderBrokerId: 2, isrCount: 3, replicaCount: 3, producerRateMsgPerSec: 400, compactionActive: false,
            consumers: [{ groupId: 'g1', lagOffsets: 100, lagDelayMs: 10, consumeRateMsgPerSec: 400, state: 'STABLE', status: 'HEALTHY' }],
          },
        ],
      }],
    };

    const hotspots = detectFlowHotspots(tick);
    expect(hotspots.map(h => h.category)).toEqual(['dlq', 'urp', 'lag', 'rebalance']);
    expect(hotspots[0].severity).toBe('critical');
    expect(hotspots[3].severity).toBe('warning');
    expect(detectFlowHotspots(null)).toEqual([]);

    // The same 25 000 offsets five seconds behind a fast topic are not a lag hotspot.
    const fast = JSON.parse(JSON.stringify(tick)) as FlowTelemetryTick;
    for (const t of fast.topics) for (const p of t.partitions) for (const c of p.consumers) {
      if (c.lagOffsets === 25_000) c.lagDelayMs = 5_000;
    }
    expect(detectFlowHotspots(fast).some(h => h.category === 'lag')).toBe(false);
  });

  it('builds a normalized SVG sparkline path without NaN', () => {
    expect(buildSparklinePath([10], 100, 32)).toBe('');
    const path = buildSparklinePath([0, 50, 100], 104, 34, 2);
    expect(path).toBe('M2.0,32.0 L52.0,17.0 L102.0,2.0');
    expect(buildSparklinePath([0, 0, 0], 104, 34, 2)).toBe('M2.0,32.0 L52.0,32.0 L102.0,32.0');
  });

  it('refreshes selected partition, consumer, dlq, and aggregated topic entities from latest tick', () => {
    const tick: FlowTelemetryTick = {
      timestamp: 2000,
      simulated: false,
      cluster: { throughputMsgPerSec: 1500, activeBrokers: 3, totalPartitions: 2, rebalancingActive: false },
      topics: [{
        name: 'payments',
        dlqTopic: 'payments.dlq',
        dlqRateMsgPerSec: 7,
        cleanupPolicy: 'compact',
        partitions: [
          {
            id: 0, leaderBrokerId: 1, isrCount: 2, replicaCount: 3, producerRateMsgPerSec: 900, compactionActive: true,
            consumers: [{ groupId: 'billing', lagOffsets: 4200, lagDelayMs: 900, consumeRateMsgPerSec: 880, state: 'STABLE', status: 'HEALTHY' }],
          },
          {
            id: 1, leaderBrokerId: 2, isrCount: 3, replicaCount: 3, producerRateMsgPerSec: 600, compactionActive: true,
            consumers: [{ groupId: 'billing', lagOffsets: 100, lagDelayMs: 10, consumeRateMsgPerSec: 600, state: 'STABLE', status: 'HEALTHY' }],
          },
        ],
      }],
    };

    const part = refreshSelectedEntity({ kind: 'partition', topic: 'payments', partitionId: 0, producerRateMsgPerSec: 10, lagOffsets: 0 }, tick);
    expect(part?.producerRateMsgPerSec).toBe(900);
    expect(part?.lagOffsets).toBe(4200);
    expect(part?.isrCount).toBe(2);

    const dlq = refreshSelectedEntity({ kind: 'dlq', topic: 'payments', dlqTopic: 'payments.dlq', dlqRateMsgPerSec: 0 }, tick);
    expect(dlq?.dlqRateMsgPerSec).toBe(7);

    const agg = refreshSelectedEntity({ kind: 'partition', topic: 'payments', aggregated: true, producerRateMsgPerSec: 0 }, tick);
    expect(agg?.producerRateMsgPerSec).toBe(1500);
    expect(agg?.lagOffsets).toBe(4200);
    expect(agg?.isrCount).toBe(2);

    const rows = flattenTelemetryRows(tick);
    expect(rows).toHaveLength(2);
    expect(rows[0].key).toBe('payments:0');
    expect(rows[0].lag).toBe(4200);
    const csv = flowRowsToCsv(rows);
    expect(csv).toContain('topic,partition,rate_msg_sec,lag_offsets,isr,replicas,state,dlq_rate_msg_sec');
    expect(csv).toContain('payments,0,900,4200,2,3,STABLE,7');

    const snap = buildFlowSnapshotJson('aqueduct', null, tick, detectFlowHotspots(tick));
    expect(snap.view).toBe('aqueduct');
    expect(snap.cluster.throughputMsgPerSec).toBe(1500);
    expect(snap.topics[0].partitions[0].maxLagOffsets).toBe(4200);
    expect(snap.hotspots.some(h => h.category === 'dlq')).toBe(true);
    expect(JSON.stringify(snap)).not.toContain('payload');
  });

  it('derives the compact topography row the server used to send beside every tick', () => {
    const tick = {
      timestamp: 5, simulated: false,
      cluster: { throughputMsgPerSec: 0, activeBrokers: 1, totalPartitions: 1, rebalancingActive: false },
      topics: [{
        name: 'orders', dlqTopic: null, dlqRateMsgPerSec: 0, cleanupPolicy: 'delete',
        partitions: [{
          id: 3, leaderBrokerId: 1, isrCount: 2, replicaCount: 3, producerRateMsgPerSec: 1000, compactionActive: false,
          consumers: [
            { groupId: 'a', lagOffsets: 500, lagDelayMs: null, consumeRateMsgPerSec: 0, state: 'STABLE', status: 'HEALTHY' },
            { groupId: 'b', lagOffsets: 30_000, lagDelayMs: null, consumeRateMsgPerSec: 0, state: 'STABLE', status: 'HEALTHY' },
          ],
        }],
      }],
    } as FlowTelemetryTick;
    const c = compactFromTick(tick);
    expect(c.partitionIndex).toEqual(['orders:3']);
    expect(c.metrics.throughputRawMsgSec).toEqual([1000]);
    expect(c.metrics.throughputNormalized[0]).toBeCloseTo(0.64, 2);
    expect(c.metrics.lagRawOffsets).toEqual([30_000]);
    expect(c.metrics.lagHeatIndex).toEqual([1]);
    expect(c.metrics.isUnderReplicated).toEqual([1]);
  });

  it('cuts the history at a replayed instant by time, whatever arrived after it', () => {
    const at = (timestamp: number) => ({ timestamp } as CompactTopographyTick);
    const history = [at(1000), at(2000), at(3000), at(4000)];
    expect(historyUpTo(history, 2500).map(h => h.timestamp)).toEqual([1000, 2000]);
    expect(historyUpTo(history, 4000)).toHaveLength(4);
    // Before the history began: still one column rather than an empty scene.
    expect(historyUpTo(history, 10)).toHaveLength(1);
  });

  it('ranks the topology most active first instead of alphabetically', () => {
    const part = (rate: number, lag = 0) => ({
      id: 0, leaderBrokerId: 1, isrCount: 1, replicaCount: 1, producerRateMsgPerSec: rate, compactionActive: false,
      consumers: [{ groupId: 'g', lagOffsets: lag, lagDelayMs: null, consumeRateMsgPerSec: rate, state: 'STABLE', status: 'HEALTHY' }],
    });
    const topic = (name: string, rate: number) => ({
      name, dlqTopic: null, dlqRateMsgPerSec: 0, cleanupPolicy: 'delete', partitions: [part(rate)],
    });
    const topology = {
      timestamp: 0, activeBrokers: 1, totalPartitions: 4, simulated: false,
      topics: ['a', 'b', 'c', 'd'].map(name => ({
        name, dlqTopic: null, cleanupPolicy: 'delete', retentionMs: null,
        partitions: [{ id: 0, leaderBrokerId: 1, replicaCount: 1, isrCount: 1 }],
      })),
    } as FlowTopology;
    const tick = {
      timestamp: 1, simulated: false,
      cluster: { throughputMsgPerSec: 0, activeBrokers: 1, totalPartitions: 4, rebalancingActive: false },
      topics: [topic('a', 1), topic('b', 900), topic('c', 50)],
    } as FlowTelemetryTick;
    expect(rankTopologyByActivity(topology, tick).topics.map(t => t.name)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('says a rate was not measured instead of showing 0 msg/s', () => {
    expect(summarizeClusterTick(null)).toMatchObject({ throughput: '— msg/s', partitions: null });
    const first = {
      timestamp: 1, simulated: false, topics: [],
      cluster: { throughputMsgPerSec: 0, activeBrokers: 1, totalPartitions: 4, rebalancingActive: false },
      coverage: { ratesMeasured: false, groupsMeasured: true, groupsProblem: null, groupsRead: 0, groupsEligible: 0, partitionsWithoutEndOffset: 0 },
    } as FlowTelemetryTick;
    expect(summarizeClusterTick(first).throughput).toBe('— msg/s');
    expect(summarizeClusterTick({ ...first, coverage: { ...first.coverage!, ratesMeasured: true } }).throughput).toBe('0 msg/s');
  });

  it('gives the particle budget back once the frame rate holds again', () => {
    const gov = new AdaptiveFpsGovernor();
    gov.sample(30, 3);
    const cut = gov.scale;
    expect(cut).toBeLessThan(1);
    gov.sample(60, 2.5);
    expect(gov.scale).toBe(cut);
    gov.sample(60, 2.5);
    expect(gov.scale).toBeGreaterThan(cut);
    for (let i = 0; i < 20; i++) gov.sample(60, 5);
    expect(gov.scale).toBe(1);
  });
});
