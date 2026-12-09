// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.metrics;

import com.compagnonsdudev.kafkasqlexplorer.domain.ApiError;
import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.compagnonsdudev.kafkasqlexplorer.service.MetricService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Metrics created, updated and retired from a design contract (SUPERVISION-METRICS-SCOPE.md).
 *
 * <p>Under {@code /api/mcp/**} on purpose: {@code McpHttpAuthFilter} covers every non-GET call
 * there by exclusion, with the static bearer or the OAuth admin scope, while {@code /api/metrics}
 * has no authentication at all. That is also why the bean exists only with MCP on — the filter is
 * registered under the same condition, and this endpoint must never be reachable without it — and
 * only with {@code explorer.mcp.metric-reconciliation}, the operator's own opt-in for a write.
 *
 * <p>A batch, one command id for all of it, and one outcome per command: a change applied to some
 * metrics of a component and refused for others is visible as exactly that.
 */
@RestController
@RequestMapping("/api/mcp/metrics")
@ConditionalOnProperty(prefix = "explorer.mcp", name = {"enabled", "metric-reconciliation"}, havingValue = "true")
public class McpMetricReconciliationController {

    public static final String COMMAND_ID_HEADER = "X-Command-Id";

    public record ReconcileRequest(String managedBy, List<MetricService.ReconcileCommand> commands) { }

    public record ReconcileResponse(String commandId, List<MetricService.ReconcileOutcome> outcomes) { }

    private final MetricService metricService;
    private final McpProperties properties;

    public McpMetricReconciliationController(MetricService metricService, McpProperties properties) {
        this.metricService = metricService;
        this.properties = properties;
    }

    @PostMapping("/reconcile")
    public ResponseEntity<?> reconcile(@RequestHeader(value = COMMAND_ID_HEADER, required = false) String commandId,
                                       @RequestBody ReconcileRequest request) {
        // Read again per call, not only at registration: a property source refreshed at runtime
        // must be able to close the write, never leave it open behind a stale bean.
        if (!properties.isEnabled() || !properties.isMetricReconciliation()) {
            return ResponseEntity.notFound().build();
        }
        try {
            List<MetricService.ReconcileOutcome> outcomes = metricService.reconcile(
                request == null ? null : request.managedBy(), commandId,
                request == null ? null : request.commands());
            return ResponseEntity.ok()
                .header(COMMAND_ID_HEADER, commandId)
                .body(new ReconcileResponse(commandId, outcomes));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(ApiError.of(e));
        }
    }
}
