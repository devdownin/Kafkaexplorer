// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp;

import com.compagnonsdudev.kafkasqlexplorer.ExplorerContextTest;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Coverage;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Measured;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.ToolResult;
import com.compagnonsdudev.kafkasqlexplorer.mcp.observability.McpCatalogService;
import com.compagnonsdudev.kafkasqlexplorer.mcp.observability.McpToolSpecificationPostProcessor;
import com.compagnonsdudev.kafkasqlexplorer.mcp.observability.ToolDescriptor;
import com.compagnonsdudev.kafkasqlexplorer.mcp.tools.ConsumerImpactMcpTools;
import io.modelcontextprotocol.json.McpJsonDefaults;
import io.modelcontextprotocol.server.McpServerFeatures.SyncToolSpecification;
import io.modelcontextprotocol.server.McpServerFeatures.SyncResourceSpecification;
import io.modelcontextprotocol.server.McpServerFeatures.SyncResourceTemplateSpecification;
import io.modelcontextprotocol.server.McpServerFeatures.SyncPromptSpecification;
import io.modelcontextprotocol.spec.McpSchema.Tool;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The MCP server, actually started.
 *
 * <p><b>Every other test in this module builds its tool specifications by hand.</b>
 * {@code McpServerConfigurationTest} runs an {@code ApplicationContextRunner} with
 * {@code AutoConfigurations.of()} — empty — so Spring AI's own scanner has never run in a test, the
 * {@code toolSpecs} bean the post-processor exists to post-process has never been built by the
 * framework, and nothing has ever asserted what {@code tools/list} would answer. Two hundred unit
 * tests, and the server had never been started.
 *
 * <p>What that hides is a whole class of failure this suite could not see: Spring AI derives a JSON
 * schema for every {@code @McpTool} method from its signature, and a parameter or return type it
 * cannot express is a startup failure or a missing tool — in production, on the first agent that
 * connects. This module's tools take {@code List<String>} parameters and return a generic
 * {@code ToolResult<T>} over records that nest other records and a generic {@code Measured<T>};
 * none of that was ever put in front of the scanner.
 *
 * <p>{@code webEnvironment} stays {@code MOCK} (the default), and the reason is narrower than it
 * used to be stated. The assertions here are about the tools the framework <em>registered</em>, and
 * a bound port adds nothing to those. It does not follow that nothing needs one: this comment used
 * to end "binding a port would add a listener without adding a fact", and under that reading the
 * server shipped with no reachable endpoint at all — the SSE transport bound where {@code /mcp} was
 * advertised, and the SPA catch-all swallowing the path. Fifteen tools registered, none callable.
 * {@code McpTransportContractTest} is the test that speaks to a bound port as a third-party client;
 * registration and reachability are two facts, and this class asserts one of them.
 */
@ExplorerContextTest
@TestPropertySource(properties = {
    "explorer.mcp.enabled=true",
    // Kept at the shipped default so this test asserts the posture a deployment actually gets.
    "explorer.mcp.readonly=true",
})
class McpServerBootTest {

    /** Every tool this server is expected to publish. A new one lands here or the test says so. */
    private static final List<String> EXPECTED = List.of(
        "kex_list_topics", "kex_describe_topic", "kex_preview_messages",
        "kex_infer_schema", "kex_schema_drift",
        "kex_sql_query", "kex_list_tables",
        "kex_trace_key", "kex_resume_trace", "kex_compare_traces",
        "kex_consumer_lag",
        "kex_process_health", "kex_topic_activity", "kex_diagnose_consumer",
        "kex_flow_health", "kex_compare_process_state", "kex_incident_evidence",
        "kex_dlq_diagnosis",
        "kex_topic_configuration", "kex_topic_policy_review", "kex_consumer_lag_trend", "kex_dlq_review",
        "kex_catch_up_estimate", "kex_pending_business_keys", "kex_consumer_progress", "kex_cluster_health",
        "kex_recent_changes", "kex_deployment_events",
        "kex_compare_windows",
        "kex_deduce_data_model", "kex_build_join",
        "kex_run_audit", "kex_get_audit", "kex_suggest_kpis");

    /**
     * Registered only once an operator approves a series. Their schemas are put in front of the
     * scanner by {@code McpForecastToolsBootTest}, which configures one.
     */
    static final List<String> FORECAST = List.of(
        "kex_list_forecastable_metrics", "kex_metric_history", "kex_forecast_metric",
        "kex_get_forecast_quality", "kex_list_predicted_threshold_breaches",
        "kex_list_forecast_threshold_reaches");

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("kafka.bootstrap-servers", () -> "localhost:9092");
    }

    @Autowired List<SyncToolSpecification> toolSpecs;
    @Autowired List<SyncResourceSpecification> resourceSpecs;
    @Autowired List<SyncResourceTemplateSpecification> resourceTemplateSpecs;
    @Autowired List<SyncPromptSpecification> promptSpecs;
    @Autowired McpCatalogService catalog;
    @Autowired McpToolSpecificationPostProcessor postProcessor;

    @Test
    void spring_ai_registers_resources_and_prompt_workflows() {
        // The scanner must generate the actual MCP specifications, not only retain annotations.
        assertThat(resourceSpecs).extracting(s -> s.resource().uri())
                .contains("kex://contract", "kafka://topics", "kex://skills");
        assertThat(resourceTemplateSpecs).extracting(s -> s.resourceTemplate().uriTemplate())
                .contains("kafka://topics/{topic}", "skill://{name}/SKILL.md");
        assertThat(promptSpecs).extracting(s -> s.prompt().name())
                .contains("kex_incident_triage", "kex_dlq_postmortem", "kex_onboard_domain",
                        "kex_schema_drift_check", "kex_flow_health", "kex_forecast_analysis");
    }

    @Test
    void spring_ai_registers_every_tool_this_server_declares() {
        // The assertion the module could not make before: the framework's scanner accepted every
        // @McpTool signature — the List<String> parameters, the generic ToolResult<T> return, the
        // nested records — and produced a specification for each.
        assertThat(toolSpecs).extracting(spec -> spec.tool().name())
                .containsExactlyInAnyOrderElementsOf(EXPECTED);
    }

    @Test
    void every_registered_tool_carries_a_schema_and_a_description() {
        // A tool whose schema the scanner could not derive is a tool a client cannot call, and a
        // tool with no description is one the model guesses at.
        assertThat(toolSpecs).allSatisfy(spec -> {
            Tool tool = spec.tool();
            assertThat(tool.description())
                    .describedAs("%s must carry the description written for the model", tool.name())
                    .isNotBlank();
            assertThat(tool.inputSchema())
                    .describedAs("%s must carry an input schema", tool.name())
                    .isNotNull();
        });
    }

    @Test
    @SuppressWarnings("unchecked")
    void the_business_impact_tools_declare_their_output_schema() {
        // Their contract is written for an agent that validates the response, so the schema is
        // derived from the records themselves: a field added there is a field the schema carries.
        Map<String, List<String>> expected = Map.of(
                "kex_catch_up_estimate", List.of("backlogRecords", "productionRate", "consumptionRate",
                        "estimatedCatchUpAt", "verdict", "windowStart", "windowEnd"),
                "kex_pending_business_keys", List.of("pendingRecords", "recordsRead", "distinctKeys",
                        "keysUnreadable", "oldestPendingAt", "sampleKeys", "exhaustive"),
                "kex_consumer_progress", List.of("advanced", "recordsConsumedSince", "partitionsAdvanced",
                        "partitionsStalled", "partitionsIdle", "lagNow", "groupState"),
                "kex_cluster_health", List.of("brokersOnline", "brokersExpected", "controllerId",
                        "underReplicatedPartitions", "offlinePartitions", "partitionsBelowMinIsr", "verdict"),
                "kex_recent_changes", List.of("changes", "observedAfter", "observedBy", "observedSince"),
                "kex_deployment_events", List.of("events", "timeSource", "service", "version", "actor"));
        expected.forEach((name, fields) -> {
            Tool tool = toolSpecs.stream().map(SyncToolSpecification::tool)
                    .filter(t -> t.name().equals(name)).findFirst().orElseThrow();
            assertThat(tool.outputSchema()).describedAs("%s declares an output schema", name).isNotNull();
            Map<String, Object> envelope = (Map<String, Object>) tool.outputSchema().get("properties");
            assertThat(envelope).containsKeys("data", "coverage", "warnings", "truncated");
            String schema = String.valueOf(tool.outputSchema());
            fields.forEach(field -> assertThat(schema).describedAs("%s.%s", name, field).contains(field));
        });
    }

    /**
     * The SDK validates a structured result against the declared schema before it answers. An
     * unmeasured value travels as {@code "value": null}, so a schema typed plainly {@code integer}
     * turned every such answer into "output validation failed" — which no test calling the method
     * could see.
     */
    @Test
    void a_declared_output_schema_accepts_an_unmeasured_answer_and_still_refuses_a_wrong_type() {
        Tool tool = toolSpecs.stream().map(SyncToolSpecification::tool)
                .filter(t -> t.name().equals("kex_catch_up_estimate")).findFirst().orElseThrow();
        Measured<Double> none = Measured.unmeasured("no earlier reading");
        var estimate = new ConsumerImpactMcpTools.CatchUpEstimate("orders", "billing", null, Measured.of(15L),
                none, none, Measured.unmeasured("no earlier reading"), Measured.unmeasured("no earlier reading"),
                "NOT_ESTIMABLE", "no earlier reading", Measured.unmeasured("no earlier reading"), null, 15, List.of());
        @SuppressWarnings("unchecked")
        Map<String, Object> answer = McpJsonDefaults.getMapper().convertValue(
                ToolResult.complete(estimate, Coverage.exhausted(1, 3)), Map.class);

        var validator = McpJsonDefaults.getSchemaValidator();
        var response = validator.validate(tool.outputSchema(), answer);
        assertThat(response.valid()).describedAs(response.errorMessage()).isTrue();

        answer.put("truncated", "no");
        assertThat(validator.validate(tool.outputSchema(), answer).valid()).isFalse();
    }

    @Test
    @SuppressWarnings("unchecked")
    void a_process_stage_requires_its_topic_and_nothing_else() {
        // The schema is what the MCP server validates a call against: a stage component left
        // "required" by the generator refused a stage without a consumer group before the tool
        // ran, though the code and its description both treat the group as optional.
        List<SyncToolSpecification> staged = toolSpecs.stream()
                .filter(spec -> properties(spec).containsKey("stages"))
                .toList();
        assertThat(staged).extracting(spec -> spec.tool().name())
                .contains("kex_process_health", "kex_compare_process_state", "kex_incident_evidence");
        assertThat(staged).allSatisfy(spec -> {
            Map<String, Object> stages = (Map<String, Object>) properties(spec).get("stages");
            Map<String, Object> item = (Map<String, Object>) stages.get("items");
            assertThat((List<String>) item.get("required"))
                    .describedAs("%s: a stage requires its topic only", spec.tool().name())
                    .containsExactly("topic");
        });
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> properties(SyncToolSpecification spec) {
        Object properties = spec.tool().inputSchema().get("properties");
        return properties == null ? Map.of() : (Map<String, Object>) properties;
    }

    @Test
    void the_interceptor_wrapped_every_tool_the_framework_registered() {
        // Without this the recorder counts nothing, the output ceiling is unenforced and a guard's
        // JSON-RPC code never reaches the agent — silently, on a serving deployment.
        assertThat(postProcessor.wrappedCount()).isEqualTo(EXPECTED.size());
        assertThat(postProcessor.removedTools()).isEmpty();
    }

    @Test
    void the_shipped_posture_publishes_no_mutating_tool() {
        // readonly=true withholds the write surface at bean registration. kex_dlq_replay is the
        // first write tool: it is not registered, and the catalogue keeps its row with the reason.
        assertThat(catalog.writeSurfaceOpen()).isFalse();
        assertThat(catalog.writeSurfaceExists()).isTrue();
        assertThat(catalog.exposed()).extracting(ToolDescriptor::name)
                .containsExactlyInAnyOrderElementsOf(EXPECTED);
        assertThat(toolSpecs).extracting(spec -> spec.tool().name()).doesNotContain("kex_dlq_replay");
        assertThat(catalog.catalog()).filteredOn(d -> d.name().equals("kex_dlq_replay")).singleElement()
                .satisfies(d -> assertThat(d.visibility().reason()).contains("explorer.mcp.readonly"));
    }

    @Test
    void the_catalogue_describes_exactly_what_the_transport_serves() {
        // The console reads the catalogue and the agent reads tools/list. Two lists that can drift
        // are two answers to "what does this server offer", and the console's whole purpose is to
        // be the one an operator can trust.
        assertThat(catalog.exposed()).extracting(ToolDescriptor::name)
                .containsExactlyInAnyOrderElementsOf(
                        toolSpecs.stream().map(spec -> spec.tool().name()).toList());
    }

    /** Registered only where the shadow runs; its schema is derived in {@code McpForecastToolsBootTest}. */
    static final List<String> SHADOW = List.of("kex_get_shadow_comparison");

    @Test
    void the_shadow_comparison_is_withheld_by_name_with_the_setting_to_change() {
        assertThat(catalog.catalog()).filteredOn(d -> SHADOW.contains(d.name()))
                .singleElement()
                .satisfies(d -> assertThat(d.visibility().reason()).contains("explorer.forecasting.pilot.series"));
    }

    @Test
    void the_forecast_tools_are_withheld_by_name_until_a_series_is_approved() {
        assertThat(catalog.catalog()).filteredOn(d -> FORECAST.contains(d.name()))
                .hasSize(FORECAST.size())
                .allSatisfy(d -> assertThat(d.visibility().reason())
                        .contains("explorer.forecasting.pilot.series"));
    }
}
