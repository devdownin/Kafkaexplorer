// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp;

import org.springframework.beans.factory.ObjectProvider;

import java.util.List;

/**
 * Every specification list Spring AI declared, merged.
 *
 * <p>Spring AI declares more than one bean of the same list type — {@code toolSpecs} from the
 * {@code @McpTool} scan and {@code syncTools} from {@code ToolCallback} beans — and its server
 * registers them all. {@code ObjectProvider.getIfAvailable()} on that type answers {@code null}
 * as soon as there are two, so a reader that asked for "the" list got none: the 2026-07-28 server
 * listed no tools at all until this was found, and the console's try-it and surfaces pages read
 * the same way.
 */
public final class McpSpecifications {

    private McpSpecifications() {
    }

    public static <T> List<T> all(ObjectProvider<List<T>> lists) {
        return lists.orderedStream().flatMap(List::stream).toList();
    }
}
