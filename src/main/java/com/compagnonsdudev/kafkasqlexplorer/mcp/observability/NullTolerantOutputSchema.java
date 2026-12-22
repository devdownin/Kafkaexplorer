// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.observability;

import io.modelcontextprotocol.server.McpServerFeatures.SyncToolSpecification;
import io.modelcontextprotocol.spec.McpSchema.Tool;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Lets a declared output schema accept the nulls this module's contract sends on purpose.
 *
 * <p>{@code Measured} and {@code Coverage} keep every component on the wire: an unmeasured value is
 * {@code "value": null} beside its reason, a pass with no window has a null {@code windowStart}. The
 * schema Spring AI generates from those records types each property as plainly {@code string} or
 * {@code integer}, and the MCP SDK validates every structured result against it before answering. So
 * each tool that declared an output schema replaced its correct answer with "output validation
 * failed: null found, string expected" — an error to the client, a success to the handler's tests.
 *
 * <p>Applied to every property rather than to a list of nullable ones: the generated schema does not
 * say which components are boxed, and a list kept by hand would miss the next field added. Types are
 * otherwise untouched, so a wrong type is still refused.
 */
final class NullTolerantOutputSchema {

    private static final String NULL = "null";

    private NullTolerantOutputSchema() {
    }

    static SyncToolSpecification apply(SyncToolSpecification specification) {
        Tool tool = specification.tool();
        if (tool.outputSchema() == null) {
            return specification;
        }
        return new SyncToolSpecification(new Tool(tool.name(), tool.title(), tool.description(),
                tool.inputSchema(), widen(tool.outputSchema()), tool.annotations(), tool.meta(),
                tool.icons()), specification.callHandler());
    }

    /** The same schema, each property at any depth also accepting null. The root itself does not. */
    static Map<String, Object> widen(Map<String, Object> schema) {
        Map<String, Object> widened = new LinkedHashMap<>();
        schema.forEach((keyword, value) -> widened.put(keyword, switch (keyword) {
            case "properties" -> eachSchema(value, true);
            case "$defs", "definitions" -> eachSchema(value, false);
            case "items", "additionalProperties" -> value instanceof Map<?, ?> map ? widen(cast(map)) : value;
            case "anyOf", "oneOf", "allOf" -> value instanceof List<?> list
                    ? list.stream().map(s -> s instanceof Map<?, ?> map ? widen(cast(map)) : s).toList()
                    : value;
            default -> value;
        }));
        return widened;
    }

    private static Object eachSchema(Object value, boolean nullable) {
        if (!(value instanceof Map<?, ?> named)) {
            return value;
        }
        Map<String, Object> result = new LinkedHashMap<>();
        cast(named).forEach((name, schema) -> {
            if (schema instanceof Map<?, ?> map) {
                Map<String, Object> widened = widen(cast(map));
                result.put(name, nullable ? orNull(widened) : widened);
            } else {
                result.put(name, schema);
            }
        });
        return result;
    }

    private static Map<String, Object> orNull(Map<String, Object> schema) {
        // A bare type is widened in place, which every client reads; anything else (a $ref, an enum,
        // whose values would exclude null whatever the type says) becomes a choice.
        if (schema.get("type") instanceof String type && !schema.containsKey("enum")
                && !schema.containsKey("const")) {
            if (type.equals(NULL)) {
                return schema;
            }
            Map<String, Object> widened = new LinkedHashMap<>(schema);
            widened.put("type", List.of(type, NULL));
            return widened;
        }
        if (schema.isEmpty() || schema.get("type") instanceof List<?> types && types.contains(NULL)) {
            return schema;
        }
        List<Object> choices = new ArrayList<>();
        choices.add(schema);
        choices.add(Map.of("type", NULL));
        Map<String, Object> choice = new LinkedHashMap<>();
        choice.put("anyOf", choices);
        return choice;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> cast(Map<?, ?> map) {
        return (Map<String, Object>) map;
    }
}
