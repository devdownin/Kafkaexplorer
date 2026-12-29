// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Coverage;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.ToolResult;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Warning;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpErrorCode;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpToolException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.observability.ToolCategory;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.ai.mcp.annotation.McpTool;
import org.springframework.ai.mcp.annotation.McpToolParam;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;

/**
 * "Was something deployed just before the symptom?" — answered only from a source the operator
 * declared.
 *
 * <p>Kafka keeps no record of an application's deployments, and nothing in a consumer group says
 * which version of a service is running. A deployment is therefore known here only when the
 * operator's CI/CD publishes an event per deployment to a topic and names it in
 * {@code explorer.mcp.deployments.topic}. Without it the answer is {@code NOT_CONFIGURED}, never an
 * empty list: an empty list would read as "nothing was deployed", which nobody measured.
 *
 * <p>A group's members leaving and joining — what a rolling restart looks like from the broker — is
 * {@code kex_recent_changes}' business, and is not relabelled a deployment here.
 */
public class DeploymentEventsMcpTools implements ReadOnlyMcpTools {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final long FUTURE_SKEW_MS = 5_000L;

    /**
     * One deployment as the operator's pipeline reported it. {@code timeSource} is {@code PAYLOAD}
     * when {@code at} comes from the event's own time field and {@code RECORD} when it fell back
     * to the Kafka record timestamp — the instant the event was published, which may lag the
     * deployment.
     *
     * <p>{@code componentId} and {@code commit} are what tie a deployment to a design: the
     * {@code component_id} the component declares in its {@code catalog-info.yaml} and the commit
     * its supervision manifest was produced from. {@code service} is whatever name the pipeline
     * uses, often a directory or an image, and is not an identity. Both are {@code null} when the
     * event does not carry them, never derived from {@code service} or {@code version} — a guessed
     * identity would attach a deployment to the wrong contract.
     */
    public record DeploymentEvent(String at, String timeSource, String service, String componentId, String version,
                                  String commit, String status, String environment, String actor, String description,
                                  int partition, long offset) {
    }

    /**
     * @param status {@code NOT_CONFIGURED} (no topic declared), {@code SOURCE_MISSING} (declared,
     *               absent from the cluster) or {@code READ}
     */
    public record DeploymentEvents(String status, String source, String since, String until,
                                   List<DeploymentEvent> events, int recordsUnreadable) {
    }

    private final KafkaAdminService kafka;
    private final ToolGuard guard;
    private final McpProperties.Deployments settings;
    private final LongSupplier clock;

    public DeploymentEventsMcpTools(KafkaAdminService kafka, ToolGuard guard, McpProperties properties) {
        this(kafka, guard, properties, System::currentTimeMillis);
    }

    DeploymentEventsMcpTools(KafkaAdminService kafka, ToolGuard guard, McpProperties properties, LongSupplier clock) {
        this.kafka = kafka;
        this.guard = guard;
        this.settings = properties.getDeployments();
        this.clock = clock;
    }

    @Override
    public ToolCategory category() {
        return ToolCategory.DIAGNOSTIC;
    }

    @McpTool(name = "kex_deployment_events", generateOutputSchema = true,
            annotations = @McpTool.McpAnnotations(readOnlyHint = true, destructiveHint = false,
                    idempotentHint = true,
                    openWorldHint = true),
            description = """
            Application deployments between two instants, read from the topic where the operator's
            CI/CD publishes one event per deployment (explorer.mcp.deployments.topic): service,
            componentId, version, commit, status, environment, actor, and when. componentId and
            commit are null when the event does not carry them; they are never guessed from the
            service name or the version.

            Kafka itself knows nothing of deployments. When no topic is declared, status is
            NOT_CONFIGURED and the list is empty: that means "no source", never "nothing was
            deployed". SOURCE_MISSING means the declared topic does not exist. Only status READ with
            stopReason EXHAUSTED makes an empty list a negative answer.

            `timeSource` RECORD means the event carried no readable time and `at` is when it was
            published to Kafka. A deployment close to a symptom is a correlation in time, not a
            proven cause. Members of a consumer group leaving and joining are kex_recent_changes.""")
    public ToolResult<DeploymentEvents> deploymentEvents(
            @McpToolParam(description = "Report deployments at or after this instant, ISO-8601") String since,
            @McpToolParam(required = false, description = "Up to this instant, ISO-8601; default now") String until,
            @McpToolParam(required = false, description = "Only these services; default all") List<String> services,
            @McpToolParam(required = false, description = "Only these component ids; default all. An event "
                    + "without a componentId never matches") List<String> components,
            @McpToolParam(required = false, description = "How many records to read; clamped by the server ceiling")
            Integer limit) {
        long startedAt = System.currentTimeMillis();
        long now = clock.getAsLong();
        long sinceMs = parseInstant("since", since);
        long untilMs = until == null || until.isBlank() ? now : parseInstant("until", until);
        if (sinceMs > now + FUTURE_SKEW_MS) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "since (%s) is in the future of this server's clock".formatted(since));
        }
        if (untilMs < sinceMs) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "until (%s) is before since (%s)".formatted(until, since));
        }
        String sinceText = Instant.ofEpochMilli(sinceMs).toString();
        String untilText = Instant.ofEpochMilli(untilMs).toString();
        String topic = settings.getTopic() == null ? "" : settings.getTopic().trim();
        if (topic.isEmpty()) {
            return new ToolResult<>(new DeploymentEvents("NOT_CONFIGURED", null, sinceText, untilText, List.of(), 0),
                    Coverage.partial(0, 0, List.of(), 0, System.currentTimeMillis() - startedAt,
                            StopReason.PARTIAL_FAILURE, null),
                    List.of(Warning.warn("NOT_CONFIGURED", "no deployment source is declared "
                            + "(explorer.mcp.deployments.topic): deployments are unknown, not absent")), false);
        }
        guard.checkTopicScope(topic);

        boolean exists;
        try {
            exists = kafka.listTopics().contains(topic);
        } catch (Exception e) {
            throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                    "the topic list could not be read, so %s was not read: %s".formatted(topic, rootMessage(e)));
        }
        if (!exists) {
            return new ToolResult<>(new DeploymentEvents("SOURCE_MISSING", topic, sinceText, untilText, List.of(), 0),
                    Coverage.partial(1, 0, List.of(topic), 0, System.currentTimeMillis() - startedAt,
                            StopReason.PARTIAL_FAILURE, null),
                    List.of(Warning.warn("SOURCE_MISSING", "the declared deployment topic %s does not exist"
                            .formatted(topic))), false);
        }

        int cap = guard.clampRecords(limit);
        List<Warning> warnings = new ArrayList<>(guard.clampWarnings("limit", limit, cap));
        KafkaAdminService.RecordScan scan;
        try {
            scan = kafka.scanRecordsSinceTimestamp(topic, sinceMs, cap);
        } catch (Exception e) {
            throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                    "reading %s failed: %s".formatted(topic, rootMessage(e)));
        }
        Set<String> wanted = nonBlank(services);
        Set<String> wantedComponents = nonBlank(components);
        List<DeploymentEvent> events = new ArrayList<>();
        int unreadable = 0;
        for (ConsumerRecord<String, String> record : scan.records()) {
            DeploymentEvent event = toEvent(record);
            if (event == null) {
                unreadable++;
                continue;
            }
            long at = Instant.parse(event.at()).toEpochMilli();
            if (at < sinceMs || at > untilMs) continue;
            if (!wanted.isEmpty() && !wanted.contains(event.service())) continue;
            if (!wantedComponents.isEmpty() && !wantedComponents.contains(event.componentId())) continue;
            events.add(event);
        }
        events.sort(Comparator.comparing(DeploymentEvent::at));
        if (unreadable > 0) {
            warnings.add(Warning.warn("RECORDS_UNREADABLE", ("%d record(s) of %s are not JSON objects naming a "
                    + "service (field %s) and were left out").formatted(unreadable, topic, settings.getServiceField())));
        }
        boolean atCap = scan.records().size() >= cap;
        StopReason stop = atCap ? StopReason.RECORD_LIMIT
                : !scan.complete() ? StopReason.PARTIAL_FAILURE : StopReason.EXHAUSTED;
        if (stop == StopReason.PARTIAL_FAILURE) {
            warnings.add(Warning.warn("SCAN_INCOMPLETE", topic + " could not be read to its end; "
                    + "a deployment absent here may exist"));
        }
        Coverage coverage = new Coverage(1, 1, List.of(), scan.records().size(),
                System.currentTimeMillis() - startedAt, stop, Instant.ofEpochMilli(sinceMs),
                Instant.ofEpochMilli(Math.min(untilMs, now)), null);
        return new ToolResult<>(new DeploymentEvents("READ", topic, sinceText, untilText, List.copyOf(events), unreadable),
                coverage, warnings, atCap);
    }

    /** Null when the record is not a JSON object naming a service. */
    private DeploymentEvent toEvent(ConsumerRecord<String, String> record) {
        JsonNode root;
        try {
            root = record.value() == null ? null : JSON.readTree(record.value());
        } catch (Exception e) {
            return null;
        }
        if (root == null || !root.isObject()) return null;
        String service = text(root, settings.getServiceField());
        if (service == null) return null;
        Long payloadTime = time(at(root, settings.getTimeField()));
        long at = payloadTime != null ? payloadTime : record.timestamp();
        return new DeploymentEvent(Instant.ofEpochMilli(at).toString(), payloadTime != null ? "PAYLOAD" : "RECORD",
                scrub(service), scrub(text(root, settings.getComponentIdField())), scrub(text(root, settings.getVersionField())),
                scrub(text(root, settings.getCommitField())), scrub(text(root, settings.getStatusField())),
                scrub(text(root, settings.getEnvironmentField())), scrub(text(root, settings.getActorField())),
                scrub(text(root, settings.getDescriptionField())), record.partition(), record.offset());
    }

    private static Set<String> nonBlank(List<String> values) {
        return values == null ? Set.of()
                : values.stream().filter(v -> v != null && !v.isBlank()).map(String::trim).collect(Collectors.toSet());
    }

    private static JsonNode at(JsonNode root, String path) {
        if (path == null || path.isBlank()) return null;
        JsonNode node = root;
        for (String segment : path.split("\\.")) {
            if (node == null || !node.isObject()) return null;
            node = node.get(segment);
        }
        return node == null || node.isNull() ? null : node;
    }

    private static String text(JsonNode root, String path) {
        JsonNode node = at(root, path);
        if (node == null || node.isContainerNode()) return null;
        String value = node.asText();
        return value.isBlank() ? null : value;
    }

    /** ISO-8601, or epoch milliseconds as a number or a numeric string. Anything else is unread. */
    private static Long time(JsonNode node) {
        if (node == null) return null;
        if (node.isIntegralNumber()) return node.asLong();
        if (!node.isTextual()) return null;
        String value = node.asText().trim();
        if (value.matches("\\d{10,}")) {
            try {
                return Long.parseLong(value);
            } catch (NumberFormatException e) {
                return null; // more digits than a long holds: unread, the record timestamp then dates it
            }
        }
        try {
            return Instant.parse(value).toEpochMilli();
        } catch (DateTimeParseException e) {
            try {
                return OffsetDateTime.parse(value).toInstant().toEpochMilli();
            } catch (DateTimeParseException again) {
                return null;
            }
        }
    }

    private String scrub(String value) {
        return value == null ? null : guard.dlp().scrub(value);
    }

    private static long parseInstant(String name, String value) {
        if (value == null || value.isBlank()) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    name + " is required (ISO-8601, e.g. 2026-12-04T08:15:00Z)");
        }
        try {
            return Instant.parse(value.trim()).toEpochMilli();
        } catch (DateTimeParseException e) {
            try {
                return OffsetDateTime.parse(value.trim()).toInstant().toEpochMilli();
            } catch (DateTimeParseException again) {
                throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                        name + " is not an ISO-8601 instant: " + value);
            }
        }
    }

    private static String rootMessage(Throwable e) {
        Throwable cause = e;
        while (cause.getCause() != null && cause.getCause() != cause) {
            cause = cause.getCause();
        }
        return cause.getMessage() == null ? cause.getClass().getSimpleName() : cause.getMessage();
    }
}
