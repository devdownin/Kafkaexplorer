// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.parser;

import com.compagnonsdudev.kafkasqlexplorer.config.KafkaConfig;
import com.compagnonsdudev.kafkasqlexplorer.util.LogSafe;
import io.confluent.kafka.schemaregistry.client.CachedSchemaRegistryClient;
import io.confluent.kafka.schemaregistry.client.SchemaMetadata;
import io.confluent.kafka.schemaregistry.client.SchemaRegistryClient;
import org.apache.avro.Schema;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

@Component
public class AvroSchemaInferrer {

    private static final Logger log = LoggerFactory.getLogger(AvroSchemaInferrer.class);
    private static final int MAX_NESTING_DEPTH = 4;

    private final KafkaConfig kafkaConfig;
    private volatile SchemaRegistryClient schemaRegistryClient;
    private volatile String cachedClientKey;

    public AvroSchemaInferrer(KafkaConfig kafkaConfig) {
        this.kafkaConfig = kafkaConfig;
        String url = kafkaConfig.getSchemaRegistryUrl();
        String auth = kafkaConfig.getSchemaRegistryBasicAuthUserInfo();
        if (url != null && !url.isBlank()) {
            this.schemaRegistryClient = buildClient(url.trim(), auth);
            this.cachedClientKey = clientKey(url.trim(), auth);
        } else {
            this.schemaRegistryClient = null;
            this.cachedClientKey = "";
        }
    }

    private static String clientKey(String url, String auth) {
        return (url == null ? "" : url) + "\0" + (auth == null ? "" : auth);
    }

    private static SchemaRegistryClient buildClient(String url, String auth) {
        if (auth != null && !auth.isBlank()) {
            Map<String, String> props = Map.of(
                    "basic.auth.credentials.source", "USER_INFO",
                    "basic.auth.user.info", auth.trim());
            return new CachedSchemaRegistryClient(url, 100, props);
        }
        return new CachedSchemaRegistryClient(url, 100);
    }

    private SchemaRegistryClient resolveClient() {
        String rawUrl = kafkaConfig.getSchemaRegistryUrl();
        String url = rawUrl == null ? "" : rawUrl.trim();
        String auth = kafkaConfig.getSchemaRegistryBasicAuthUserInfo();
        String desiredKey = clientKey(url, auth);
        if (Objects.equals(desiredKey, cachedClientKey)) {
            return schemaRegistryClient;
        }
        synchronized (this) {
            if (!Objects.equals(desiredKey, cachedClientKey)) {
                this.schemaRegistryClient = url.isEmpty() ? null : buildClient(url, auth);
                this.cachedClientKey = desiredKey;
            }
            return schemaRegistryClient;
        }
    }

    public Map<String, String> infer(String topicName) {
        SchemaRegistryClient client = resolveClient();
        if (client == null) {
            log.warn("Schema Registry URL not configured, cannot infer Avro schema for topic {}",
                LogSafe.name(topicName));
            return Collections.emptyMap();
        }

        try {
            // Confluent Schema Registry convention: <topic>-value
            SchemaMetadata metadata = client.getLatestSchemaMetadata(topicName + "-value");
            Schema schema = new Schema.Parser().parse(metadata.getSchema());
            
            Map<String, String> flinkSchema = new LinkedHashMap<>();
            if (schema.getType() == Schema.Type.RECORD) {
                for (Schema.Field field : schema.getFields()) {
                    flinkSchema.put(field.name(), getFlinkType(field.schema(), 0));
                }
            }
            return flinkSchema;
        } catch (Exception e) {
            log.debug("Failed to fetch Avro schema from registry for topic {}: {}",
                LogSafe.name(topicName), LogSafe.text(e.getMessage()));
            return Collections.emptyMap();
        }
    }

    private String getFlinkType(Schema schema, int depth) {
        Schema.Type type = schema.getType();
        
        // Handle Union types (often used for nullability)
        if (type == Schema.Type.UNION) {
            for (Schema s : schema.getTypes()) {
                if (s.getType() != Schema.Type.NULL) {
                    return getFlinkType(s, depth);
                }
            }
            return "STRING";
        }

        if (schema.getLogicalType() != null) {
            String logicalName = schema.getLogicalType().getName();
            switch (logicalName) {
                case "timestamp-millis":
                case "local-timestamp-millis":
                    return "TIMESTAMP(3)";
                case "timestamp-micros":
                case "local-timestamp-micros":
                    return "TIMESTAMP(6)";
                case "date":
                    return "DATE";
                case "time-millis":
                    return "TIME(3)";
                default:
                    break;
            }
        }

        return switch (type) {
            case INT -> "INT";
            case LONG -> "BIGINT";
            case FLOAT -> "FLOAT";
            case DOUBLE -> "DOUBLE";
            case BOOLEAN -> "BOOLEAN";
            case BYTES, FIXED -> "BYTES";
            case STRING, ENUM -> "STRING";
            case ARRAY -> depth >= MAX_NESTING_DEPTH
                    ? "STRING"
                    : "ARRAY<" + getFlinkType(schema.getElementType(), depth + 1) + ">";
            case MAP -> depth >= MAX_NESTING_DEPTH
                    ? "STRING"
                    : "MAP<STRING, " + getFlinkType(schema.getValueType(), depth + 1) + ">";
            case RECORD -> {
                if (depth >= MAX_NESTING_DEPTH || schema.getFields().isEmpty()) {
                    yield "STRING";
                }
                String fields = schema.getFields().stream()
                        .map(f -> "`" + f.name().replace("`", "``") + "` " + getFlinkType(f.schema(), depth + 1))
                        .collect(Collectors.joining(", "));
                yield "ROW<" + fields + ">";
            }
            default -> "STRING";
        };
    }
}
