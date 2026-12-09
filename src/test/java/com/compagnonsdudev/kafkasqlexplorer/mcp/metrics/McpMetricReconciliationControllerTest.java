// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.metrics;

import com.compagnonsdudev.kafkasqlexplorer.domain.MetricState;
import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.compagnonsdudev.kafkasqlexplorer.service.MetricService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class McpMetricReconciliationControllerTest {

    private MetricService metricService;
    private McpProperties properties;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        metricService = Mockito.mock(MetricService.class);
        properties = new McpProperties();
        properties.setEnabled(true);
        properties.setMetricReconciliation(true);
        mockMvc = MockMvcBuilders.standaloneSetup(new McpMetricReconciliationController(metricService, properties)).build();
    }

    @Test
    void switchedOffAtRuntimeTheEndpointAnswersNothing() throws Exception {
        properties.setMetricReconciliation(false);
        mockMvc.perform(post("/api/mcp/metrics/reconcile").header(McpMetricReconciliationController.COMMAND_ID_HEADER, "c")
                .contentType(MediaType.APPLICATION_JSON).content("{\"managedBy\":\"kex\",\"commands\":[]}"))
            .andExpect(status().isNotFound());
        Mockito.verifyNoInteractions(metricService);
    }

    @Test
    void aBatchIsBoundAndEachOutcomeIsReturnedWithTheCommandId() throws Exception {
        Mockito.when(metricService.reconcile(eq("kex-sentinel"), eq("cmd-7"), anyList())).thenReturn(List.of(
            new MetricService.ReconcileOutcome("k1", "managed-x", "CREATED", MetricState.ACTIVE, "cmd-7", null),
            new MetricService.ReconcileOutcome("k2", "managed-y", "REJECTED", null, "cmd-7", "template")));

        mockMvc.perform(post("/api/mcp/metrics/reconcile")
                .header(McpMetricReconciliationController.COMMAND_ID_HEADER, "cmd-7")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"managedBy":"kex-sentinel","commands":[
                      {"externalKey":"k1","state":"ACTIVE","metric":{"name":"orders_lag","type":"GAUGE",
                        "templateType":"CONSUMER_TIME_LAG","templateParams":{"topic":"t","group":"g"}}},
                      {"externalKey":"k2","state":"DEPRECATED"}]}
                    """))
            .andExpect(status().isOk())
            .andExpect(header().string(McpMetricReconciliationController.COMMAND_ID_HEADER, "cmd-7"))
            .andExpect(jsonPath("$.outcomes[0].result").value("CREATED"))
            .andExpect(jsonPath("$.outcomes[1].error").value("template"));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<MetricService.ReconcileCommand>> commands = ArgumentCaptor.forClass(List.class);
        Mockito.verify(metricService).reconcile(eq("kex-sentinel"), eq("cmd-7"), commands.capture());
        assertThat(commands.getValue()).hasSize(2);
        assertThat(commands.getValue().get(0).metric().templateType()).isEqualTo("CONSUMER_TIME_LAG");
        assertThat(commands.getValue().get(1).state()).isEqualTo(MetricState.DEPRECATED);
        assertThat(commands.getValue().get(1).metric()).isNull();
    }

    @Test
    void aRequestTheServiceRefusesWholeIsABadRequest() throws Exception {
        Mockito.when(metricService.reconcile(any(), any(), any()))
            .thenThrow(new IllegalArgumentException("A command id is required"));

        mockMvc.perform(post("/api/mcp/metrics/reconcile").contentType(MediaType.APPLICATION_JSON)
                .content("{\"managedBy\":\"kex\",\"commands\":[]}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.error").value("A command id is required"));
    }

    /**
     * The endpoint must never exist without the filter that authenticates it: that filter is
     * registered only with MCP on, so the bean is conditional on the same switch, plus its own.
     */
    @Test
    void theEndpointExistsOnlyWithMcpOnAndReconciliationOptedIn() {
        ConditionalOnProperty condition =
            McpMetricReconciliationController.class.getAnnotation(ConditionalOnProperty.class);
        assertThat(condition.prefix()).isEqualTo("explorer.mcp");
        assertThat(condition.name()).containsExactlyInAnyOrder("enabled", "metric-reconciliation");
        assertThat(condition.havingValue()).isEqualTo("true");
        assertThat(condition.matchIfMissing()).isFalse();
    }
}
