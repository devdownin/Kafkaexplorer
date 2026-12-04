// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class OffsetHistoryStoreTest {

    private static OffsetHistoryStore.Reading at(long ms) {
        return new OffsetHistoryStore.Reading(ms, Map.of(0, ms), Map.of(0, ms / 2));
    }

    @Test
    void append_returns_what_was_held_before_oldest_first_and_drops_the_expired() throws Exception {
        var store = OffsetHistoryStore.inMemory();
        assertThat(store.append("k", at(1_000), 10_000)).isEmpty();
        store.append("k", at(2_000), 10_000);
        assertThat(store.append("k", at(5_000), 10_000)).extracting(OffsetHistoryStore.Reading::atMs)
                .containsExactly(1_000L, 2_000L);
        assertThat(store.append("k", at(12_500), 10_000)).extracting(OffsetHistoryStore.Reading::atMs)
                .containsExactly(5_000L);
    }

    @Test
    void thinning_keeps_the_oldest_baseline_rather_than_letting_a_burst_push_it_out() {
        List<OffsetHistoryStore.Reading> readings = new ArrayList<>();
        readings.add(at(0));
        for (int i = 0; i < OffsetHistoryStore.MAX_READINGS + 20; i++) readings.add(at(600_000 + i));
        var kept = OffsetHistoryStore.thin(readings);
        assertThat(kept).hasSize(OffsetHistoryStore.MAX_READINGS);
        assertThat(kept.getFirst().atMs()).isZero();
        assertThat(kept.getLast().atMs()).isEqualTo(600_000L + OffsetHistoryStore.MAX_READINGS + 19);
    }

    @Test
    void a_shared_directory_serves_a_second_instance(@TempDir Path directory) throws Exception {
        OffsetHistoryStore.shared(directory).append("k", new OffsetHistoryStore.Reading(1_000,
                Map.of(0, 10L, 1, 20L), Map.of(0, 5L, 1, 15L)), 60_000);
        var held = OffsetHistoryStore.shared(directory).append("k", at(2_000), 60_000);
        assertThat(held).singleElement().satisfies(r -> {
            assertThat(r.atMs()).isEqualTo(1_000L);
            assertThat(r.endOffsets()).isEqualTo(Map.of(0, 10L, 1, 20L));
            assertThat(r.committedOffsets()).isEqualTo(Map.of(0, 5L, 1, 15L));
        });
    }
}
