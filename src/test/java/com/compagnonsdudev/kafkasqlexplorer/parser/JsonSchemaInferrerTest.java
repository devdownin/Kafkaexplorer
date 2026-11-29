// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.parser;

import com.compagnonsdudev.kafkasqlexplorer.config.ExplorerConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.MessageFormat;
import com.compagnonsdudev.kafkasqlexplorer.service.SchemaInferenceService;
import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

public class JsonSchemaInferrerTest {

    @Test
    public void testInferJson() {
        JsonSchemaInferrer inferrer = new JsonSchemaInferrer();
        String json = "{\"id\": 1, \"name\": \"test\", \"price\": 10.5, \"active\": true}";

        Map<String, String> schema = inferrer.infer(json);

        assertEquals("BIGINT", schema.get("id"));
        assertEquals("STRING", schema.get("name"));
        assertEquals("DOUBLE", schema.get("price"));
        assertEquals("BOOLEAN", schema.get("active"));
    }

    @Test
    public void testInferWithNullsPreservesNullForMultiSampleMerge() {
        JsonSchemaInferrer inferrer = new JsonSchemaInferrer();
        Map<String, String> withNulls = inferrer.inferWithNulls("{\"amount\": null, \"count\": 5}");
        assertNull(withNulls.get("amount"));
        assertEquals("BIGINT", withNulls.get("count"));

        SchemaInferenceService service = new SchemaInferenceService(
                new ExplorerConfig(), inferrer, new XmlSchemaInferrer(), null, null);
        Map<String, String> merged = service.inferSchema("orders", MessageFormat.JSON, List.of(
                "{\"amount\": null, \"flag\": true, \"always_null\": null}",
                "{\"amount\": 42.5, \"flag\": 1, \"always_null\": null}"));

        assertEquals("DOUBLE", merged.get("amount"), "null sample must not poison DOUBLE to STRING");
        assertEquals("STRING", merged.get("flag"), "BOOLEAN + BIGINT must widen to STRING");
        assertEquals("STRING", merged.get("always_null"), "all-null field defaults to STRING");
    }
}
