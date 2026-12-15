// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

/**
 * Shared contracts for KafkaExplorer's real-time 3D Flow Studio visualizers:
 * Bioluminescent Aqueduct, Temporal Loom, and Thermal Topography 3D.
 */

export type VisualizerKind = 'aqueduct' | 'loom' | 'topography';
export type CameraMode = 'ISOMETRIC' | 'FREE' | 'TOP_DOWN';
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

export interface VisualizerOptions {
  performanceMode: boolean;
  paused: boolean;
  cameraMode: CameraMode;
  topographySort: TopographySort;
  scaleMode: ScaleMode;
  focusRebalance: boolean;
  maxTopics: number;
  topographyAggregate?: TopographyAggregateMode;
  expandedTopic?: string | null;
  selectedTopic?: string | null;
  selectedPartitionId?: number | null;
}

/**
 * Common hot-swappable renderer contract shared across all three 3D visualizers
 * and the 2D Canvas fallback.
 */
export interface IKafkaVisualizerRenderer {
  mount(container: HTMLElement): void;
  resize(width: number, height: number): void;
  updateTopology(topology: FlowTopology): void;
  pushTelemetryTick(tick: FlowTelemetryTick, compact?: CompactTopographyTick): void;
  pushHistory?(history: CompactTopographyTick[]): void;
  setCameraMode(mode: CameraMode): void;
  setOptions(options: Partial<VisualizerOptions>): void;
  onSelectEntity(callback: (entity: SelectedEntity | null) => void): void;
  onHoverEntity?(callback: (hover: HoveredEntity | null) => void): void;
  onDrillDownTopic?(callback: (topic: string) => void): void;
  onFpsSample?(callback: (fps: number) => void): void;
  onContextLost?(callback: () => void): void;
  captureDataUrl?(): string | null;
  dispose(): void;
}
