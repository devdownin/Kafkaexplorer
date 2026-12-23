// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

/** Contracts of the Topography page: the telemetry it receives and what draws it. */

export type CameraMode = 'FRONT' | 'ANGLED';
export type TopographySort = 'topic' | 'lag' | 'throughput';
export type TopographyAggregateMode = 'auto' | 'topic' | 'partition';
export type ScaleMode = 'log' | 'linear';

export interface PartitionTopology {
  id: number;
  leaderBrokerId: number;
  replicaCount: number;
  isrCount: number;
}

export interface TopicTopology {
  name: string;
  dlqTopic: string | null;
  cleanupPolicy: string;
  retentionMs: number | null;
  partitions: PartitionTopology[];
}

export interface FlowTopology {
  timestamp: number;
  activeBrokers: number;
  totalPartitions: number;
  simulated: boolean;
  topics: TopicTopology[];
  /** Topics this topology does not carry: past the partition cap, or outside the filter. */
  omittedTopics?: string[];
}

export interface ConsumerTelemetry {
  groupId: string;
  lagOffsets: number;
  lagDelayMs: number | null;
  consumeRateMsgPerSec: number;
  state: string;
  status: 'HEALTHY' | 'LAGGING' | 'BACKPRESSURE' | 'REBALANCING' | string;
}

export interface PartitionTelemetry {
  id: number;
  leaderBrokerId: number;
  isrCount: number;
  replicaCount: number;
  producerRateMsgPerSec: number;
  compactionActive: boolean;
  consumers: ConsumerTelemetry[];
}

export interface TopicTelemetry {
  name: string;
  dlqTopic: string | null;
  dlqRateMsgPerSec: number;
  cleanupPolicy: string;
  partitions: PartitionTelemetry[];
}

export interface FlowTelemetryTick {
  timestamp: number;
  simulated: boolean;
  cluster: {
    throughputMsgPerSec: number;
    activeBrokers: number;
    totalPartitions: number;
    rebalancingActive: boolean;
  };
  topics: TopicTelemetry[];
  /** What this tick could not measure (`FlowTelemetryTick.Coverage`); absent means complete. */
  coverage?: TickCoverage;
}

export interface TickCoverage {
  /** False on a first sample: the rates are 0 because a rate needs two samples. */
  ratesMeasured: boolean;
  /** False when consumer groups could not be read: no lag is then a missing reading. */
  groupsMeasured: boolean;
  groupsProblem: string | null;
  groupsRead: number;
  groupsEligible: number;
  partitionsWithoutEndOffset: number;
}

export interface CompactTopographyTick {
  timestamp: number;
  windowSizeTicks: number;
  partitionIndex: string[];
  /** False when consumer groups could not be read: every lag below is then unknown, not zero. */
  lagMeasured?: boolean;
  metrics: {
    throughputNormalized: number[];
    throughputRawMsgSec: number[];
    lagHeatIndex: number[];
    lagRawOffsets: number[];
    /** 1 where the partition's ISR is short of its replicas. */
    isUnderReplicated: number[];
    /**
     * 1 where the topic's DLQ is receiving. It used to be folded into `isUnderReplicated`, one
     * flag for two unrelated facts; the topography still raises the same alert for either.
     * Absent from history recorded before the split.
     */
    dlqActive?: number[];
  };
}

export interface SelectedEntity {
  kind: 'partition' | 'consumer' | 'dlq' | 'compaction';
  topic: string;
  partitionId?: number;
  groupId?: string;
  dlqTopic?: string;
  leaderBrokerId?: number;
  isrCount?: number;
  replicaCount?: number;
  producerRateMsgPerSec?: number;
  consumeRateMsgPerSec?: number;
  lagOffsets?: number;
  lagDelayMs?: number | null;
  consumerState?: string;
  cleanupPolicy?: string;
  retentionMs?: number | null;
  dlqRateMsgPerSec?: number;
  aggregated?: boolean;
}

export interface HoveredEntity {
  entity: SelectedEntity;
  clientX: number;
  clientY: number;
  timestampMs?: number;
}

/** What decides which ridges are drawn, in what order and at what height. */
export interface RidgeOptions {
  sort: TopographySort;
  scaleMode: ScaleMode;
  aggregate: TopographyAggregateMode;
  /** The topic shown partition by partition while the others are one ridge each. */
  expandedTopic: string | null;
  maxRidges: number;
}

export interface TopographyOptions extends RidgeOptions {
  cameraMode: CameraMode;
  /** Height of the controls laid over the top of the canvas, which the scene stays clear of. */
  topInset: number;
  selectedTopic: string | null;
  selectedPartitionId: number | null;
}

export const DEFAULT_TOPOGRAPHY_OPTIONS: TopographyOptions = {
  sort: 'topic',
  scaleMode: 'linear',
  aggregate: 'auto',
  expandedTopic: null,
  maxRidges: 24,
  cameraMode: 'FRONT',
  topInset: 56,
  selectedTopic: null,
  selectedPartitionId: null,
};

export interface RidgeSummary {
  shown: number;
  /** Ridges there would be without the cap. */
  total: number;
  /** One ridge per topic rather than per partition. */
  aggregated: boolean;
  /** The rate, in msg/s, drawn at full height. */
  ceiling: number;
}

/** What the page asks of a drawing: the WebGL scene and its 2D fallback both answer it. */
export interface ITopographyRenderer {
  mount(container: HTMLElement): void;
  resize(width: number, height: number): void;
  setHistory(history: CompactTopographyTick[]): void;
  pushTick(tick: CompactTopographyTick): void;
  setOptions(options: Partial<TopographyOptions>): void;
  resetCamera(): void;
  onSelectEntity(callback: (entity: SelectedEntity | null) => void): void;
  onHoverEntity(callback: (hover: HoveredEntity | null) => void): void;
  /** A double-click: show this topic's partitions, or fold them back. */
  onToggleTopic(callback: (topic: string) => void): void;
  onRidges(callback: (summary: RidgeSummary) => void): void;
  onContextLost?(callback: () => void): void;
  captureDataUrl(): string | null;
  dispose(): void;
}
