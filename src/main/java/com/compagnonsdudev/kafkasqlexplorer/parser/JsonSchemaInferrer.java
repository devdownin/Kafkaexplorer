// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.parser;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

@Component
public class JsonSchemaInferrer {

    private static final Logger log = LoggerFactory.getLogger(JsonSchemaInferrer.class);
    private final ObjectMapper objectMapper = new ObjectMapper();

    public Map<String, String> infer(String json) {
        Map<String, String> raw = inferWithNulls(json);
        Map<String, String> schema = new LinkedHashMap<>();
        raw.forEach((k, v) -> schema.put(k, v != null ? v : "STRING"));
        return schema;
    }

    /**
     * Same as {@link #infer(String)} but preserves {@code null} for JSON {@code null} literals so
     * multi-sample merging in {@code SchemaInferenceService} does not poison numeric/boolean
     * columns into {@code STRING} when one sample carries a null value.
     */
    public Map<String, String> inferWithNulls(String json) {
        // LinkedHashMap: keep the message's field order so generated DDL is deterministic
        Map<String, String> schema = new LinkedHashMap<>();
        try {
            JsonNode root = objectMapper.readTree(json);
            if (root != null && root.isObject()) {
                root.fields().forEachRemaining(entry -> {
                    schema.put(entry.getKey(), getFlinkType(entry.getValue()));
                });
            }
        } catch (Exception e) {
            log.debug("Failed to infer JSON schema from sample: {}", json, e);
        }
        return schema;
    }

    private String getFlinkType(JsonNode node) {
        if (node == null || node.isNull()) return null;
        if (node.isDouble() || node.isFloat() || node.isBigDecimal()) return "DOUBLE";
        if (node.isInt() || node.isLong() || node.isBigInteger()) return "BIGINT";
        if (node.isBoolean()) return "BOOLEAN";
        return "STRING";
    }
}
