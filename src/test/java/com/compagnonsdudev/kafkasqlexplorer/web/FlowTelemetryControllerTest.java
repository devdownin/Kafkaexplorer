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

import static org.mockito.Mockito.mock;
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
}
