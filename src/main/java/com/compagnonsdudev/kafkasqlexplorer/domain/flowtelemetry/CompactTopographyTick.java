// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry;

import java.util.List;

/**
 * Compact flat-array telemetry snapshot tailored for the Thermal Topography 3D view
 * (up to 512+ partitions mapped directly into a GPU DataTexture column).
 */
public record CompactTopographyTick(
        long timestamp,
        int windowSizeTicks,
        List<String> partitionIndex,
        CompactMetrics metrics
) {
    public record CompactMetrics(
            double[] throughputNormalized,
            double[] throughputRawMsgSec,
            double[] lagHeatIndex,
            long[] lagRawOffsets,
            int[] isUnderReplicated,
            // Separate from isUnderReplicated, into which an active DLQ used to be folded.
            int[] dlqActive
    ) {}
}
