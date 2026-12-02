// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import org.junit.jupiter.api.Test;
import org.springframework.ai.mcp.annotation.McpTool;

import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Every read-only tool must say so in its MCP annotations.
 *
 * <p>The hints are not decoration: a client uses them to decide whether a call needs a human in
 * the loop. And the defaults are the wrong way round for us — {@code readOnlyHint} defaults to
 * <b>false</b> and {@code destructiveHint} to <b>true</b>, so a tool that omits them advertises
 * itself as potentially destructive. Six tools that only read were making that claim, which is not
 * a missing hint but a false one: it costs an approval prompt per call on the tools an agent uses
 * to explore, which is where the friction is least deserved.
 */
class ToolAnnotationsTest {

    /**
     * Every {@link ReadOnlyMcpTools} on the classpath, found rather than listed. The hand-written list
     * this replaces held eight toolsets and missed the five added after it (dead letters, operational,
     * operational review, forecast, shadow forecast): they happened to be annotated correctly, and
     * nothing would have said so the day one was not. Spring AI always emits the annotation block,
     * so an omitted one is the destructive default, not an absent claim.
     */
    private static final List<Class<?>> READ_ONLY_TOOLSETS = readOnlyToolsets();

    private static List<Class<?>> readOnlyToolsets() {
        var scanner = new org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider(false) {
            @Override
            protected boolean isCandidateComponent(
                    org.springframework.beans.factory.annotation.AnnotatedBeanDefinition definition) {
                return definition.getMetadata().isConcrete();
            }
        };
        scanner.addIncludeFilter(new org.springframework.core.type.filter.AssignableTypeFilter(ReadOnlyMcpTools.class));
        return scanner.findCandidateComponents(ReadOnlyMcpTools.class.getPackageName()).stream()
                .map(definition -> {
                    try {
                        return (Class<?>) Class.forName(definition.getBeanClassName());
                    } catch (ClassNotFoundException e) {
                        throw new IllegalStateException(e);
                    }
                })
                .sorted(java.util.Comparator.comparing(Class::getName))
                .<Class<?>>map(type -> type)
                .toList();
    }

    @Test
    void the_scan_finds_every_read_only_toolset_including_the_conditional_ones() {
        // The forecast toolsets are beans only once a series is approved, so the boot test never sees
        // them: this scan is the one place they are held to the rule.
        assertThat(READ_ONLY_TOOLSETS).contains(ForecastMcpTools.class, ShadowForecastMcpTools.class,
                TopicMcpTools.class, OperationalReviewMcpTools.class);
    }

    @Test
    void every_read_only_tool_declares_itself_read_only_and_non_destructive() {
        List<Method> tools = READ_ONLY_TOOLSETS.stream()
                .flatMap(type -> Arrays.stream(type.getMethods()))
                .filter(method -> method.isAnnotationPresent(McpTool.class))
                .toList();

        assertThat(tools).hasSizeGreaterThanOrEqualTo(31);
        assertThat(tools).allSatisfy(method -> {
            McpTool tool = method.getAnnotation(McpTool.class);
            assertThat(tool.annotations().readOnlyHint())
                    .describedAs("%s must declare readOnlyHint", tool.name()).isTrue();
            assertThat(tool.annotations().destructiveHint())
                    .describedAs("%s must not inherit the destructive default", tool.name()).isFalse();
        });
    }

    @Test
    void a_tool_that_reads_the_cluster_declares_an_open_world() {
        // The cluster is somebody else's and changes underneath us, so the world is open. The forecast
        // toolsets read this application's own durable store and say closed, which is also true.
        Set<Class<?>> ownStore = Set.of(ForecastMcpTools.class, ShadowForecastMcpTools.class);
        READ_ONLY_TOOLSETS.stream().filter(type -> !ownStore.contains(type))
                .flatMap(type -> Arrays.stream(type.getMethods()))
                .filter(method -> method.isAnnotationPresent(McpTool.class))
                .map(method -> method.getAnnotation(McpTool.class))
                .forEach(tool -> assertThat(tool.annotations().openWorldHint())
                        .describedAs("%s reads the cluster", tool.name()).isTrue());
        ownStore.stream().flatMap(type -> Arrays.stream(type.getMethods()))
                .filter(method -> method.isAnnotationPresent(McpTool.class))
                .forEach(method -> assertThat(method.getAnnotation(McpTool.class).annotations().openWorldHint())
                        .isFalse());
    }

    @Test
    void every_tool_is_named_and_described() {
        READ_ONLY_TOOLSETS.stream()
                .flatMap(type -> Arrays.stream(type.getMethods()))
                .filter(method -> method.isAnnotationPresent(McpTool.class))
                .map(method -> method.getAnnotation(McpTool.class))
                .forEach(tool -> {
                    assertThat(tool.name()).startsWith("kex_");
                    // The description is what an agent reads before the payload; a tool without one
                    // is a tool the model guesses at.
                    assertThat(tool.description()).isNotBlank();
                });
    }
}
