// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.web;

import com.compagnonsdudev.kafkasqlexplorer.config.ExplorerConfig;
import com.compagnonsdudev.kafkasqlexplorer.service.FlowTelemetryService;
import com.compagnonsdudev.kafkasqlexplorer.service.FlowTelemetrySimulator;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.FlowTelemetryTick;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class FlowTelemetryControllerTest {

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        FlowTelemetryService service = new FlowTelemetryService(
                mock(KafkaAdminService.class), new ExplorerConfig(), new FlowTelemetrySimulator());
        mockMvc = MockMvcBuilders.standaloneSetup(new FlowTelemetryController(service)).build();
    }

    @Test
    void returnsMockTopologyAndHistory() throws Exception {
        mockMvc.perform(get("/api/flow-telemetry/topology").param("mock", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.simulated").value(true))
                .andExpect(jsonPath("$.topics[0].name").value("payment.transactions"));

        mockMvc.perform(get("/api/flow-telemetry/history").param("mock", "true").param("topics", "orders.lifecycle"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].partitionIndex[0]").value("orders.lifecycle:0"));
    }

    @Test
    void aFailedSendUnsubscribesTheClient() {
        // The ordinary end of a closed tab: the next send throws. That used to set the one
        // `closed` flag the cleanup also guarded on, so the subscriber was never removed and the
        // poller never stopped. Here the emitter is completed first, so the send throws.
        FlowTelemetryService service = mock(FlowTelemetryService.class);
        AtomicReference<FlowTelemetryService.Subscriber> captured = new AtomicReference<>();
        AtomicInteger closes = new AtomicInteger();
        when(service.subscribe(any())).thenAnswer(inv -> {
            captured.set(inv.getArgument(0));
            return (AutoCloseable) closes::incrementAndGet;
        });

        SseEmitter emitter = new FlowTelemetryController(service, Runnable::run).stream(false, null, true);
        emitter.complete();
        FlowTelemetryTick tick = new FlowTelemetryTick(1L, false,
                new FlowTelemetryTick.ClusterSnapshot(0.0, 1, 0, false), List.of());
        captured.get().onTick(tick, FlowTelemetryService.toCompactTick(tick, 16));
        captured.get().onTick(tick, FlowTelemetryService.toCompactTick(tick, 16));

        assertThat(closes.get()).isEqualTo(1);
        assertThat(captured.get().topicFilter()).isEqualTo(Set.of());
    }

    @Test
    void aSlowClientSkipsToTheNewestTickInsteadOfQueueingThem() {
        FlowTelemetryService service = mock(FlowTelemetryService.class);
        AtomicReference<FlowTelemetryService.Subscriber> captured = new AtomicReference<>();
        when(service.subscribe(any())).thenAnswer(inv -> {
            captured.set(inv.getArgument(0));
            return (AutoCloseable) () -> { };
        });
        List<Runnable> queued = new java.util.ArrayList<>();
        new FlowTelemetryController(service, queued::add).stream(false, null, false);

        FlowTelemetryTick tick = new FlowTelemetryTick(1L, false,
                new FlowTelemetryTick.ClusterSnapshot(0.0, 1, 0, false), List.of());
        // Three ticks while the first send has not started: one drain is scheduled, not three.
        captured.get().onTick(tick, null);
        captured.get().onTick(tick, null);
        captured.get().onTick(tick, null);
        assertThat(queued).hasSize(1);
    }
}
