// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.compagnonsdudev.kafkasqlexplorer.config.ExplorerConfig;
import com.compagnonsdudev.kafkasqlexplorer.config.KafkaConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.MetricConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.MetricManagement;
import com.compagnonsdudev.kafkasqlexplorer.domain.MetricState;
import com.compagnonsdudev.kafkasqlexplorer.domain.PartitionTimeLag;
import com.compagnonsdudev.kafkasqlexplorer.domain.TopicTimeLag;
import com.compagnonsdudev.kafkasqlexplorer.forecast.ForecastEligibility;
import com.compagnonsdudev.kafkasqlexplorer.service.MetricService.ReconcileCommand;
import com.compagnonsdudev.kafkasqlexplorer.service.MetricService.ReconcileOutcome;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.clients.consumer.MockConsumer;
import org.apache.kafka.clients.producer.MockProducer;
import org.apache.kafka.clients.producer.Producer;
import org.apache.kafka.common.serialization.StringSerializer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Metrics created, updated and retired from a design contract (SUPERVISION-METRICS-SCOPE.md). */
class MetricServiceReconcileTest {

    private static final String KEX = "kex-sentinel";
    private static final String KEY = "order-service/NFR-LAG-01/prod";
    private static final long DAY = 86_400_000L;

    private MetricService service;
    private KafkaAdminService kafkaAdminService;
    private ExplorerConfig explorerConfig;
    private MockProducer<String, String> producer;

    @BeforeEach
    void setUp() {
        FlinkSqlService flink = Mockito.mock(FlinkSqlService.class);
        KafkaConfig kafkaConfig = Mockito.mock(KafkaConfig.class);
        explorerConfig = Mockito.mock(ExplorerConfig.class);
        kafkaAdminService = Mockito.mock(KafkaAdminService.class);
        producer = new MockProducer<>(true, null, new StringSerializer(), new StringSerializer());
        Mockito.when(explorerConfig.getMetricsConfigTopic()).thenReturn("internal.metrics.config");
        Mockito.when(explorerConfig.getManagedMetricRetentionMs()).thenReturn(30 * DAY);
        Mockito.when(kafkaConfig.getKafkaProperties()).thenReturn(Map.of());
        Mockito.when(kafkaAdminService.getConsumerTimeLag("demo.orders", "orders-api")).thenReturn(
            new TopicTimeLag("demo.orders", "orders-api",
                List.of(new PartitionTimeLag(0, 100L, 150L, 50L, 4_000L, 1L, null)),
                4_000L, 4_000L, 1, 0, 0, 0, true, null, List.of()));
        service = new MetricService(flink, new SimpleMeterRegistry(), kafkaConfig, explorerConfig,
            kafkaAdminService, new MessageFieldExtractorService(), new StartupRestore(new ExplorerConfig())) {
            @Override
            Consumer<String, String> createConsumer() {
                return new MockConsumer<>("earliest");
            }

            @Override
            protected Producer<String, String> createProducer() {
                return producer;
            }
        };
    }

    private static MetricConfig lagMetric(String name) {
        return new MetricConfig(null, name, "GAUGE", null, null, null, 60_000.0, null, null, null,
            List.of(), Map.of(), null, "CONSUMER_TIME_LAG", Map.of("topic", "demo.orders", "group", "orders-api"),
            null, null, List.of());
    }

    private ReconcileOutcome apply(String commandId, ReconcileCommand command) {
        return service.reconcile(KEX, commandId, List.of(command)).getFirst();
    }

    private MetricConfig stored(String id) {
        return service.getAllMetrics().stream().filter(m -> id.equals(m.id())).findFirst().orElseThrow();
    }

    @Test
    void aCommandCreatesAManagedMetricUnderAnIdDerivedFromItsKey() {
        var outcome = apply("cmd-1", new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag")));

        assertThat(outcome.result()).isEqualTo("CREATED");
        assertThat(outcome.metricId()).isEqualTo(MetricService.managedMetricId(KEX, KEY));
        MetricManagement management = stored(outcome.metricId()).management();
        assertThat(management.managedBy()).isEqualTo(KEX);
        assertThat(management.externalKey()).isEqualTo(KEY);
        assertThat(management.state()).isEqualTo(MetricState.ACTIVE);
        assertThat(management.lastCommandId()).isEqualTo("cmd-1");
        // Persisted with its marker: a restart must not bring it back unmanaged.
        assertThat(producer.history()).anyMatch(r -> r.value() != null && r.value().contains("\"managedBy\":\"kex-sentinel\""));
    }

    @Test
    void replayingACommandChangesNothingAndWritesNothing() {
        apply("cmd-1", new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag")));
        int written = producer.history().size();

        var replay = apply("cmd-1", new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag")));

        assertThat(replay.result()).isEqualTo("UNCHANGED");
        assertThat(producer.history()).hasSize(written);
        assertThat(service.getAllMetrics()).hasSize(1);
    }

    @Test
    void aNewCommandOnTheSameKeyUpdatesTheSameMetric() {
        var created = apply("cmd-1", new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag")));
        var updated = apply("cmd-2", new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag_v2")));

        assertThat(updated.result()).isEqualTo("UPDATED");
        assertThat(updated.metricId()).isEqualTo(created.metricId());
        assertThat(stored(created.metricId()).name()).isEqualTo("orders_lag_v2");
        assertThat(stored(created.metricId()).management().lastCommandId()).isEqualTo("cmd-2");
    }

    @Test
    void anEditorSaveKeepsTheMarkerWhateverItPosts() {
        String id = apply("cmd-1", new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag"))).metricId();
        MetricConfig fromThePage = stored(id).withManagement(null);

        MetricConfig saved = service.save(fromThePage);

        assertThat(saved.management()).isNotNull();
        assertThat(saved.management().externalKey()).isEqualTo(KEY);
        assertThat(service.save(lagMetric("by_hand")).management()).isNull();
    }

    @Test
    void onlyTemplatesAndDeclaredStatesAreAccepted() {
        MetricConfig rawSql = new MetricConfig(null, "raw", "GAUGE", "SELECT 1 AS metric_value", null, null,
            null, null, null, null);
        assertThat(apply("c", new ReconcileCommand(KEY, MetricState.ACTIVE, rawSql)).error()).contains("template");

        MetricConfig withDdl = new MetricConfig(null, "ddl", "GAUGE", null, null, null, null, null, null, null,
            List.of(), Map.of(), "CREATE TABLE t (x INT) WITH ('connector'='kafka')", "CONSUMER_TIME_LAG",
            Map.of("topic", "demo.orders", "group", "orders-api"), null, null, List.of());
        assertThat(apply("c", new ReconcileCommand(KEY, MetricState.ACTIVE, withDdl)).error()).contains("CREATE TABLE");

        var observed = apply("c", new ReconcileCommand(KEY, MetricState.SOURCE_LOST, lagMetric("x")));
        assertThat(observed.result()).isEqualTo("REJECTED");
        assertThat(observed.error()).contains("observed");

        var nothingToRetire = apply("c", new ReconcileCommand("unknown/NFR/prod", MetricState.DEPRECATED, null));
        assertThat(nothingToRetire.result()).isEqualTo("REJECTED");
        assertThat(service.getAllMetrics()).isEmpty();
    }

    @Test
    void aBatchReportsEachCommandOnItsOwn() {
        var outcomes = service.reconcile(KEX, "cmd-1", List.of(
            new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag")),
            new ReconcileCommand("", MetricState.ACTIVE, lagMetric("no_key"))));

        assertThat(outcomes).extracting(ReconcileOutcome::result).containsExactly("CREATED", "REJECTED");
    }

    @Test
    void aRetiredMetricIsNoLongerComputedButKeepsItsHistory() {
        String id = apply("cmd-1", new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag"))).metricId();
        service.refreshMetric(id);
        List<Double> history = stored(id).history();
        assertThat(history).isNotEmpty();

        var retired = apply("cmd-2", new ReconcileCommand(KEY, MetricState.DEPRECATED, null));
        assertThat(retired.result()).isEqualTo("STATE_CHANGED");
        Mockito.clearInvocations(kafkaAdminService);

        service.refreshMetric(id);
        service.refreshMetrics();

        Mockito.verify(kafkaAdminService, Mockito.never()).getConsumerTimeLag(Mockito.any(), Mockito.any());
        assertThat(stored(id).history()).isEqualTo(history);
        assertThat(stored(id).effectiveState()).isEqualTo(MetricState.DEPRECATED);
        assertThat(ForecastEligibility.blockers(stored(id))).anyMatch(b -> b.contains("DEPRECATED"));
    }

    @Test
    void aManagedMetricIsDeletedOnlyOnceRetiredAndPastItsRetention() {
        String id = apply("cmd-1", new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag"))).metricId();
        assertThatThrownBy(() -> service.delete(id))
            .isInstanceOf(MetricService.ManagedMetricException.class)
            .hasMessageContaining("only a DEPRECATED metric");

        apply("cmd-2", new ReconcileCommand(KEY, MetricState.DEPRECATED, null));
        assertThatThrownBy(() -> service.delete(id))
            .isInstanceOf(MetricService.ManagedMetricException.class)
            .hasMessageContaining("kept until");

        long changedAt = stored(id).management().stateChangedAt();
        service.refuseDeletionOfManaged(stored(id), changedAt + 31 * DAY);
        Mockito.when(explorerConfig.getManagedMetricRetentionMs()).thenReturn(0L);
        service.delete(id);
        assertThat(service.getAllMetrics()).isEmpty();
    }

    @Test
    void aRetentionOfMinusOneKeepsARetiredMetricForEver() {
        String id = apply("cmd-1", new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag"))).metricId();
        apply("cmd-2", new ReconcileCommand(KEY, MetricState.DEPRECATED, null));
        Mockito.when(explorerConfig.getManagedMetricRetentionMs()).thenReturn(-1L);

        assertThatThrownBy(() -> service.refuseDeletionOfManaged(stored(id), Long.MAX_VALUE))
            .hasMessageContaining("for ever");
    }

    @Test
    void aHandMadeMetricIsDeletedAsBefore() {
        MetricConfig saved = service.save(lagMetric("by_hand"));
        service.delete(saved.id());
        assertThat(service.getAllMetrics()).isEmpty();
    }

    @Test
    void aBatchWithoutAnOwnerOrACommandIdIsRefusedWhole() {
        var command = List.of(new ReconcileCommand(KEY, MetricState.ACTIVE, lagMetric("orders_lag")));
        assertThatThrownBy(() -> service.reconcile(" ", "cmd", command)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.reconcile(KEX, null, command)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.reconcile(KEX, "cmd", List.of())).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void twoReconcilersUsingOneKeyDoNotShareAMetric() {
        assertThat(MetricService.managedMetricId("a", KEY)).isNotEqualTo(MetricService.managedMetricId("b", KEY));
        assertThat(MetricService.managedMetricId("a", KEY)).isEqualTo(MetricService.managedMetricId("a", KEY));
    }
}
