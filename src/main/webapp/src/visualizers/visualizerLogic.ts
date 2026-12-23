// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import type {
  CompactTopographyTick,
  FlowTelemetryTick,
  FlowTopology,
  SelectedEntity,
  TopographySort,
} from './types';

export const LOG_RATE_CEILING = Math.log1p(50_000);
/**
 * Above this many partitions, a ridge is a topic by default. It was 256: a hundred ridges of one
 * partition each were drawn, which is a texture and not a chart.
 */
export const TOPOGRAPHY_AGGREGATE_THRESHOLD = 24;

/** Read the shareable state of the page from the URL. */
export function readTopographyQuery(search: string): { topics: string[]; mock: boolean } {
  const params = new URLSearchParams(search);
  const topics = [...new Set((params.get('topics') ?? '').split(',').map(t => t.trim()).filter(Boolean))];
  const mock = params.get('mock') === '1' || params.get('mock') === 'true';
  return { topics, mock };
}

export function buildTopographyQuery(topics: string[], mock: boolean): string {
  const params = new URLSearchParams();
  if (topics.length > 0) params.set('topics', topics.join(','));
  if (mock) params.set('mock', '1');
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

/** A consumer this far behind, in time, is a warning; past the second, critical. */
export const LAG_WARNING_DELAY_MS = 30_000;
export const LAG_CRITICAL_DELAY_MS = 120_000;
/** The same two limits in offsets, for a partition with no rate to turn offsets into time. */
export const LAG_WARNING_OFFSETS = 5_000;
export const LAG_CRITICAL_OFFSETS = 20_000;
/** Heat at which a ridge leaves its calm colour: the warning limit, in either unit. */
export const HEAT_WARNING = 0.25;

/**
 * How far behind a partition is, in [0, 1]: 0.25 is the warning limit of the hotspots and 1 the
 * critical one. By time when it is known, like them — a ridge coloured on offsets alone turned
 * red on a fast topic five seconds behind, while the hotspots pill said all was well.
 */
export function lagHeat(consumers: readonly { lagOffsets: number; lagDelayMs: number | null }[]): number {
  const delays = consumers.map(c => c.lagDelayMs).filter((d): d is number => d != null);
  const heat = delays.length > 0
    ? Math.max(...delays) / LAG_CRITICAL_DELAY_MS
    : Math.max(0, ...consumers.map(c => c.lagOffsets)) / LAG_CRITICAL_OFFSETS;
  return Math.min(1, Math.max(0, heat));
}

export const HEAT_COLORS = { calm: '#7d93b5', warning: '#f0a63a', critical: '#ff5a4d' } as const;

/** The ridge colour as CSS, for what is not drawn by the shader (which mixes the same three). */
export function heatColorCss(heat: number): string {
  const rgb = (hex: string) => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
  if (heat < HEAT_WARNING) return HEAT_COLORS.calm;
  const k = Math.min(1, (heat - HEAT_WARNING) / (1 - HEAT_WARNING));
  const [from, to] = [rgb(HEAT_COLORS.warning), rgb(HEAT_COLORS.critical)];
  return `rgb(${from.map((c, i) => Math.round(c + (to[i] - c) * k)).join(', ')})`;
}

/**
 * The topography's compact row for one tick, as `FlowTelemetryService.toCompactTick` builds it.
 * Computed here rather than sent: the stream carried both forms of every tick, the compact one
 * repeating about a sixth of the payload, to a client that holds everything needed to derive it.
 */
export function compactFromTick(tick: FlowTelemetryTick, windowSizeTicks = 120): CompactTopographyTick {
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const partitionIndex: string[] = [];
  const throughputNormalized: number[] = [];
  const throughputRawMsgSec: number[] = [];
  const lagHeatIndex: number[] = [];
  const lagRawOffsets: number[] = [];
  const isUnderReplicated: number[] = [];
  const dlqActive: number[] = [];
  for (const topic of tick.topics) {
    for (const p of topic.partitions) {
      partitionIndex.push(`${topic.name}:${p.id}`);
      const rate = round2(Math.max(0, p.producerRateMsgPerSec));
      throughputRawMsgSec.push(rate);
      throughputNormalized.push(round2(Math.min(1, Math.log1p(rate) / LOG_RATE_CEILING)));
      const maxLag = p.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0);
      lagRawOffsets.push(maxLag);
      lagHeatIndex.push(round2(lagHeat(p.consumers)));
      isUnderReplicated.push(p.isrCount < p.replicaCount ? 1 : 0);
      dlqActive.push(topic.dlqRateMsgPerSec > 0 ? 1 : 0);
    }
  }
  return {
    timestamp: tick.timestamp,
    windowSizeTicks,
    partitionIndex,
    lagMeasured: tick.coverage?.groupsMeasured !== false,
    metrics: { throughputNormalized, throughputRawMsgSec, lagHeatIndex, lagRawOffsets, isUnderReplicated, dlqActive },
  };
}

/**
 * The compact history as it stood at `timestampMs`: every entry up to and including that instant
 * (at least the first, so a replay before the history began still draws something).
 */
export function historyUpTo(
  history: readonly CompactTopographyTick[],
  timestampMs: number,
): CompactTopographyTick[] {
  let end = 0;
  while (end < history.length && history[end].timestamp <= timestampMs) end += 1;
  return history.slice(0, Math.max(1, end));
}

/**
 * The history the server kept, followed by the ticks received since. The two are asked for at the
 * same time, and a history that answered second used to erase the ticks that had arrived first.
 */
export function mergeHistory(
  stored: readonly CompactTopographyTick[],
  received: readonly CompactTopographyTick[],
): CompactTopographyTick[] {
  const last = stored[stored.length - 1]?.timestamp ?? -Infinity;
  return [...stored, ...received.filter(t => t.timestamp > last)];
}

/** Order partition indices, first row at the back of the scene. */
export function sortTopographyRows(
  tick: CompactTopographyTick,
  sort: TopographySort,
): number[] {
  const count = tick.partitionIndex.length;
  const order = Array.from({ length: count }, (_, i) => i);
  if (sort === 'topic') {
    return order.sort((a, b) => tick.partitionIndex[a].localeCompare(tick.partitionIndex[b]));
  }
  if (sort === 'lag') {
    return order.sort((a, b) =>
      (tick.metrics.lagRawOffsets[b] ?? 0) - (tick.metrics.lagRawOffsets[a] ?? 0)
      || tick.partitionIndex[a].localeCompare(tick.partitionIndex[b]));
  }
  return order.sort((a, b) =>
    (tick.metrics.throughputRawMsgSec[b] ?? 0) - (tick.metrics.throughputRawMsgSec[a] ?? 0)
    || tick.partitionIndex[a].localeCompare(tick.partitionIndex[b]));
}

/**
 * Aggregates a compact multi-partition tick to 1 ridge per topic (summing throughput, taking max
 * lag, ORing under-replicated flags). Optionally keeps `expandedTopic` split by partition.
 */
export function aggregateCompactTickByTopic(
  tick: CompactTopographyTick,
  expandedTopic: string | null = null,
): CompactTopographyTick {
  const index: string[] = [];
  const norm: number[] = [];
  const rawRate: number[] = [];
  const heat: number[] = [];
  const rawLag: number[] = [];
  const urp: number[] = [];
  const dlq: number[] = [];

  const buckets = new Map<string, { rate: number; lag: number; heat: number; urp: number; dlq: number }>();

  for (let i = 0; i < tick.partitionIndex.length; i++) {
    const key = tick.partitionIndex[i];
    const sep = key.lastIndexOf(':');
    const topic = sep > 0 ? key.substring(0, sep) : key;
    const rate = tick.metrics.throughputRawMsgSec[i] ?? 0;
    const lag = tick.metrics.lagRawOffsets[i] ?? 0;
    const rowHeat = tick.metrics.lagHeatIndex[i] ?? 0;
    const flag = tick.metrics.isUnderReplicated[i] ?? 0;
    const dlqFlag = tick.metrics.dlqActive?.[i] ?? 0;

    if (expandedTopic && topic === expandedTopic) {
      index.push(key);
      rawRate.push(rate);
      norm.push(tick.metrics.throughputNormalized[i] ?? 0);
      rawLag.push(lag);
      heat.push(rowHeat);
      urp.push(flag);
      dlq.push(dlqFlag);
      continue;
    }

    const existing = buckets.get(topic);
    if (existing) {
      existing.rate += rate;
      existing.lag = Math.max(existing.lag, lag);
      existing.heat = Math.max(existing.heat, rowHeat);
      existing.urp = existing.urp || flag ? 1 : 0;
      existing.dlq = existing.dlq || dlqFlag ? 1 : 0;
    } else {
      buckets.set(topic, { rate, lag, heat: rowHeat, urp: flag ? 1 : 0, dlq: dlqFlag ? 1 : 0 });
    }
  }

  for (const [topic, agg] of buckets) {
    index.push(`${topic}:*`);
    rawRate.push(agg.rate);
    norm.push(Math.min(1, Math.log1p(agg.rate) / LOG_RATE_CEILING));
    rawLag.push(agg.lag);
    heat.push(agg.heat);
    urp.push(agg.urp);
    dlq.push(agg.dlq);
  }

  return {
    timestamp: tick.timestamp,
    windowSizeTicks: tick.windowSizeTicks,
    partitionIndex: index,
    lagMeasured: tick.lagMeasured,
    metrics: {
      throughputNormalized: norm,
      throughputRawMsgSec: rawRate,
      lagHeatIndex: heat,
      lagRawOffsets: rawLag,
      isUnderReplicated: urp,
      dlqActive: dlq,
    },
  };
}

/** 1 234 567 as 1.2M: for the narrow column beside the ridges. */
export function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

export function formatRate(msgPerSec: number): string {
  if (!Number.isFinite(msgPerSec) || msgPerSec <= 0) return '0 msg/s';
  if (msgPerSec >= 1_000_000) return `${(msgPerSec / 1_000_000).toFixed(1)}M msg/s`;
  if (msgPerSec >= 1_000) return `${(msgPerSec / 1_000).toFixed(1)}K msg/s`;
  return `${Math.round(msgPerSec)} msg/s`;
}

export function summarizeClusterTick(tick: FlowTelemetryTick | null): {
  throughput: string;
  partitions: number | null;
  brokers: number | null;
  rebalancing: boolean;
} {
  // No tick yet, or a first sample: a rate was not measured, and "0 msg/s" would say it was.
  if (!tick) return { throughput: '— msg/s', partitions: null, brokers: null, rebalancing: false };
  return {
    throughput: tick.coverage?.ratesMeasured === false ? '— msg/s' : formatRate(tick.cluster.throughputMsgPerSec),
    partitions: tick.cluster.totalPartitions,
    brokers: tick.cluster.activeBrokers,
    rebalancing: tick.cluster.rebalancingActive,
  };
}

export interface FlowHotspot {
  id: string;
  severity: 'critical' | 'warning';
  category: 'dlq' | 'urp' | 'rebalance' | 'lag';
  topic: string;
  partitionId?: number;
  summary: string;
  score: number;
  entity: SelectedEntity;
}

/**
 * Extracts actionable real-time anomalies (active DLQ spillovers, under-replicated partitions,
 * consumer group rebalances, and elevated lag) from the latest telemetry tick, ordered by severity.
 */
export function formatDelay(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}

/**
 * Every hotspot of the tick, most severe first. The list shows the first few; the counts come
 * from all of them — capping before counting made the pill say "12 hotspots" for five hundred.
 */
export function detectFlowHotspots(tick: FlowTelemetryTick | null, maxItems = Infinity): FlowHotspot[] {
  if (!tick) return [];
  const hotspots: FlowHotspot[] = [];

  for (const t of tick.topics) {
    if (t.dlqTopic && t.dlqRateMsgPerSec > 0) {
      hotspots.push({
        id: `dlq:${t.name}`,
        severity: 'critical',
        category: 'dlq',
        topic: t.name,
        summary: `DLQ active (${formatRate(t.dlqRateMsgPerSec)})`,
        score: 1_000_000 + t.dlqRateMsgPerSec,
        entity: {
          kind: 'dlq',
          topic: t.name,
          dlqTopic: t.dlqTopic,
          dlqRateMsgPerSec: t.dlqRateMsgPerSec,
          cleanupPolicy: t.cleanupPolicy,
        },
      });
    }

    for (const p of t.partitions) {
      const lead = p.consumers[0];
      const maxLag = p.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0);

      if (p.isrCount < p.replicaCount) {
        hotspots.push({
          id: `urp:${t.name}:${p.id}`,
          severity: 'critical',
          category: 'urp',
          topic: t.name,
          partitionId: p.id,
          summary: `Under-replicated (ISR ${p.isrCount}/${p.replicaCount})`,
          score: 900_000 + (p.replicaCount - p.isrCount) * 1000,
          entity: {
            kind: 'partition',
            topic: t.name,
            partitionId: p.id,
            leaderBrokerId: p.leaderBrokerId,
            isrCount: p.isrCount,
            replicaCount: p.replicaCount,
            producerRateMsgPerSec: p.producerRateMsgPerSec,
            lagOffsets: maxLag,
            cleanupPolicy: t.cleanupPolicy,
          },
        });
      }

      const rebal = p.consumers.find(c => c.status === 'REBALANCING' || c.state.includes('REBALANCE'));
      if (rebal) {
        hotspots.push({
          id: `rebal:${t.name}:${p.id}:${rebal.groupId}`,
          severity: 'warning',
          category: 'rebalance',
          topic: t.name,
          partitionId: p.id,
          summary: `Rebalancing (${rebal.groupId})`,
          score: 500_000 + rebal.lagOffsets,
          entity: {
            kind: 'consumer',
            topic: t.name,
            partitionId: p.id,
            groupId: rebal.groupId,
            lagOffsets: rebal.lagOffsets,
            consumeRateMsgPerSec: rebal.consumeRateMsgPerSec,
            consumerState: rebal.state,
          },
        });
      }

      // By time when the delay is known: 5 000 offsets are 0.1 s on a topic at 50 000 msg/s and
      // most of an hour on one at 2 msg/s. Offsets only decide when there is no rate to divide by.
      const maxDelay = p.consumers.reduce<number | null>(
        (m, c) => (c.lagDelayMs != null && (m === null || c.lagDelayMs > m) ? c.lagDelayMs : m), null);
      const lagSeverity: 'critical' | 'warning' | null = maxDelay !== null
        ? (maxDelay >= LAG_CRITICAL_DELAY_MS ? 'critical' : maxDelay >= LAG_WARNING_DELAY_MS ? 'warning' : null)
        : (maxLag >= LAG_CRITICAL_OFFSETS ? 'critical' : maxLag >= LAG_WARNING_OFFSETS ? 'warning' : null);
      if (lagSeverity) {
        hotspots.push({
          id: `lag:${t.name}:${p.id}`,
          severity: lagSeverity,
          category: 'lag',
          topic: t.name,
          partitionId: p.id,
          summary: maxDelay !== null
            ? `Lag ${maxLag.toLocaleString()} offsets (~${formatDelay(maxDelay)})`
            : `Lag ${maxLag.toLocaleString()} offsets`,
          score: maxDelay ?? maxLag,
          entity: {
            kind: 'partition',
            topic: t.name,
            partitionId: p.id,
            leaderBrokerId: p.leaderBrokerId,
            isrCount: p.isrCount,
            replicaCount: p.replicaCount,
            producerRateMsgPerSec: p.producerRateMsgPerSec,
            lagOffsets: maxLag,
            lagDelayMs: lead?.lagDelayMs ?? null,
            cleanupPolicy: t.cleanupPolicy,
          },
        });
      }
    }
  }

  return hotspots
    .sort((a, b) => (a.severity === b.severity ? b.score - a.score : a.severity === 'critical' ? -1 : 1))
    .slice(0, maxItems);
}

/**
 * Generates an SVG path string (`M x0,y0 L x1,y1 ...`) for a compact sparkline.
 * Returns an empty string when fewer than 2 samples are available.
 */
export function buildSparklinePath(
  values: readonly number[],
  width: number,
  height: number,
  pad = 2,
): string {
  if (values.length < 2 || width <= pad * 2 || height <= pad * 2) return '';
  const maxVal = values.reduce((m, v) => (Number.isFinite(v) && v > m ? v : m), 0);
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const stepX = innerW / (values.length - 1);

  return values
    .map((v, i) => {
      const safe = Number.isFinite(v) && v > 0 ? v : 0;
      const norm = maxVal > 0 ? safe / maxVal : 0;
      const x = pad + i * stepX;
      const y = height - pad - norm * innerH;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/**
 * Merges the latest SSE telemetry tick into the currently selected Inspector entity so numeric
 * KPIs (ingestion, consumption, lag, ISR, consumer state, DLQ rate) stay synchronized with live
 * sparklines instead of freezing at click time.
 */
export function refreshSelectedEntity(
  selected: SelectedEntity | null,
  tick: FlowTelemetryTick | null,
): SelectedEntity | null {
  if (!selected || !tick) return selected;
  const topic = tick.topics.find(t => t.name === selected.topic);
  if (!topic) return selected;

  if (selected.kind === 'dlq') {
    return {
      ...selected,
      dlqTopic: topic.dlqTopic ?? selected.dlqTopic,
      dlqRateMsgPerSec: topic.dlqRateMsgPerSec,
      cleanupPolicy: topic.cleanupPolicy,
    };
  }

  if (selected.aggregated || selected.partitionId === undefined) {
    let totalRate = 0;
    let maxLag = 0;
    let minIsr: number | undefined;
    let maxReplicas: number | undefined;
    for (const p of topic.partitions) {
      totalRate += p.producerRateMsgPerSec;
      maxLag = Math.max(maxLag, p.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0));
      minIsr = minIsr === undefined ? p.isrCount : Math.min(minIsr, p.isrCount);
      maxReplicas = maxReplicas === undefined ? p.replicaCount : Math.max(maxReplicas, p.replicaCount);
    }
    return {
      ...selected,
      producerRateMsgPerSec: totalRate,
      lagOffsets: maxLag,
      isrCount: minIsr ?? selected.isrCount,
      replicaCount: maxReplicas ?? selected.replicaCount,
      dlqRateMsgPerSec: topic.dlqRateMsgPerSec,
      cleanupPolicy: topic.cleanupPolicy,
    };
  }

  const part = topic.partitions.find(p => p.id === selected.partitionId);
  if (!part) return selected;
  const maxLag = part.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0);
  const consumer = selected.groupId
    ? part.consumers.find(c => c.groupId === selected.groupId) ?? part.consumers[0]
    : part.consumers[0];

  return {
    ...selected,
    leaderBrokerId: part.leaderBrokerId,
    isrCount: part.isrCount,
    replicaCount: part.replicaCount,
    producerRateMsgPerSec: part.producerRateMsgPerSec,
    lagOffsets: selected.kind === 'consumer' && consumer ? consumer.lagOffsets : maxLag,
    lagDelayMs: consumer?.lagDelayMs ?? selected.lagDelayMs,
    consumeRateMsgPerSec: consumer?.consumeRateMsgPerSec ?? selected.consumeRateMsgPerSec,
    consumerState: consumer?.state ?? selected.consumerState,
    dlqTopic: topic.dlqTopic ?? selected.dlqTopic,
    dlqRateMsgPerSec: topic.dlqRateMsgPerSec,
    cleanupPolicy: topic.cleanupPolicy,
  };
}

export interface FlowTableRow {
  key: string;
  topic: string;
  partitionId: number;
  rate: number;
  lag: number;
  isrCount: number;
  replicaCount: number;
  state: string;
  dlqRate: number;
  entity: SelectedEntity;
}

/** Flattens the latest telemetry tick into keyboard-accessible, sortable table rows. */
export function flattenTelemetryRows(tick: FlowTelemetryTick | null): FlowTableRow[] {
  if (!tick) return [];
  const rows: FlowTableRow[] = [];
  for (const t of tick.topics) {
    for (const p of t.partitions) {
      const lead = p.consumers[0];
      const maxLag = p.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0);
      rows.push({
        key: `${t.name}:${p.id}`,
        topic: t.name,
        partitionId: p.id,
        rate: p.producerRateMsgPerSec,
        lag: maxLag,
        isrCount: p.isrCount,
        replicaCount: p.replicaCount,
        state: lead?.state ?? 'IDLE',
        dlqRate: t.dlqRateMsgPerSec,
        entity: {
          kind: 'partition',
          topic: t.name,
          partitionId: p.id,
          leaderBrokerId: p.leaderBrokerId,
          isrCount: p.isrCount,
          replicaCount: p.replicaCount,
          producerRateMsgPerSec: p.producerRateMsgPerSec,
          consumeRateMsgPerSec: lead?.consumeRateMsgPerSec ?? 0,
          lagOffsets: maxLag,
          lagDelayMs: lead?.lagDelayMs ?? null,
          consumerState: lead?.state ?? 'IDLE',
          cleanupPolicy: t.cleanupPolicy,
          dlqTopic: t.dlqTopic ?? undefined,
          dlqRateMsgPerSec: t.dlqRateMsgPerSec,
        },
      });
    }
  }
  return rows;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Serializes flattened telemetry rows to RFC 4180 CSV for quick incident copy/export. */
export function flowRowsToCsv(rows: readonly FlowTableRow[]): string {
  const header = 'topic,partition,rate_msg_sec,lag_offsets,isr,replicas,state,dlq_rate_msg_sec';
  const lines = rows.map(r => [
    escapeCsvCell(r.topic),
    r.partitionId,
    r.rate,
    r.lag,
    r.isrCount,
    r.replicaCount,
    escapeCsvCell(r.state),
    r.dlqRate,
  ].join(','));
  return [header, ...lines].join('\n');
}

export interface TopographySnapshot {
  capturedAt: string;
  simulated: boolean;
  cluster: {
    throughputMsgPerSec: number;
    activeBrokers: number;
    totalPartitions: number;
    rebalancingActive: boolean;
  };
  topics: {
    name: string;
    dlqTopic: string | null;
    dlqRateMsgPerSec: number;
    cleanupPolicy: string;
    partitions: {
      id: number;
      isrCount: number;
      replicaCount: number;
      producerRateMsgPerSec: number;
      maxLagOffsets: number;
      consumerState: string;
    }[];
  }[];
  hotspots: {
    severity: 'critical' | 'warning';
    category: 'dlq' | 'urp' | 'rebalance' | 'lag';
    topic: string;
    partitionId?: number;
    summary: string;
  }[];
}

/**
 * Builds an allowlisted JSON incident snapshot containing only metadata, throughput/lag KPIs,
 * and active hotspots — strictly zero Kafka record keys, payloads, headers, or credentials.
 */
export function buildFlowSnapshotJson(
  topology: FlowTopology | null,
  tick: FlowTelemetryTick | null,
  hotspots: readonly FlowHotspot[],
): TopographySnapshot {
  const ts = tick?.timestamp ?? topology?.timestamp ?? Date.now();
  return {
    capturedAt: new Date(ts).toISOString(),
    simulated: tick?.simulated ?? topology?.simulated ?? false,
    cluster: tick ? {
      throughputMsgPerSec: tick.cluster.throughputMsgPerSec,
      activeBrokers: tick.cluster.activeBrokers,
      totalPartitions: tick.cluster.totalPartitions,
      rebalancingActive: tick.cluster.rebalancingActive,
    } : {
      throughputMsgPerSec: 0,
      activeBrokers: topology?.activeBrokers ?? 0,
      totalPartitions: topology?.totalPartitions ?? 0,
      rebalancingActive: false,
    },
    topics: (tick?.topics ?? []).map(t => ({
      name: t.name,
      dlqTopic: t.dlqTopic,
      dlqRateMsgPerSec: t.dlqRateMsgPerSec,
      cleanupPolicy: t.cleanupPolicy,
      partitions: t.partitions.map(p => ({
        id: p.id,
        isrCount: p.isrCount,
        replicaCount: p.replicaCount,
        producerRateMsgPerSec: p.producerRateMsgPerSec,
        maxLagOffsets: p.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0),
        consumerState: p.consumers[0]?.state ?? 'IDLE',
      })),
    })),
    hotspots: hotspots.map(h => ({
      severity: h.severity,
      category: h.category,
      topic: h.topic,
      ...(h.partitionId !== undefined ? { partitionId: h.partitionId } : {}),
      summary: h.summary,
    })),
  };
}
