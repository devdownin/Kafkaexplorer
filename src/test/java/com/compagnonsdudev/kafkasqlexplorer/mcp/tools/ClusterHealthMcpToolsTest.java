// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.mcp.McpProperties;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Measured;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.DlpScrubber;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService.PartitionHealth;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeoutException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.BDDMockito.given;

@ExtendWith(MockitoExtension.class)
class ClusterHealthMcpToolsTest {

    @Mock KafkaAdminService kafka;

    private ClusterHealthMcpTools tools(Integer brokersExpected, int maxTopics) {
        McpProperties properties = new McpProperties();
        properties.setAllowedTopicPrefixes(List.of("demo."));
        properties.setBrokersExpected(brokersExpected);
        properties.setHardMaxTopics(maxTopics);
        return new ClusterHealthMcpTools(kafka, new ToolGuard(properties, new DlpScrubber(properties)));
    }

    private void cluster(List<Integer> brokers, Integer controller) throws Exception {
        given(kafka.describeClusterNodes()).willReturn(new KafkaAdminService.ClusterNodes(brokers, controller));
    }

    @Test
    void a_cluster_with_nothing_wrong_and_every_topic_examined_is_healthy() throws Exception {
        cluster(List.of(1, 2, 3), 1);
        given(kafka.listTopics()).willReturn(List.of("demo.orders", "secret.payroll"));
        given(kafka.describePartitionHealth(List.of("demo.orders")))
                .willReturn(Map.of("demo.orders", List.of(new PartitionHealth(0, true, 3, 3))));
        given(kafka.getMinInSyncReplicas(List.of("demo.orders"))).willReturn(Map.of("demo.orders", 2));
        var result = tools(3, 200).clusterHealth(null);
        assertThat(result.data().verdict()).isEqualTo("HEALTHY");
        assertThat(result.data().brokersOnline()).isEqualTo(Measured.of(3));
        assertThat(result.data().topicsExamined()).isEqualTo(1);
        assertThat(result.coverage().stopReason()).isEqualTo(StopReason.EXHAUSTED);
    }

    @Test
    void an_offline_partition_makes_the_cluster_unavailable_and_names_the_topic() throws Exception {
        cluster(List.of(1, 2, 3), 1);
        given(kafka.listTopics()).willReturn(List.of("demo.orders", "demo.payments"));
        given(kafka.describePartitionHealth(anyList())).willReturn(Map.of(
                "demo.orders", List.of(new PartitionHealth(0, false, 3, 0)),
                "demo.payments", List.of(new PartitionHealth(0, true, 3, 1))));
        given(kafka.getMinInSyncReplicas(anyList())).willReturn(Map.of("demo.orders", 2, "demo.payments", 2));
        var data = tools(3, 200).clusterHealth(null).data();
        assertThat(data.verdict()).isEqualTo("UNAVAILABLE");
        assertThat(data.offlinePartitions().topics()).containsExactly("demo.orders");
        assertThat(data.underReplicatedPartitions().partitions()).isEqualTo(Measured.of(2));
        assertThat(data.partitionsBelowMinIsr().partitions()).isEqualTo(Measured.of(2));
    }

    @Test
    void a_missing_broker_is_degraded_only_when_the_operator_declared_how_many() throws Exception {
        cluster(List.of(1, 2), 1);
        given(kafka.listTopics()).willReturn(List.of());
        var declared = tools(3, 200).clusterHealth(null).data();
        assertThat(declared.verdict()).isEqualTo("DEGRADED");

        var undeclared = tools(null, 200).clusterHealth(null).data();
        assertThat(undeclared.brokersExpected().measured()).isFalse();
        assertThat(undeclared.verdict()).isEqualTo("HEALTHY");
        assertThat(undeclared.explanation()).contains("none expected was declared");
    }

    @Test
    void unreadable_metadata_is_unknown_never_healthy() throws Exception {
        given(kafka.describeClusterNodes()).willThrow(new TimeoutException("broker down"));
        given(kafka.listTopics()).willThrow(new TimeoutException("broker down"));
        var result = tools(3, 200).clusterHealth(null);
        assertThat(result.data().verdict()).isEqualTo("UNKNOWN");
        assertThat(result.data().brokersOnline().measured()).isFalse();
        assertThat(result.data().offlinePartitions().partitions().measured()).isFalse();
        assertThat(result.coverage().stopReason()).isEqualTo(StopReason.PARTIAL_FAILURE);
    }

    @Test
    void nothing_found_in_a_scan_that_did_not_reach_every_topic_proves_nothing() throws Exception {
        cluster(List.of(1), 1);
        given(kafka.listTopics()).willReturn(List.of("demo.a", "demo.b"));
        given(kafka.describePartitionHealth(List.of("demo.a")))
                .willReturn(Map.of("demo.a", List.of(new PartitionHealth(0, true, 1, 1))));
        given(kafka.getMinInSyncReplicas(List.of("demo.a"))).willReturn(Map.of("demo.a", 1));
        var result = tools(null, 1).clusterHealth(null);
        assertThat(result.data().verdict()).isEqualTo("UNKNOWN");
        assertThat(result.coverage().topicsNotReached()).containsExactly("demo.b");
        assertThat(result.coverage().stopReason()).isEqualTo(StopReason.TOPIC_LIMIT);
    }

    @Test
    void an_unread_min_isr_leaves_that_count_unmeasured() throws Exception {
        cluster(List.of(1), 1);
        given(kafka.listTopics()).willReturn(List.of("demo.a"));
        given(kafka.describePartitionHealth(anyList()))
                .willReturn(Map.of("demo.a", List.of(new PartitionHealth(0, true, 1, 1))));
        given(kafka.getMinInSyncReplicas(anyList())).willReturn(Map.of());
        var data = tools(null, 200).clusterHealth(null).data();
        assertThat(data.partitionsBelowMinIsr().partitions().measured()).isFalse();
        assertThat(data.verdict()).isEqualTo("UNKNOWN");
    }
}
