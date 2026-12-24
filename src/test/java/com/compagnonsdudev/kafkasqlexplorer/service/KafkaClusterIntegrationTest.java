// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.compagnonsdudev.kafkasqlexplorer.config.ExplorerConfig;
import com.compagnonsdudev.kafkasqlexplorer.config.KafkaConfig;
import com.compagnonsdudev.kafkasqlexplorer.config.ProcessMiningConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.KafkaMessage;
import com.compagnonsdudev.kafkasqlexplorer.domain.MessageFormat;
import com.compagnonsdudev.kafkasqlexplorer.domain.MetricConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.QueryRequest;
import com.compagnonsdudev.kafkasqlexplorer.domain.QueryResult;
import com.compagnonsdudev.kafkasqlexplorer.domain.ChangelogInfo;
import com.compagnonsdudev.kafkasqlexplorer.domain.SnapshotConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.TopicDescriptor;
import com.compagnonsdudev.kafkasqlexplorer.parser.AvroSchemaInferrer;
import com.compagnonsdudev.kafkasqlexplorer.parser.JsonSchemaInferrer;
import com.compagnonsdudev.kafkasqlexplorer.parser.XmlSchemaInferrer;
import org.apache.flink.streaming.api.environment.StreamExecutionEnvironment;
import org.apache.flink.table.api.EnvironmentSettings;
import org.apache.flink.table.api.bridge.java.StreamTableEnvironment;
import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.admin.OffsetSpec;
import org.apache.kafka.clients.admin.RecordsToDelete;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.Callback;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.clients.producer.RecordMetadata;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.springframework.test.util.ReflectionTestUtils;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.kafka.KafkaContainer;
import org.testcontainers.utility.DockerImageName;

import java.nio.file.Files;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/**
 * End-to-end checks against a real Kafka 4.4 broker (KRaft, native image) that the
 * mocked unit suite cannot cover: the kafka-clients 4.x admin surface used by
 * {@link KafkaAdminService} (metadata quorum, group listing, feature lag), record
 * sampling through the ConsumerRecord copy path, and a KIP-848 consumer actually
 * joining with the new rebalance protocol.
 *
 * Skipped automatically when no Docker daemon is available (e.g. restricted
 * sandboxes); runs in CI and on developer machines.
 */
@Testcontainers(disabledWithoutDocker = true)
class KafkaClusterIntegrationTest {

    /**
     * Two knobs beyond the image, and neither is decoration.
     *
     * <p>{@code withStartupAttempts(3)} exists because a launch that fails is not a test that
     * failed: it happened twice in twelve hours on hosted runners — once here, once on a push to
     * {@code main} — and it takes the whole {@code mvn verify} down with it, this class's own
     * assertions never having run. It was 2, and 2 was not enough: a later pull request lost its
     * {@code build} job to the same "Container startup failed for image apache/kafka-native:4.4.0"
     * with 797 tests green beside it, and a manual re-run of the job was all it took to pass.
     * Three attempts is not a claim that three is the right number — it is one more than the
     * count observed to be insufficient, alongside the CI step that now pulls the image before
     * the suite runs, so a registry that cannot be reached is named as such instead of arriving
     * as a failed test. That is survivable on a pull request, where a re-run costs a
     * few minutes; it is not on {@code release.yml}, which gates a tag on the same {@code verify}
     * and offers no way to retry without cutting the version again. One retry turns the commonest
     * infrastructure hiccup into a delay instead of a failed release.
     *
     * <p>The startup timeout is raised from the 60 s default because it is measured against a
     * cold pull of the image on a runner that may also be pulling for the {@code docker} job:
     * the wait strategy is what decides whether a slow pull reads as a broken broker. Both are
     * bounded — this must never become an unbounded wait, which is how a wedged container turns
     * into a six-hour job.
     *
     * <p>Deliberately <em>not</em> a retry around the assertions: a broker that started and then
     * misbehaved is a finding, and re-running that would hide exactly what this class exists to
     * catch.
     */
    @Container
    static final KafkaContainer KAFKA = new KafkaContainer(DockerImageName.parse("apache/kafka-native:4.4.0"))
        .withStartupAttempts(3)
        .withStartupTimeout(Duration.ofMinutes(3));

    private static final String TOPIC = "it.orders.json";
    /** Empty, and written to by the INSERT-job case below. */
    private static final String SINK_TOPIC = "it.orders.json.sink";
    /** Three partitions, four records each, then everything below offset 2 deleted. */
    private static final String TRIMMED_TOPIC = "it.trimmed.multipart";
    private static final int TRIMMED_PARTITIONS = 3;
    private static final int TRIMMED_PER_PARTITION = 4;
    private static final int TRIMMED_DELETED_BELOW = 2;

    private static KafkaAdminService adminService;
    private static KafkaConfig kafkaConfig;

    @BeforeAll
    static void setUp() throws Exception {
        kafkaConfig = new KafkaConfig();
        kafkaConfig.setBootstrapServers(KAFKA.getBootstrapServers());
        kafkaConfig.setSchemaRegistryUrl(null); // no registry in this stack
        adminService = new KafkaAdminService(kafkaConfig);
        adminService.init();

        Properties props = new Properties();
        props.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        props.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        props.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());

        Properties adminProps = new Properties();
        adminProps.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        try (Admin admin = Admin.create(adminProps)) {
            createTopicsAndAwaitLeaders(admin,
                new NewTopic(TOPIC, 1, (short) 1),
                new NewTopic(TRIMMED_TOPIC, TRIMMED_PARTITIONS, (short) 1),
                new NewTopic(SINK_TOPIC, 1, (short) 1));

            try (KafkaProducer<String, String> producer = new CheckedProducer(props)) {
                for (int i = 0; i < 3; i++) {
                    producer.send(new ProducerRecord<>(TOPIC, "key-" + i, "{\"id\": " + i + ", \"status\": \"NEW\"}"));
                }
                for (int partition = 0; partition < TRIMMED_PARTITIONS; partition++) {
                    for (int i = 0; i < TRIMMED_PER_PARTITION; i++) {
                        producer.send(new ProducerRecord<>(TRIMMED_TOPIC, partition,
                            "key-" + partition + "-" + i,
                            "{\"id\": \"" + partition + "-" + i + "\"}"));
                    }
                }
                producer.flush();
            }

            // What retention does, done on purpose: the oldest records are deleted and the log
            // start offset moves past 0. Nothing else in the suite produces this state, and it is
            // the state in which seeking to 0 is out of range.
            Map<TopicPartition, RecordsToDelete> toDelete = new java.util.HashMap<>();
            for (int partition = 0; partition < TRIMMED_PARTITIONS; partition++) {
                toDelete.put(new TopicPartition(TRIMMED_TOPIC, partition),
                    RecordsToDelete.beforeOffset(TRIMMED_DELETED_BELOW));
            }
            admin.deleteRecords(toDelete).all().get();
        }
    }

    private static KafkaSnapshotReader snapshotReader() {
        ProcessMiningConfig processMiningConfig = new ProcessMiningConfig();
        return new KafkaSnapshotReader(kafkaConfig, adminService, processMiningConfig,
            new PayloadDigestService(processMiningConfig));
    }

    /**
     * A query engine wired to this broker, built on demand.
     *
     * <p>Not a field: it starts a local Flink cluster, and only the two metric-path cases below
     * need one — the rest of this class talks to the broker directly.
     */
    private static FlinkSqlService flinkService() throws Exception {
        StreamExecutionEnvironment env = StreamExecutionEnvironment.createLocalEnvironment();
        StreamTableEnvironment tableEnv = StreamTableEnvironment.create(env,
            EnvironmentSettings.newInstance().inStreamingMode().build());

        ExplorerConfig config = new ExplorerConfig();
        config.setDefaultMaxRows(50);
        config.setDefaultQueryTimeoutMs(10_000);
        config.setFlinkTableStorePath(Files.createTempFile("it-flink-tables-", ".json").toString());

        SchemaInferenceService schemaInference = new SchemaInferenceService(
            config, new JsonSchemaInferrer(), new XmlSchemaInferrer(),
            new AvroSchemaInferrer(kafkaConfig), adminService);
        DdlGeneratorService ddlGenerator =
            new DdlGeneratorService(kafkaConfig, new NamingConventionService());

        FlinkRuntimeCoordinator coordinator = new FlinkRuntimeCoordinator(tableEnv);
        return new FlinkSqlService(tableEnv, coordinator, config,
            new SqlQueryValidator(config, tableEnv, coordinator),
            adminService, schemaInference, ddlGenerator,
            new FlinkTableStore(config));
    }

    /** The value a count-delta metric publishes: the last numeric row, never the first. */
    private static Double lastMetricValue(QueryResult result) {
        Double last = null;
        for (Map<String, Object> row : result.rows()) {
            if (row.get("metric_value") instanceof Number n) last = n.doubleValue();
        }
        return last;
    }

    @AfterAll
    static void tearDown() {
        if (adminService != null) {
            adminService.close();
        }
    }

    @Test
    void listsTopicsAndCountsMessages() throws Exception {
        List<String> topics = adminService.listTopics();
        assertTrue(topics.contains(TOPIC), "produced topic should be listed");

        Map<String, Long> sizes = adminService.getTopicsSize(List.of(TOPIC));
        assertEquals(3L, sizes.get(TOPIC), "all produced messages should be counted");
    }

    @Test
    void samplesEarliestRecordsWithValues() {
        List<ConsumerRecord<String, String>> records = adminService.getEarliestRecords(TOPIC, 10);
        assertEquals(3, records.size());
        assertTrue(records.get(0).value().contains("\"status\""), "JSON payload should round-trip");
        assertNotNull(records.get(0).key());
    }

    /**
     * A snapshot read of a topic retention has trimmed returns the records that are still there.
     *
     * <p>The seek used to clamp at {@code 0}, which on a trimmed log is below the first surviving
     * record: the position is out of range, the consumer applies {@code auto.offset.reset} —
     * {@code latest}, in this mode — and jumps to the end. Nothing is delivered and a topic full of
     * records reads as an empty one, which is indistinguishable from a quiet cluster by anything
     * downstream. No mocked consumer can catch this: {@code MockConsumer} emulates neither the
     * out-of-range condition nor the reset, so the fault only exists against a real broker.
     */
    @Test
    void readsATopicWhoseOldestRecordsRetentionHasDeleted() {
        List<KafkaMessage> messages = snapshotReader()
            .read(List.of(TRIMMED_TOPIC), SnapshotConfig.latestN(200));

        int surviving = TRIMMED_PARTITIONS * (TRIMMED_PER_PARTITION - TRIMMED_DELETED_BELOW);
        assertEquals(surviving, messages.size(),
            "seeking below the log start resets to the end and delivers nothing");
        assertTrue(messages.stream().allMatch(m -> TRIMMED_TOPIC.equals(m.topic())));
    }

    /**
     * A snapshot read of several topics returns all of them, not whichever answered first.
     *
     * <p>Two faults produced the same symptom against a real broker and neither is reproducible
     * against a mock: a loop that stopped at the first empty poll — which a fresh consumer very
     * often returns while metadata resolves — and one that compared {@code consumer.position()},
     * the client's prefetch position, which runs ahead of what has been delivered. Measured on the
     * demo cluster, one poll delivered two records of one topic while position() reported the log
     * end for all eighteen partitions.
     */
    @Test
    void readsEveryTopicOfAMultiTopicSnapshot() {
        List<KafkaMessage> messages = snapshotReader()
            .read(List.of(TOPIC, TRIMMED_TOPIC), SnapshotConfig.latestN(200));

        assertEquals(Set.of(TOPIC, TRIMMED_TOPIC),
            messages.stream().map(KafkaMessage::topic).collect(java.util.stream.Collectors.toSet()),
            "a topic whose records arrive after another's must still be sampled");
        assertEquals(3 + TRIMMED_PARTITIONS * (TRIMMED_PER_PARTITION - TRIMMED_DELETED_BELOW),
            messages.size(), "every surviving record of both topics");
    }

    /**
     * And the audit's own sampling path, which shares the defect and the fix.
     * {@code getEarliestRecords} reads through {@code drain()}, whose cursor used to be
     * {@code position()} as well.
     */
    @Test
    void samplesEveryPartitionOfATrimmedTopic() {
        List<ConsumerRecord<String, String>> records =
            adminService.getEarliestRecords(TRIMMED_TOPIC, 100);

        assertEquals(TRIMMED_PARTITIONS * (TRIMMED_PER_PARTITION - TRIMMED_DELETED_BELOW),
            records.size(), "the audit samples a trimmed, multi-partition topic in full");
    }

    /**
     * The consumer pool, against a real broker — the only place it can be checked at all.
     *
     * <p>It ships disabled, so without this nothing would ever run the enabled path: the unit
     * tests drive a {@code MockConsumer}, which cannot reproduce what makes lending a client risky
     * in the first place — a real assignment, a real fetch buffer, and a partition paused by a
     * read that has finished with it. What matters is not that the second read is faster but that
     * it returns the <em>same records</em> as the first: a consumer handed back dirty delivers
     * nothing, and from outside that is indistinguishable from an empty topic.
     */
    @Test
    void pooledReadsReturnTheSameRecordsAsUnpooledOnes() throws Exception {
        List<ConsumerRecord<String, String>> unpooled = adminService.getEarliestRecords(TRIMMED_TOPIC, 100);

        ExplorerConfig pooling = new ExplorerConfig();
        pooling.setConsumerPoolSize(2);
        KafkaAdminService pooled = new KafkaAdminService(kafkaConfig);
        java.lang.reflect.Field field = KafkaAdminService.class.getDeclaredField("explorerConfig");
        field.setAccessible(true);
        field.set(pooled, pooling);
        pooled.init();
        try {
            // Three reads through one pool of two: the second and third are served by a consumer a
            // previous read assigned, seeked and left with paused partitions behind it.
            for (int attempt = 1; attempt <= 3; attempt++) {
                assertEquals(unpooled.size(), pooled.getEarliestRecords(TRIMMED_TOPIC, 100).size(),
                    "read " + attempt + " through the pool must see the whole trimmed topic");
            }
            // A different topic through the same pool. Two ways this can go wrong and only one of
            // them is visible as an empty list: a stale assignment answers with nothing, and a
            // fetch buffer the reset did not clear answers with the *previous topic's* records
            // mixed into this one's — which no count would catch, so the topic of every record is
            // what is asserted.
            List<ConsumerRecord<String, String>> other = pooled.getEarliestRecords(TOPIC, 100);
            assertFalse(other.isEmpty(), "a pooled consumer must be reusable across topics");
            assertTrue(other.stream().allMatch(r -> TOPIC.equals(r.topic())),
                "a pooled consumer must not carry records from the topic it read before");
        } finally {
            pooled.close();
        }
    }

    @Test
    void clusterDetailsExposeKraftQuorumGroupsAndFeatures() {
        Map<String, Object> details = adminService.getClusterDetails();
        assertNull(details.get("error"), "cluster details should not degrade to an error");
        assertNotNull(details.get("clusterId"));

        @SuppressWarnings("unchecked")
        Map<String, Object> quorum = (Map<String, Object>) details.get("kraftQuorum");
        assertNotNull(quorum, "KRaft broker must expose the metadata quorum");
        assertTrue((int) quorum.get("leaderId") >= 0);
        assertFalse(((List<?>) quorum.get("voters")).isEmpty(), "single combined node is a voter");

        assertNotNull(details.get("groups"), "Kafka 4 broker must support ListGroups");

        // A freshly formatted 4.3 broker finalizes metadata.version at the release level:
        // it must never be reported as lagging (that signal is reserved for real
        // half-finished rolling upgrades).
        List<Map<String, Object>> lagging = adminService.getLaggingFeatures();
        assertTrue(lagging.stream().noneMatch(f -> "metadata.version".equals(f.get("feature"))),
                "fresh cluster should not report a lagging metadata.version, got: " + lagging);
    }

    @Test
    void kip848ConsumerJoinsAndIsListedWithConsumerType() throws Exception {
        String groupId = "it-kip848-group";
        Properties props = new Properties();
        props.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        props.put(ConsumerConfig.GROUP_ID_CONFIG, groupId);
        props.put(ConsumerConfig.GROUP_PROTOCOL_CONFIG, "consumer"); // KIP-848
        props.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        props.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        props.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());

        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(props)) {
            consumer.subscribe(List.of(TOPIC));

            int received = 0;
            long deadline = System.currentTimeMillis() + 30_000;
            while (received < 3 && System.currentTimeMillis() < deadline) {
                received += consumer.poll(Duration.ofMillis(500)).count();
            }
            assertEquals(3, received, "KIP-848 consumer should receive every produced message");

            @SuppressWarnings("unchecked")
            List<Map<String, Object>> groups =
                    (List<Map<String, Object>>) adminService.getClusterDetails().get("groups");
            Map<String, Object> group = groups.stream()
                    .filter(g -> groupId.equals(g.get("groupId")))
                    .findFirst()
                    .orElseThrow(() -> new AssertionError("group " + groupId + " not listed in " + groups));
            assertEquals("CONSUMER", group.get("type"), "KIP-848 group must be listed with the CONSUMER type");
        }
    }

    /**
     * Whether this connector can bound a scan at all — the question D1 was fixed on a reading of
     * the documentation, and that only a broker can answer.
     *
     * <p>It answered no. {@code flink-connector-kafka:5.0.0-2.2} refuses
     * {@code scan.bounded.mode} outright, and the shape of that refusal is the part worth pinning:
     * {@code FlinkSqlService} classifies it as an <em>engine</em> failure, so it falls back to the
     * direct reader and returns rows with <b>no error</b>. A caller cannot tell the option was
     * rejected — which is why {@code MetricService} no longer sends it, and why the degrade-once
     * latch that was written to make sending it safe could never have fired.
     *
     * <p>The day a connector bump supports the option, this test fails and says so. That is the
     * point of asserting the current answer rather than working around it.
     */
    /**
     * The generated table is one this connector accepts — asserted where only a real one can say so.
     *
     * <p>{@code DdlGeneratorService} declares the format as {@code value.format}, so its options
     * have to carry the {@code value.} prefix too, and it wrote {@code json.ignore-parse-errors}
     * bare. {@code FactoryUtil.validateUnconsumedKeys} rejects that — but only when Flink builds
     * a source or a sink from the table, never at {@code CREATE TABLE}, which validates nothing.
     * So registration succeeded, every JSON topic's table was unusable by the planner, and the
     * SELECT path swallowed it whole: an unconsumed-option {@code ValidationException} is an
     * engine failure, so the query fell back to the direct reader and returned rows — without
     * JOIN or subquery support, with three such failures enough to disable the planner for the
     * rest of the process. Nothing on screen said the engine had changed.
     *
     * <p>A string assertion on the generated DDL would have pinned whatever was written and
     * caught nothing: the fact under test is that <em>Flink</em> accepts the key. Hence this
     * class, on the rule it already follows — a defect produced by the client's own behaviour is
     * asserted against the real client.
     *
     * <p>{@code maxRows} is the record count of the topic, because the collection loop stops at
     * the row limit and a streaming source never ends: asking for more would spend the budget and
     * come back as a timeout, which falls back too and would make this test pass for the wrong
     * reason.
     */
    @Test
    void theGeneratedTableIsOneThePlannerCanReadFrom() throws Exception {
        FlinkSqlService flink = flinkService();
        String table = DdlGeneratorService.toTableName(TOPIC);

        QueryResult result = flink.executeSql(QueryRequest.sql(
            "SELECT id, status FROM " + table, 3, 30_000L, "earliest-offset"));

        assertNull(result.error(), String.valueOf(result.error()));
        assertEquals("FLINK", result.engine(),
            "the auto-registered table must be readable by the planner — KAFKA_DIRECT here means "
                + "the connector refused an option in the generated WITH clause and the SELECT "
                + "silently fell back");
        assertEquals(3, result.rows().size());
    }

    /**
     * The topic's own name — quoted, or bare — reaches the table registered for it.
     *
     * <p>Against a mock this proves a string was rewritten; here the planner has to read the
     * records, so a rewrite that produced a name the catalogue does not hold would come back as a
     * fallback to the direct reader, which {@code engine} gives away. The bare dotted form is the
     * one with a second meaning (database {@code it}, table {@code orders}), and none exists here.
     */
    @Test
    void aTopicNamedByItsOwnNameIsReadByThePlanner() throws Exception {
        FlinkSqlService flink = flinkService();

        for (String from : List.of("\"" + TOPIC + "\"", TOPIC)) {
            QueryResult result = flink.executeSql(QueryRequest.sql(
                "SELECT id, status FROM " + from, 3, 30_000L, "earliest-offset"));

            assertNull(result.error(), "FROM " + from + ": " + result.error());
            assertEquals("FLINK", result.engine(),
                "FROM " + from + " must reach the planner, not fall back to the direct reader");
            assertEquals(3, result.rows().size(), "FROM " + from);
        }
    }

    /** A bounded Flink source must read the same fixed Kafka slice as the direct reader. */
    @Test
    void boundedFlinkOffsetPrototypeMatchesDirectSnapshot() throws Exception {
        FlinkSqlService flink = flinkService();
        String table = "it_bounded_offset_probe";
        String starts = "partition:0,offset:2;partition:1,offset:2;partition:2,offset:2";
        String ends = "partition:0,offset:4;partition:1,offset:4;partition:2,offset:4";
        String ddl = "CREATE TABLE " + table + " (id STRING, "
            + "kafka_partition INT METADATA FROM 'partition' VIRTUAL, "
            + "kafka_offset BIGINT METADATA FROM 'offset' VIRTUAL) WITH ("
            + "'connector' = 'kafka', 'topic' = '" + TRIMMED_TOPIC + "', "
            + "'properties.bootstrap.servers' = '" + KAFKA.getBootstrapServers() + "', "
            + "'value.format' = 'json', 'scan.startup.mode' = 'specific-offsets', "
            + "'scan.startup.specific-offsets' = '" + starts + "', "
            + "'scan.bounded.mode' = 'specific-offsets', "
            + "'scan.bounded.specific-offsets' = '" + ends + "')";
        QueryResult created = flink.executeSql(QueryRequest.ddl(ddl, 30_000L));
        assertNull(created.error(), String.valueOf(created.error()));

        List<ConsumerRecord<String, String>> direct = adminService.getEarliestRecords(TRIMMED_TOPIC, 100);
        assertEquals(6, direct.size());
        KafkaAdminService.RecordScan completeScan = adminService.scanEarliestRecords(TRIMMED_TOPIC, 100);
        assertTrue(completeScan.complete());
        assertEquals(3, completeScan.boundaries().size());
        assertTrue(completeScan.boundaries().stream().allMatch(b ->
            b.startOffset() == 2 && b.endOffsetExclusive() == 4 && b.nextOffset() == 4));
        assertFalse(adminService.scanEarliestRecords(TRIMMED_TOPIC, 3).complete());
        QueryResult rows = flink.executeSql(new QueryRequest(
            "SELECT id, kafka_partition, kafka_offset FROM " + table,
            null, 10, 30_000L, null, null, false, true));
        assertNull(rows.error(), String.valueOf(rows.error()));
        assertEquals("FLINK", rows.engine());
        assertEquals(direct.stream().map(r -> r.partition() + ":" + r.offset()).collect(java.util.stream.Collectors.toSet()),
            rows.rows().stream().map(r -> r.get("kafka_partition") + ":" + r.get("kafka_offset"))
                .collect(java.util.stream.Collectors.toSet()));

        QueryResult count = flink.executeSql(new QueryRequest(
            "SELECT COUNT(*) AS n FROM " + table, null, 20, 30_000L, null, null, false, true));
        assertNull(count.error(), String.valueOf(count.error()));
        assertEquals("FLINK", count.engine());
        assertNotNull(count.changelog());
        assertFalse(count.changelog().capReached(), "the final aggregate update must be collected");
        assertTrue(count.changelog().sourceCompleted(), "bounded Kafka source must end before the row cap");
        assertEquals(6L, ((Number) count.rows().get(count.rows().size() - 1).get("n")).longValue());
    }

    @Test
    void editorSnapshotRunsTheGeneratedTableOverCapturedOffsets() throws Exception {
        FlinkSqlService flink = flinkService();
        List<KafkaAdminService.SnapshotRange> bounds = adminService.captureSnapshotRanges(TRIMMED_TOPIC);
        assertEquals(3, bounds.size());
        assertTrue(bounds.stream().allMatch(b -> b.beginning() == 2 && b.endExclusive() == 4));

        QueryResult result = flink.executeSql(new QueryRequest(
            "SELECT id FROM it_trimmed_multipart", null, 20, 30_000L, null,
            null, false, true, true));
        assertNull(result.error(), String.valueOf(result.error()));
        assertEquals("FLINK", result.engine());
        assertEquals(6, result.rows().size());
        assertTrue(result.scanInfo().contains("Source completed within the row cap"));
        assertTrue(result.scanInfo().contains("partition 0: [2, 4)"));
    }

    /** Later appends must not leak into the frozen slice, even across eight partitions. */
    @Test
    void boundedFlinkSnapshotKeepsSelectiveFilterStableAfterAppends() throws Exception {
        String topic = "it.bounded.concurrent";
        int partitions = 8;
        Properties adminProps = new Properties();
        adminProps.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        Properties producerProps = new Properties();
        producerProps.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        producerProps.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        producerProps.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        try (Admin admin = Admin.create(adminProps)) {
            createTopicsAndAwaitLeaders(admin, new NewTopic(topic, partitions, (short) 1));
        }
        try (KafkaProducer<String, String> producer = new CheckedProducer(producerProps)) {
            for (int partition = 0; partition < partitions; partition++) {
                producer.send(new ProducerRecord<>(topic, partition, null,
                    "{\"id\":\"" + partition + "-keep\",\"status\":\"KEEP\"}"));
                producer.send(new ProducerRecord<>(topic, partition, null,
                    "{\"id\":\"" + partition + "-drop\",\"status\":\"DROP\"}"));
            }
            producer.flush();

            TopicDescriptor snapshot = adminService.getTopicDescriptor(topic);
            List<ConsumerRecord<String, String>> direct = adminService.getEarliestRecords(topic, 100);
            assertEquals(16, direct.size());
            for (int partition = 0; partition < partitions; partition++) {
                producer.send(new ProducerRecord<>(topic, partition, null,
                    "{\"id\":\"" + partition + "-late\",\"status\":\"KEEP\"}"));
            }
            producer.flush();

            String starts = java.util.stream.IntStream.range(0, partitions)
                .mapToObj(p -> "partition:" + p + ",offset:" + snapshot.minOffsets().get(p))
                .collect(java.util.stream.Collectors.joining(";"));
            String ends = java.util.stream.IntStream.range(0, partitions)
                .mapToObj(p -> "partition:" + p + ",offset:" + snapshot.maxOffsets().get(p))
                .collect(java.util.stream.Collectors.joining(";"));
            String table = "it_bounded_eight_partitions";
            FlinkSqlService flink = flinkService();
            String ddl = "CREATE TABLE " + table + " (id STRING, status STRING, "
                + "kafka_partition INT METADATA FROM 'partition' VIRTUAL, "
                + "kafka_offset BIGINT METADATA FROM 'offset' VIRTUAL) WITH ("
                + "'connector' = 'kafka', 'topic' = '" + topic + "', "
                + "'properties.bootstrap.servers' = '" + KAFKA.getBootstrapServers() + "', "
                + "'value.format' = 'json', 'scan.startup.mode' = 'specific-offsets', "
                + "'scan.startup.specific-offsets' = '" + starts + "', "
                + "'scan.bounded.mode' = 'specific-offsets', "
                + "'scan.bounded.specific-offsets' = '" + ends + "')";
            QueryResult created = flink.executeSql(QueryRequest.ddl(ddl, 30_000L));
            assertNull(created.error(), String.valueOf(created.error()));

            QueryResult filtered = flink.executeSql(new QueryRequest(
                "SELECT id, kafka_partition, kafka_offset FROM " + table + " WHERE status = 'KEEP'",
                null, 20, 30_000L, null, null, false, true));
            assertNull(filtered.error(), String.valueOf(filtered.error()));
            assertEquals("FLINK", filtered.engine());
            assertEquals(direct.stream().filter(r -> r.value().contains("\"status\":\"KEEP\""))
                    .map(r -> r.partition() + ":" + r.offset()).collect(java.util.stream.Collectors.toSet()),
                filtered.rows().stream().map(r -> r.get("kafka_partition") + ":" + r.get("kafka_offset"))
                    .collect(java.util.stream.Collectors.toSet()));
            assertEquals(8, filtered.rows().size());
            assertTrue(filtered.rows().stream().noneMatch(r -> String.valueOf(r.get("id")).contains("late")));

            QueryResult count = flink.executeSql(new QueryRequest(
                "SELECT COUNT(*) AS n FROM " + table, null, 40, 30_000L, null, null, false, true));
            assertNull(count.error(), String.valueOf(count.error()));
            assertEquals("FLINK", count.engine());
            assertNotNull(count.changelog());
            assertFalse(count.changelog().capReached());
            assertTrue(count.changelog().sourceCompleted());
            assertEquals(direct.size(), ((Number) count.rows().get(count.rows().size() - 1).get("n")).intValue());
        }
    }

    @Test
    void boundedTumbleAgreesWithDirectOnOutOfOrderEventTimeAndTombstone() throws Exception {
        String topic = "it.bounded.window";
        createProbeTopics(new NewTopic(topic, 1, (short) 1));
        long epoch = 1_704_067_200_000L;
        try (KafkaProducer<String, String> producer = probeProducer()) {
            for (long delta : new long[] {0, 2_000, 1_000, 11_000}) {
                producer.send(new ProducerRecord<>(topic, 0, null,
                    "{\"event_ms\":" + (epoch + delta) + ",\"id\":\"" + delta + "\"}"));
            }
            producer.send(new ProducerRecord<>(topic, 0, "deleted", null));
            producer.flush();
        }
        TopicDescriptor snapshot = adminService.getTopicDescriptor(topic);
        String table = DdlGeneratorService.toTableName(topic);
        FlinkSqlService flink = flinkService();
        String ddl = boundedProbeDdl(table, topic,
            "event_ms BIGINT, id STRING, event_time AS TO_TIMESTAMP_LTZ(event_ms, 3), "
                + "WATERMARK FOR event_time AS event_time - INTERVAL '3' SECOND",
            snapshot);
        assertNull(flink.executeSql(QueryRequest.ddl(ddl, 30_000L)).error());

        String suffix = " INTERVAL '10' SECOND)) GROUP BY window_start, window_end";
        QueryResult direct = flink.executeSql(QueryRequest.directSql(
            "SELECT window_start, window_end, COUNT(*) AS n FROM TABLE(TUMBLE(TABLE " + table
                + ", DESCRIPTOR(event_ms)," + suffix, 10, 30_000L, "earliest-offset"));
        QueryResult bounded = flink.executeSql(new QueryRequest(
            "SELECT window_start, window_end, COUNT(*) AS n FROM TABLE(TUMBLE(TABLE " + table
                + ", DESCRIPTOR(event_time)," + suffix,
            null, 10, 30_000L, null, null, false, true));
        assertNull(direct.error(), String.valueOf(direct.error()));
        assertNull(bounded.error(), String.valueOf(bounded.error()));
        assertEquals("KAFKA_DIRECT", direct.engine());
        assertEquals("FLINK", bounded.engine());
        assertEquals(List.of("1", "3"), values(direct, "n"));
        assertEquals(values(direct, "n"), finalWindowCounts(bounded));
    }

    @Test
    void boundedTumbleClosesWithAnEmptyPartition() throws Exception {
        WindowProbe probe = stagedWindowProbe(true);
        assertEquals(List.of("1", "3"), values(probe.direct(), "n"));
        assertEquals(List.of("1", "3"), finalWindowCounts(probe.bounded()),
            "the bounded source closes its windows despite an empty partition");
    }

    @Test
    void boundedTumbleDropsAnEventAfterTheWatermarkPassedItsWindow() throws Exception {
        WindowProbe probe = stagedWindowProbe(false);
        assertEquals(List.of("1", "3"), values(probe.direct(), "n"));
        assertEquals(List.of("1", "2"), finalWindowCounts(probe.bounded()),
            "the watermark advanced before the final 1-second record arrived");
    }

    private record WindowProbe(QueryResult direct, QueryResult bounded) { }

    private static WindowProbe stagedWindowProbe(boolean idlePartition) throws Exception {
        String topic = "it.bounded.window." + (idlePartition ? "idle" : "late");
        createProbeTopics(new NewTopic(topic, idlePartition ? 2 : 1, (short) 1));
        int activePartition = idlePartition ? 1 : 0;
        long epoch = 1_704_067_200_000L;
        String table = DdlGeneratorService.toTableName(topic);
        FlinkSqlService flink = flinkService();
        String columns = "event_ms BIGINT, event_time AS TO_TIMESTAMP_LTZ(event_ms, 3), "
            + "WATERMARK FOR event_time AS event_time - INTERVAL '3' SECOND";
        // The stopping offset is known in advance. Starting the bounded job before producing
        // lets the single-partition case emit a periodic watermark before its last record.
        // The two-partition case has an empty partition and no late event.
        String starts = idlePartition
            ? "partition:0,offset:0;partition:1,offset:0" : "partition:0,offset:0";
        String ends = idlePartition
            ? "partition:0,offset:0;partition:1,offset:4" : "partition:0,offset:4";
        String ddl = "CREATE TABLE " + table + " (" + columns + ") WITH ("
            + "'connector' = 'kafka', 'topic' = '" + topic + "', "
            + "'properties.bootstrap.servers' = '" + KAFKA.getBootstrapServers() + "', "
            + "'value.format' = 'json', 'scan.startup.mode' = 'specific-offsets', "
            + "'scan.startup.specific-offsets' = '" + starts + "', "
            + "'scan.bounded.mode' = 'specific-offsets', "
            + "'scan.bounded.specific-offsets' = '" + ends + "')";
        assertNull(flink.executeSql(QueryRequest.ddl(ddl, 30_000L)).error());

        String prefix = "SELECT window_start, window_end, COUNT(*) AS n FROM TABLE(TUMBLE(TABLE " + table;
        String suffix = ", INTERVAL '10' SECOND)) GROUP BY window_start, window_end";
        CompletableFuture<QueryResult> query = CompletableFuture.supplyAsync(() -> flink.executeSql(new QueryRequest(
            prefix + ", DESCRIPTOR(event_time)" + suffix,
            null, 10, 45_000L, null, null, false, true)));
        try (KafkaProducer<String, String> producer = probeProducer()) {
            Thread.sleep(5_000L); // allow the Flink Kafka source to subscribe before data arrives
            long[] first = idlePartition ? new long[] {0, 2_000, 1_000}
                : new long[] {0, 2_000, 21_000};
            for (long delta : first) {
                producer.send(new ProducerRecord<>(topic, activePartition, null,
                    "{\"event_ms\":" + (epoch + delta) + "}"));
            }
            producer.flush();
            if (!idlePartition) Thread.sleep(2_000L); // emit the watermark before the late event
            producer.send(new ProducerRecord<>(topic, activePartition, null,
                "{\"event_ms\":" + (epoch + (idlePartition ? 21_000 : 1_000)) + "}")).get();
        }
        QueryResult bounded = query.get(55, TimeUnit.SECONDS);
        QueryResult direct = flink.executeSql(QueryRequest.directSql(
            prefix + ", DESCRIPTOR(event_ms)" + suffix, 10, 30_000L, "earliest-offset"));
        assertNull(direct.error(), String.valueOf(direct.error()));
        assertNull(bounded.error(), String.valueOf(bounded.error()));
        return new WindowProbe(direct, bounded);
    }

    @Test
    void boundedJoinReadsTwoCapturedTopicsWhileDirectRejectsTheShape() throws Exception {
        String left = "it.bounded.join.left";
        String right = "it.bounded.join.right";
        createProbeTopics(new NewTopic(left, 1, (short) 1), new NewTopic(right, 1, (short) 1));
        try (KafkaProducer<String, String> producer = probeProducer()) {
            for (String id : List.of("A", "B"))
                producer.send(new ProducerRecord<>(left, "{\"id\":\"" + id + "\"}"));
            for (String id : List.of("A", "C"))
                producer.send(new ProducerRecord<>(right, "{\"id\":\"" + id + "\"}"));
            producer.flush();
        }
        String leftTable = DdlGeneratorService.toTableName(left);
        String rightTable = DdlGeneratorService.toTableName(right);
        FlinkSqlService flink = flinkService();
        assertNull(flink.executeSql(QueryRequest.ddl(boundedProbeDdl(leftTable, left, "id STRING",
            adminService.getTopicDescriptor(left)), 30_000L)).error());
        assertNull(flink.executeSql(QueryRequest.ddl(boundedProbeDdl(rightTable, right, "id STRING",
            adminService.getTopicDescriptor(right)), 30_000L)).error());
        String sql = "SELECT l.id AS id FROM " + leftTable + " l JOIN " + rightTable + " r ON l.id = r.id";
        QueryResult bounded = flink.executeSql(new QueryRequest(sql, null, 10, 30_000L,
            null, null, false, true));
        QueryResult direct = flink.executeSql(QueryRequest.directSql(sql, 10, 30_000L, "earliest-offset"));
        assertNull(bounded.error(), String.valueOf(bounded.error()));
        assertEquals("FLINK", bounded.engine());
        assertEquals(List.of("A"), values(bounded, "id"));
        assertNotNull(direct.error());
        assertTrue(direct.error().contains("joins"), direct.error());

        QueryResult outer = flink.executeSql(new QueryRequest(
            "SELECT l.id AS id, r.id AS matched FROM " + leftTable + " l LEFT JOIN " + rightTable
                + " r ON l.id = r.id", null, 20, 30_000L, null, null, false, true));
        assertNull(outer.error(), String.valueOf(outer.error()));
        assertTrue(outer.rows().size() < 20, "the bounded outer join must finish before the row cap");
        assertTrue(outer.rows().stream().anyMatch(row -> "B".equals(row.get("id"))
            && row.get("matched") == null));
    }

    @Test
    void hoppingAndSessionWindowsUseBoundedFlinkWhileDirectRefusesThem() throws Exception {
        String topic = "it.bounded.hop";
        createProbeTopics(new NewTopic(topic, 1, (short) 1));
        long epoch = 1_704_067_200_000L;
        try (KafkaProducer<String, String> producer = probeProducer()) {
            for (long delta : new long[] {0, 3_000, 6_000, 9_000, 20_000}) {
                producer.send(new ProducerRecord<>(topic, 0, null,
                    "{\"event_ms\":" + (epoch + delta) + ",\"id\":\"A\"}"));
            }
            producer.flush();
        }
        String table = DdlGeneratorService.toTableName(topic);
        FlinkSqlService flink = flinkService();
        assertNull(flink.executeSql(QueryRequest.ddl(boundedProbeDdl(table, topic,
            "event_ms BIGINT, id STRING, event_time AS TO_TIMESTAMP_LTZ(event_ms, 3), "
                + "WATERMARK FOR event_time AS event_time - INTERVAL '3' SECOND",
            adminService.getTopicDescriptor(topic)), 30_000L)).error());
        String prefix = "SELECT window_start, window_end, COUNT(*) AS n FROM TABLE(HOP(TABLE " + table;
        String suffix = ", INTERVAL '5' SECOND, INTERVAL '10' SECOND)) "
            + "GROUP BY window_start, window_end";
        QueryResult bounded = flink.executeSql(new QueryRequest(prefix + ", DESCRIPTOR(event_time)" + suffix,
            null, 30, 30_000L, null, null, false, true));
        QueryResult direct = flink.executeSql(QueryRequest.directSql(prefix + ", DESCRIPTOR(event_ms)" + suffix,
            30, 30_000L, "earliest-offset"));
        assertNull(bounded.error(), String.valueOf(bounded.error()));
        assertNotNull(direct.error());
        assertTrue(direct.error().contains("unsupported window functions"), direct.error());
        assertTrue(finalWindowCounts(bounded).size() > 2,
            "overlapping Flink windows must produce more than two tumbling buckets");

        String session = "SELECT window_start, window_end, COUNT(*) AS n FROM TABLE(SESSION(TABLE "
            + table + " PARTITION BY id, DESCRIPTOR(%s), INTERVAL '5' SECOND)) "
            + "GROUP BY window_start, window_end";
        QueryResult boundedSession = flink.executeSql(new QueryRequest(
            session.formatted("event_time"), null, 30, 30_000L, null, null, false, true));
        QueryResult directSession = flink.executeSql(QueryRequest.directSql(
            session.formatted("event_ms"), 30, 30_000L, "earliest-offset"));
        assertNull(boundedSession.error(), String.valueOf(boundedSession.error()));
        assertNotNull(directSession.error());
        assertTrue(directSession.error().contains("unsupported window functions"), directSession.error());
        assertEquals(List.of("1", "4"), finalWindowCounts(boundedSession),
            "four events separated by less than five seconds form one session");
    }

    private static void createProbeTopics(NewTopic... topics) throws Exception {
        Properties props = new Properties();
        props.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        try (Admin admin = Admin.create(props)) {
            createTopicsAndAwaitLeaders(admin, topics);
        }
    }

    /**
     * Creates topics and returns once every partition's leader serves requests.
     *
     * <p>{@code createTopics} completes before the broker has taken leadership of each partition.
     * A producer that starts there gets {@code NOT_LEADER_OR_FOLLOWER}, and with several batches in
     * flight it was seen to end in {@code OUT_OF_ORDER_SEQUENCE_NUMBER} until the delivery timeout,
     * losing the batch: 336 records missing out of 39 000, which failed the v2.33.0 release build on
     * a commit CI had just passed. {@code listOffsets} is answered by the leader and retried until
     * there is one, so it is the wait itself rather than a guess at its length.
     *
     * <p>It is <em>not</em> retried while the broker's metadata does not name the topic yet: that is
     * {@code UnknownTopicOrPartitionException}, at once, and only that one is asked again here.
     */
    private static void createTopicsAndAwaitLeaders(Admin admin, NewTopic... topics) throws Exception {
        admin.createTopics(List.of(topics)).all().get();
        Map<TopicPartition, OffsetSpec> latest = new java.util.HashMap<>();
        for (NewTopic topic : topics) {
            for (int partition = 0; partition < topic.numPartitions(); partition++) {
                latest.put(new TopicPartition(topic.name(), partition), OffsetSpec.latest());
            }
        }
        long deadline = System.nanoTime() + java.time.Duration.ofSeconds(30).toNanos();
        while (true) {
            try {
                admin.listOffsets(latest).all().get();
                return;
            } catch (java.util.concurrent.ExecutionException e) {
                if (!(e.getCause() instanceof org.apache.kafka.common.errors.UnknownTopicOrPartitionException)
                    || System.nanoTime() > deadline) {
                    throw e;
                }
                Thread.sleep(100);
            }
        }
    }

    /**
     * A producer whose {@link #flush()} fails when a record was not written.
     *
     * <p>{@link KafkaProducer#flush()} only waits: a send that failed is reported by its future
     * alone, so a fixture that ignores it goes on with fewer records than it wrote and the failure
     * surfaces later, as a wrong count blamed on the code under test.
     */
    private static final class CheckedProducer extends KafkaProducer<String, String> {
        private final List<Future<RecordMetadata>> pending = new java.util.ArrayList<>();

        CheckedProducer(Properties props) {
            super(props);
        }

        @Override
        public Future<RecordMetadata> send(ProducerRecord<String, String> record, Callback callback) {
            Future<RecordMetadata> sent = super.send(record, callback);
            pending.add(sent);
            return sent;
        }

        @Override
        public void flush() {
            super.flush();
            for (Future<RecordMetadata> sent : pending) {
                try {
                    sent.get();
                } catch (java.util.concurrent.ExecutionException e) {
                    throw new AssertionError("a fixture record was not written", e.getCause());
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new AssertionError("interrupted while writing the fixture", e);
                }
            }
            pending.clear();
        }
    }

    private static KafkaProducer<String, String> probeProducer() {
        Properties props = new Properties();
        props.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        props.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        props.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        return new CheckedProducer(props);
    }

    private static String boundedProbeDdl(String table, String topic, String columns,
                                          TopicDescriptor snapshot) {
        String starts = snapshot.minOffsets().entrySet().stream().sorted(Map.Entry.comparingByKey())
            .map(e -> "partition:" + e.getKey() + ",offset:" + e.getValue())
            .collect(java.util.stream.Collectors.joining(";"));
        String ends = snapshot.maxOffsets().entrySet().stream().sorted(Map.Entry.comparingByKey())
            .map(e -> "partition:" + e.getKey() + ",offset:" + e.getValue())
            .collect(java.util.stream.Collectors.joining(";"));
        return "CREATE TABLE " + table + " (" + columns + ") WITH ("
            + "'connector' = 'kafka', 'topic' = '" + topic + "', "
            + "'properties.bootstrap.servers' = '" + KAFKA.getBootstrapServers() + "', "
            + "'value.format' = 'json', 'scan.startup.mode' = 'specific-offsets', "
            + "'scan.startup.specific-offsets' = '" + starts + "', "
            + "'scan.bounded.mode' = 'specific-offsets', "
            + "'scan.bounded.specific-offsets' = '" + ends + "')";
    }

    /**
     * And the same table works as a <em>sink</em>, which is the half no fallback ever covered.
     *
     * <p>This is the case the {@code value.format} prefix defect was caught by, and the reason it
     * survives the removal of Flink Job mode: a generated {@code WITH (…)} is validated only when
     * Flink builds a source or a sink from the table, never at {@code CREATE TABLE}, and
     * {@code createDynamicTableSink} validates the option list exactly as
     * {@code createDynamicTableSource} does. A refused option therefore shows up here and
     * essentially nowhere else in the suite.
     *
     * <p>What changed with that mode's removal is the route, not the question. It went through
     * {@code submitJob} — the service half of {@code POST /api/query/jobs} — which also
     * auto-registered the INSERT's source; both are gone, so the source is registered here by the
     * read that registers it everywhere else, and the statement goes to the engine through
     * {@code executeMutationSql}, which is what {@code submitJob} called anyway.
     */
    @Test
    void theGeneratedTableIsUsableAsAnInsertSink() throws Exception {
        FlinkSqlService flink = flinkService();
        DdlGeneratorService ddlGenerator = new DdlGeneratorService(kafkaConfig, new NamingConventionService());

        Map<String, String> schema = new LinkedHashMap<>();
        schema.put("id", "BIGINT");
        schema.put("status", "STRING");

        String sinkDdl = ddlGenerator.generateDdl(SINK_TOPIC, schema, MessageFormat.JSON);
        QueryResult created = flink.executeSql(QueryRequest.sql(sinkDdl, 10, 30_000L, "earliest-offset"));
        assertNull(created.error(), String.valueOf(created.error()));

        // La source est enregistrée par une lecture — le seul chemin d'auto-enregistrement qui
        // reste. `submitJob` en avait un à lui, retiré avec lui : plus aucun INSERT n'atteint
        // l'auto-enregistrement, donc y garder la branche aurait été garder un cas impossible.
        String source = DdlGeneratorService.toTableName(TOPIC);
        assertFalse(flink.listTables().contains(source),
            "the source must be absent, or the registration below proves nothing");
        QueryResult read = flink.executeSql(QueryRequest.sql(
            "SELECT id FROM " + source + " LIMIT 1", 1, 30_000L, "earliest-offset"));
        assertNull(read.error(), String.valueOf(read.error()));
        assertTrue(flink.listTables().contains(source),
            "the read must have registered the source, which the INSERT below needs");

        String sink = DdlGeneratorService.toTableName(SINK_TOPIC);
        org.apache.flink.table.api.TableResult submitted = flink.executeMutationSql("test-insert-sink",
            "INSERT INTO " + sink + " (id, status) SELECT id, status FROM " + source);

        // Un JobClient signifie que Flink a construit le sink : c'est là que la liste d'options est
        // validée, et un `value.format` mal préfixé échoue exactement ici.
        org.apache.flink.core.execution.JobClient client = submitted.getJobClient()
            .orElseThrow(() -> new AssertionError("Flink returned no JobClient for the INSERT"));
        assertNotNull(client.getJobID(), "a submitted job carries the id Flink gave it");
        client.cancel().get();
    }

    /**
     * Ce connecteur <em>borne</em> une lecture quand on le lui demande — mesuré, après que la
     * mesure précédente se soit révélée confondue.
     *
     * <p>Ce cas s'appelait {@code thisConnectorRefusesToBoundAScanAndSaysSoOnlyToTheLog} et
     * affirmait le contraire, sur la foi d'une {@code ValidationException: Unsupported options}.
     * Deux choses l'invalidaient, et aucune n'était visible depuis le test. Le hint n'atteignait
     * jamais le planner : {@code stripSqlComments} effaçait les blocs {@code /* … *}{@code /}, et
     * un hint Calcite est en forme de commentaire — le journal du moteur rapportait la requête
     * sans son hint. Et la clé réellement refusée dans le même {@code WITH (…)} en était une
     * autre, {@code json.ignore-parse-errors} écrite sans son préfixe {@code value.} : l'exception
     * énumère toutes les options non consommées ensemble, donc le refus avait été attribué à
     * l'option qu'on venait d'ajouter plutôt qu'à celle qui était fautive depuis toujours.
     *
     * <p>Les deux corrigées, le compte passe par le planner et se termine — les tâches source
     * passent en {@code FINISHED}, ce qu'une source non bornée ne fait jamais. L'ancien message
     * d'échec avait prévu ce jour en toutes lettres : « si ceci lit un jour FLINK, le connecteur a
     * gagné scan.bounded.mode ».
     *
     * <p>Ce que ce cas ne fait pas : renvoyer l'option depuis {@code MetricService}. Ce que borne
     * une lecture de métrique change ce que la métrique <em>mesure</em>, et cela se décide
     * ailleurs qu'ici. Ce test dit seulement ce qui est vrai du connecteur.
     */
    @Test
    void thisConnectorBoundsAScanWhenAsked() throws Exception {
        FlinkSqlService flink = flinkService();
        String table = DdlGeneratorService.toTableName(TOPIC);
        String count = "SELECT COUNT(*) AS metric_value FROM " + table;

        QueryResult bounded = flink.executeSql(QueryRequest.sql(
            count + " /*+ OPTIONS('scan.startup.mode'='earliest-offset','scan.bounded.mode'='latest-offset') */",
            10_000, 20_000L, "earliest-offset"));

        assertNull(bounded.error(), String.valueOf(bounded.error()));
        assertEquals("FLINK", bounded.engine(),
            "a bounded scan terminates, so the planner can answer an aggregate — KAFKA_DIRECT here "
                + "means the connector has lost scan.bounded.mode, or the hint stopped reaching it");
        assertEquals(3.0, lastMetricValue(bounded),
            "the last row of a complete changelog, never the first");

        // Et sans l'option, la même requête ne se termine pas : c'est ce qui rend la première
        // assertion concluante plutôt que tautologique. Un budget court, puisqu'on mesure ici une
        // absence de fin — pas une lenteur.
        QueryResult unbounded = flink.executeSql(QueryRequest.sql(count, 10_000, 4_000L, "earliest-offset"));
        assertEquals("KAFKA_DIRECT", unbounded.engine(),
            "an unbounded streaming COUNT(*) spends its whole budget and falls back");
        assertTrue(unbounded.warnings().stream().anyMatch(w -> w.contains("direct Kafka reader")),
            "and the fallback says so, got: " + unbounded.warnings());
    }

    /**
     * Une fenêtre sur la table générée <em>se planifie</em> — ce que seul un vrai moteur peut dire.
     *
     * <p>La table déclare {@code event_time} en colonne METADATA depuis toujours, et rien dessus :
     * une colonne horodatée n'est pas un <em>attribut temporel</em> tant qu'aucun watermark ne le
     * déclare, donc le planner refusait à la planification toute fenêtre posée sur elle — « The
     * window function requires the timecol is a time attribute type, but is TIMESTAMP(3) ». C'est
     * exactement la requête que l'assistant de fenêtrage de l'éditeur écrit par défaut, sur
     * exactement cette colonne : elle n'avait jamais pu s'exécuter sur le moteur, le refus se
     * lisait comme une panne, et trois d'affilée coupaient le planner pour tout le processus.
     *
     * <p>La mesure passe par {@code EXPLAIN}, et c'est le point : une fenêtre <em>exécutée</em> sur
     * une source Kafka non bornée ne se termine pas — sa dernière fenêtre ne se ferme que quand des
     * enregistrements plus récents arrivent — donc elle dépenserait son budget et se replierait,
     * quel que soit l'état du watermark. {@code EXPLAIN} s'arrête au plan : il réussit si et
     * seulement si le planner a su construire la fenêtre, sans job, sans budget et sans repli.
     *
     * <p>La lecture qui précède est ce qui enregistre la table : {@code EXPLAIN} ne passe pas par
     * l'auto-enregistrement.
     */
    @Test
    void aWindowOverTheGeneratedTablePlans() throws Exception {
        FlinkSqlService flink = flinkService();
        String table = DdlGeneratorService.toTableName(TOPIC);

        QueryResult read = flink.executeSql(QueryRequest.sql(
            "SELECT id FROM " + table + " LIMIT 1", 1, 30_000L, "earliest-offset"));
        assertNull(read.error(), String.valueOf(read.error()));

        QueryResult explained = flink.executeSql(QueryRequest.sql(
            "EXPLAIN SELECT window_start, COUNT(*) AS n FROM TABLE("
                + "TUMBLE(TABLE " + table + ", DESCRIPTOR(event_time), INTERVAL '5' MINUTE)) "
                + "GROUP BY window_start", 10, 30_000L, "earliest-offset"));

        assertNull(explained.error(),
            "the generated table must carry a watermark on event_time, or no window can be planned "
                + "over it: " + explained.error());
        assertEquals("FLINK", explained.engine(), "EXPLAIN never leaves the planner");
    }

    /**
     * Les deux moteurs répondent la même chose aux formes dont le lecteur direct se dit capable.
     *
     * <p>C'est le test que ce dépôt n'avait pas, et c'est celui qui attrape la classe entière de
     * défauts qu'il passe son temps à corriger : « le repli a rendu des lignes, et elles étaient
     * fausses ». Chaque moteur était vérifié <em>séparément</em>, l'un contre un planner réel et
     * l'autre contre des mocks, donc rien ne comparait jamais leurs réponses — un lecteur qui
     * ignore un WHERE, qui perd une colonne qualifiée ou qui applique une égalité prise sous un
     * OR passait tous les tests du monde.
     *
     * <p>Le planner lit avec {@code scan.bounded.mode} : sans borne, une source Kafka ne se
     * termine pas et un agrégat dépenserait son budget avant de répondre (voir
     * {@code thisConnectorBoundsAScanWhenAsked}). C'est la même donnée pour les deux côtés, lue
     * depuis le même bout.
     *
     * <p>Les valeurs sont comparées sous forme de chaînes et triées : les deux moteurs ont des
     * types (BIGINT contre Integer JSON) et un ordre de lecture qui n'ont pas à coïncider. Ce qui
     * doit coïncider, c'est <em>ce que la requête dit</em>.
     */
    @Test
    void bothEnginesAgreeOnTheShapesTheDirectReaderClaimsToAnswer() throws Exception {
        FlinkSqlService flink = flinkService();
        String table = DdlGeneratorService.toTableName(TOPIC);
        String bounded = " /*+ OPTIONS('scan.startup.mode'='earliest-offset',"
            + "'scan.bounded.mode'='latest-offset') */ ";

        record Shape(String label, String plannerSql, String directSql, String column) {}
        List<Shape> shapes = List.of(
            new Shape("projection",
                "SELECT id, status FROM " + table + bounded,
                "SELECT id, status FROM " + table, "id"),
            new Shape("equality filter",
                "SELECT id FROM " + table + bounded + " WHERE status = 'NEW'",
                "SELECT id FROM " + table + " WHERE status = 'NEW'", "id"),
            new Shape("filter that matches nothing",
                "SELECT id FROM " + table + bounded + " WHERE status = 'ABSENT'",
                "SELECT id FROM " + table + " WHERE status = 'ABSENT'", "id"),
            new Shape("row cap",
                "SELECT id FROM " + table + bounded + " LIMIT 2",
                "SELECT id FROM " + table + " LIMIT 2", "id"),
            // Qualifiée par le nom de la table plutôt que par un alias : le hint se pose entre le
            // nom et l'alias, et la position exacte n'est pas ce que ce cas cherche à mesurer.
            new Shape("qualified column",
                "SELECT " + table + ".id FROM " + table + bounded + " WHERE " + table + ".status = 'NEW'",
                "SELECT " + table + ".id FROM " + table + " WHERE " + table + ".status = 'NEW'", "id"));

        for (Shape shape : shapes) {
            QueryResult planner = flink.executeSql(QueryRequest.sql(
                shape.plannerSql(), 50, 30_000L, "earliest-offset"));
            QueryResult direct = flink.executeSql(QueryRequest.directSql(
                shape.directSql(), 50, 30_000L, "earliest-offset"));

            assertNull(planner.error(), shape.label() + " (planner): " + planner.error());
            assertNull(direct.error(), shape.label() + " (direct): " + direct.error());
            assertEquals("FLINK", planner.engine(), shape.label() + ": the planner must answer this side");
            assertEquals("KAFKA_DIRECT", direct.engine(), shape.label() + ": directRead must not consult the planner");
            assertEquals(values(planner, shape.column()), values(direct, shape.column()),
                shape.label() + ": the two engines must agree — planner=" + planner.rows()
                    + " direct=" + direct.rows());
        }

        // Et l'agrégat, dont la valeur se lit à la dernière ligne d'un changelog côté planner et à
        // l'unique ligne côté lecteur direct.
        QueryResult plannerCount = flink.executeSql(QueryRequest.sql(
            "SELECT COUNT(*) AS metric_value FROM " + table + bounded, 10_000, 30_000L, "earliest-offset"));
        QueryResult directCount = flink.executeSql(QueryRequest.directSql(
            "SELECT COUNT(*) AS metric_value FROM " + table, 10_000, 30_000L, "earliest-offset"));
        assertEquals(lastMetricValue(plannerCount), lastMetricValue(directCount),
            "COUNT(*) must be the same number whichever engine counted it");
    }

    /** The values of one column, as strings and sorted: neither type nor order has to match. */
    private static List<String> values(QueryResult result, String column) {
        return result.rows().stream()
            .map(row -> String.valueOf(row.get(column)))
            .sorted()
            .toList();
    }

    /** Apply Flink's +I/-U/+U rows before comparing the final value of each window. */
    private static List<String> finalWindowCounts(QueryResult result) {
        // A proper window aggregate emits only final inserts; an ordinary GROUP BY over
        // window_start instead produces updates. Both forms are compared by final state.
        if (result.changelog() == null) return values(result, "n");
        assertTrue(result.changelog().sourceCompleted(), "the bounded source must finish");
        Map<String, String> latest = new LinkedHashMap<>();
        for (Map<String, Object> row : result.rows()) {
            String key = String.valueOf(row.get("window_start"));
            String kind = String.valueOf(row.getOrDefault(ChangelogInfo.ROW_KIND_KEY, "+I"));
            if ("-U".equals(kind) || "-D".equals(kind)) latest.remove(key);
            else latest.put(key, String.valueOf(row.get("n")));
        }
        return latest.values().stream().sorted().toList();
    }

    /**
     * The count a metric actually publishes, through the reader the template now asks for by name.
     *
     * <p>A single-table read goes to the direct reader rather than the planner (D2/D3), so this is
     * the path a {@code TOPIC_COUNT_DELTA} side really takes. Against a mock it proves nothing
     * about the records; here the number has to come out of the broker.
     */
    @Test
    void theDirectReaderCountsTheRecordsThatAreReallyThere() throws Exception {
        FlinkSqlService flink = flinkService();
        String table = DdlGeneratorService.toTableName(TOPIC);

        QueryResult result = flink.executeSql(QueryRequest.directSql(
            "SELECT COUNT(*) AS metric_value FROM " + table, 10_000, 20_000L, "earliest-offset"));

        assertNull(result.error(), String.valueOf(result.error()));
        assertEquals("KAFKA_DIRECT", result.engine(), "directRead must not consult the planner");
        assertEquals(1, result.rows().size(), "an aggregate on this reader is one row, not a changelog");
        assertEquals(3.0, lastMetricValue(result));
    }

    /**
     * METRICS-TWO-QUERY-AUDIT.md D10, measured: what one refresh cycle costs over the templates a
     * cluster really runs, and what the per-cycle budget makes of it.
     *
     * <p>Five metrics over two topics of 20 000 and 19 000 JSON records: three record counts (one
     * whole-topic, two filtered, so no two share a cycle-cache entry), one offsets count and one
     * transit latency. The first cycle registers the tables and is discarded; the second is the
     * steady state, timed with no budget. Then the tick is set to half of that and the same cycle
     * run again. The numbers are printed under {@code D10 measurement} so a CI log carries them;
     * what is asserted is only what the budget promises — the timings belong to the runner.
     */
    @Test
    void aRefreshCycleOverTwoQueryMetricsIsMeasuredAndBounded() throws Exception {
        String orders = "it.d10.orders";
        String shipped = "it.d10.shipped";
        createProbeTopics(new NewTopic(orders, 3, (short) 1), new NewTopic(shipped, 3, (short) 1));
        Properties props = new Properties();
        props.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        props.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        props.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        props.put(ProducerConfig.LINGER_MS_CONFIG, "20");
        // The topics were created an instant ago, so a partition's first batch can be refused with
        // NOT_LEADER_OR_FOLLOWER. With several batches in flight the next one then arrives ahead of
        // it, is refused as OUT_OF_ORDER_SEQUENCE_NUMBER until the delivery timeout, and is dropped.
        props.put(ProducerConfig.MAX_IN_FLIGHT_REQUESTS_PER_CONNECTION, "1");
        List<Future<RecordMetadata>> sends = new ArrayList<>(39_000);
        long base = System.currentTimeMillis() - 3_600_000L;
        try (KafkaProducer<String, String> producer = new CheckedProducer(props)) {
            for (int i = 0; i < 20_000; i++) {
                String status = i % 3 == 0 ? "NEW" : "PAID";
                String at = java.time.Instant.ofEpochMilli(base + i * 100L).toString();
                sends.add(producer.send(new ProducerRecord<>(orders, "o-" + i, "{\"order_id\": \"o-" + i
                    + "\", \"status\": \"" + status + "\", \"event_time\": \"" + at + "\"}")));
                if (i < 19_000) {
                    String later = java.time.Instant.ofEpochMilli(base + i * 100L + 750L).toString();
                    sends.add(producer.send(new ProducerRecord<>(shipped, "o-" + i, "{\"order_id\": \"o-" + i
                        + "\", \"status\": \"" + status + "\", \"event_time\": \"" + later + "\"}")));
                }
            }
            producer.flush();
            // flush() reports nothing: a record that was never delivered would otherwise show up
            // much later, as a count that looks wrong.
            for (Future<RecordMetadata> send : sends) send.get();
        }
        String o = DdlGeneratorService.toTableName(orders);
        String sh = DdlGeneratorService.toTableName(shipped);

        ExplorerConfig explorerConfig = new ExplorerConfig();
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        MetricService service = new MetricService(flinkService(), registry, kafkaConfig, explorerConfig,
            adminService, new MessageFieldExtractorService(), new StartupRestore(explorerConfig));
        try {
            service.save(d10Metric("scan_total", "TOPIC_COUNT_DELTA", Map.of(
                "leftSql", "SELECT COUNT(*) AS metric_value FROM " + o,
                "rightSql", "SELECT COUNT(*) AS metric_value FROM " + sh, "countBy", "RECORDS")));
            service.save(d10Metric("scan_new", "TOPIC_COUNT_DELTA", Map.of(
                "leftSql", "SELECT COUNT(*) AS metric_value FROM " + o + " WHERE status = 'NEW'",
                "rightSql", "SELECT COUNT(*) AS metric_value FROM " + sh + " WHERE status = 'NEW'")));
            service.save(d10Metric("scan_paid", "TOPIC_COUNT_DELTA", Map.of(
                "leftSql", "SELECT COUNT(*) AS metric_value FROM " + o + " WHERE status = 'PAID'",
                "rightSql", "SELECT COUNT(*) AS metric_value FROM " + sh + " WHERE status = 'PAID'")));
            service.save(d10Metric("offsets", "TOPIC_COUNT_DELTA", Map.of(
                "leftTopic", orders, "rightTopic", shipped, "countBy", "OFFSETS")));
            service.save(d10Metric("latency", "TOPIC_TRANSIT_LATENCY", Map.of(
                "sourceSql", "SELECT order_id AS match_key, event_time AS event_time FROM " + o,
                "targetSql", "SELECT order_id AS match_key, event_time AS event_time FROM " + sh)));

            // No budget: the cycle as it was, every due metric whatever it costs.
            ReflectionTestUtils.setField(service, "metricsRefreshRateMs", 0L);
            service.refreshMetrics();                       // registers the tables, discarded
            long t0 = System.currentTimeMillis();
            service.refreshMetrics();
            long unbounded = System.currentTimeMillis() - t0;
            Map<String, Long> costs = new java.util.TreeMap<>();
            service.refreshCosts().metrics().forEach((id, c) -> costs.put(id, c.lastDurationMs()));
            for (MetricConfig m : service.getAllMetrics()) {
                assertNull(m.errorMessage(), m.id() + ": " + m.errorMessage());
                assertNotNull(m.lastValue(), m.id() + " measured nothing");
            }
            assertEquals(1_000.0, service.getById("scan_total").orElseThrow().lastValue(),
                "the counts are what the broker holds, or nothing here is worth timing");

            // The budget: half the steady-state cycle, so it has to bind.
            long tick = Math.max(1L, unbounded / 2);
            ReflectionTestUtils.setField(service, "metricsRefreshRateMs", tick);
            t0 = System.currentTimeMillis();
            service.refreshMetrics();
            long bounded = System.currentTimeMillis() - t0;
            double deferred = registry.find("explorer_metrics_refresh_deferred").gauge().value();
            long dearest = costs.values().stream().mapToLong(Long::longValue).max().orElse(0L);

            System.out.printf("D10 measurement: per-metric steady-state cost %s ms; unbounded cycle %d ms; "
                    + "budget %d ms -> cycle %d ms, %d metric(s) deferred%n",
                costs, unbounded, tick, bounded, (long) deferred);

            assertTrue(deferred >= 1, "a budget of half the cycle must leave something for the next one");
            // The promise: the tick, plus the one metric that crossed it — with the runner's slack.
            assertTrue(bounded <= tick + dearest + 2_000L,
                "cycle " + bounded + " ms over a " + tick + " ms budget, dearest metric " + dearest + " ms");
        } finally {
            service.shutdown();
        }
    }

    private static MetricConfig d10Metric(String id, String template, Map<String, Object> params) {
        return new MetricConfig(id, id, "GAUGE", null, null, null, null, null, null, null, List.of(), Map.of(),
            null, template, params, "TEMPLATE_BOUNDED_SCAN", null, List.of());
    }
}
