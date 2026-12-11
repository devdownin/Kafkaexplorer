// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import type { TopicTopology } from './types_bridge';

export const AQUEDUCT_LENGTH = 26;
export const MAX_AQUEDUCT_LANES = 48;
export const LANE_WIDTH = 1.05;
export const LANE_GAP = 0.25;
export const TOPIC_GAP = 1.4;

export interface AqueductLane {
  index: number;
  topic: string;
  partitionId: number;
  z: number;
  width: number;
  hasDlq: boolean;
  dlqTopic: string | null;
}

export interface AqueductTopicGroup {
  topic: string;
  zCenter: number;
  totalWidth: number;
  dlqTopic: string | null;
  lanes: AqueductLane[];
}

export interface AqueductSceneLayout {
  topics: AqueductTopicGroup[];
  lanes: AqueductLane[];
  totalDepth: number;
}

/**
 * Pure layout calculation for Bioluminescent Aqueduct channels, partition lanes,
 * sluice gates and lateral DLQ spillways. Centered around Z = 0.
 */
export function buildAqueductLayout(
  topics: readonly TopicTopology[],
  maxTopics = 5,
): AqueductSceneLayout {
  const shown = topics.slice(0, Math.max(1, maxTopics));
  const rawGroups: AqueductTopicGroup[] = [];
  const allLanes: AqueductLane[] = [];
  let cursorZ = 0;

  for (const topic of shown) {
    const partCount = Math.min(topic.partitions.length, Math.max(1, MAX_AQUEDUCT_LANES - allLanes.length));
    if (partCount <= 0) break;

    const groupStart = cursorZ;
    const groupLanes: AqueductLane[] = [];
    for (let i = 0; i < partCount; i++) {
      const part = topic.partitions[i];
      const z = cursorZ + LANE_WIDTH / 2;
      const lane: AqueductLane = {
        index: allLanes.length,
        topic: topic.name,
        partitionId: part.id,
        z,
        width: LANE_WIDTH,
        hasDlq: Boolean(topic.dlqTopic),
        dlqTopic: topic.dlqTopic,
      };
      groupLanes.push(lane);
      allLanes.push(lane);
      cursorZ += LANE_WIDTH + LANE_GAP;
    }
    const groupWidth = Math.max(LANE_WIDTH, cursorZ - groupStart - LANE_GAP);
    rawGroups.push({
      topic: topic.name,
      zCenter: groupStart + groupWidth / 2,
      totalWidth: groupWidth,
      dlqTopic: topic.dlqTopic,
      lanes: groupLanes,
    });
    cursorZ += TOPIC_GAP;
  }

  const totalDepth = Math.max(1, cursorZ - TOPIC_GAP);
  const offset = totalDepth / 2;
  for (const group of rawGroups) {
    group.zCenter -= offset;
    for (const lane of group.lanes) {
      lane.z -= offset;
    }
  }

  return { topics: rawGroups, lanes: allLanes, totalDepth };
}
