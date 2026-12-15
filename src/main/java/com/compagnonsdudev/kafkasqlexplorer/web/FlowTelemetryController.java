// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.web;

import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.CompactTopographyTick;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.FlowTelemetryTick;
import com.compagnonsdudev.kafkasqlexplorer.domain.flowtelemetry.FlowTopology;
import com.compagnonsdudev.kafkasqlexplorer.service.FlowTelemetryService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.*;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Read-only REST + Server-Sent Events endpoints powering the 3D Flow Studio visualizers
 * (Bioluminescent Aqueduct, Temporal Loom, Thermal Topography).
 */
@RestController
@RequestMapping("/api/flow-telemetry")
public class FlowTelemetryController {

    private static final long SSE_TIMEOUT_MS = 30L * 60L * 1000L; // 30 minutes; EventSource auto-reconnects

    private final FlowTelemetryService telemetryService;
    /**
     * Where each client's sends run. They used to run on the poller's single thread, one client
     * after another, so a slow reader delayed every other client's tick and the next poll.
     */
    private final Executor sendExecutor;

    @Autowired
    public FlowTelemetryController(FlowTelemetryService telemetryService) {
        this(telemetryService, Executors.newVirtualThreadPerTaskExecutor());
    }

    FlowTelemetryController(FlowTelemetryService telemetryService, Executor sendExecutor) {
        this.telemetryService = telemetryService;
        this.sendExecutor = sendExecutor;
    }

    @GetMapping("/topology")
    public FlowTopology topology(
            @RequestParam(name = "mock", defaultValue = "false") boolean mock,
            @RequestParam(name = "topics", required = false) String topicsParam) {
        return telemetryService.getTopology(mock, parseTopicFilter(topicsParam));
    }

    @GetMapping("/history")
    public List<CompactTopographyTick> history(
            @RequestParam(name = "mock", defaultValue = "false") boolean mock,
            @RequestParam(name = "topics", required = false) String topicsParam) {
        return telemetryService.getHistory(mock, parseTopicFilter(topicsParam));
    }

    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(
            @RequestParam(name = "mock", defaultValue = "false") boolean mock,
            @RequestParam(name = "topics", required = false) String topicsParam,
            @RequestParam(name = "includeCompact", defaultValue = "true") boolean includeCompact) {
        Set<String> filter = parseTopicFilter(topicsParam);
        SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
        // Two facts, two flags. `closed` stops further sends; `unsubscribed` guards the one
        // call that takes this client out of the poller. They used to be one flag: a send that
        // failed (the ordinary end of a closed tab) set it, so the cleanup that completion then
        // ran found it already set and never unsubscribed. The subscriber stayed listed, the list
        // never emptied, and the poller kept reading the cluster every second for nobody.
        AtomicBoolean closed = new AtomicBoolean(false);
        AtomicBoolean unsubscribed = new AtomicBoolean(false);
        AtomicReference<AutoCloseable> subscriptionRef = new AtomicReference<>();
        Runnable cleanup = () -> {
            closed.set(true);
            AutoCloseable subscription = subscriptionRef.get();
            if (subscription != null && unsubscribed.compareAndSet(false, true)) {
                try {
                    subscription.close();
                } catch (Exception ignored) {
                    // Best-effort unsubscribe
                }
            }
        };

        // Latest tick only: a client still writing the previous one skips to the newest instead of
        // queueing every tick behind it, which is what a live view wants and what bounds memory.
        AtomicReference<Map<String, Object>> pending = new AtomicReference<>();
        AtomicBoolean draining = new AtomicBoolean(false);
        Runnable[] drain = new Runnable[1];
        drain[0] = () -> {
            Map<String, Object> payload;
            while (!closed.get() && (payload = pending.getAndSet(null)) != null) {
                try {
                    emitter.send(SseEmitter.event()
                            .name("tick")
                            .data(payload, MediaType.APPLICATION_JSON));
                } catch (IOException | IllegalStateException e) {
                    boolean first = !closed.get();
                    cleanup.run();
                    if (first) {
                        try {
                            emitter.complete();
                        } catch (IllegalStateException ignored) {
                            // Already completed
                        }
                    }
                }
            }
            draining.set(false);
            // A tick that landed after the loop's last look and before the flag dropped.
            if (!closed.get() && pending.get() != null && draining.compareAndSet(false, true)) {
                sendExecutor.execute(drain[0]);
            }
        };

        FlowTelemetryService.Subscriber subscriber = new FlowTelemetryService.Subscriber() {
            @Override
            public boolean isMock() {
                return mock;
            }

            @Override
            public Set<String> topicFilter() {
                return filter;
            }

            @Override
            public void onTick(FlowTelemetryTick tick, CompactTopographyTick compact) {
                if (closed.get()) return;
                pending.set(includeCompact
                        ? Map.of("tick", tick, "compact", compact)
                        : Map.of("tick", tick));
                if (draining.compareAndSet(false, true)) {
                    sendExecutor.execute(drain[0]);
                }
            }
        };

        subscriptionRef.set(telemetryService.subscribe(subscriber));
        // The poller may have failed a send between subscribe() and the line above.
        if (closed.get()) cleanup.run();
        emitter.onCompletion(cleanup);
        emitter.onTimeout(() -> {
            cleanup.run();
            emitter.complete();
        });
        emitter.onError(ex -> cleanup.run());
        return emitter;
    }

    private static Set<String> parseTopicFilter(String topicsParam) {
        if (topicsParam == null || topicsParam.isBlank()) return Set.of();
        Set<String> out = new LinkedHashSet<>();
        for (String part : topicsParam.split(",")) {
            String trimmed = part.trim();
            if (!trimmed.isEmpty()) out.add(trimmed);
        }
        return out;
    }
}
