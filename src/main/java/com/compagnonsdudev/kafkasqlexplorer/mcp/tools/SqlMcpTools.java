// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp.tools;

import com.compagnonsdudev.kafkasqlexplorer.domain.QueryRequest;
import com.compagnonsdudev.kafkasqlexplorer.domain.QueryResult;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Coverage;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.StopReason;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.ToolResult;
import com.compagnonsdudev.kafkasqlexplorer.mcp.contract.Warning;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpErrorCode;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.McpToolException;
import com.compagnonsdudev.kafkasqlexplorer.mcp.guard.ToolGuard;
import com.compagnonsdudev.kafkasqlexplorer.mcp.observability.ToolCategory;
import com.compagnonsdudev.kafkasqlexplorer.service.FlinkSqlService;
import com.compagnonsdudev.kafkasqlexplorer.service.FlinkTableStore;
import com.compagnonsdudev.kafkasqlexplorer.service.KafkaAdminService;
import com.compagnonsdudev.kafkasqlexplorer.service.SqlStatements;
import org.springframework.ai.mcp.annotation.McpTool;
import org.springframework.ai.mcp.annotation.McpToolParam;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * SQL over Kafka topics, and the catalogue of tables it can be written against.
 *
 * <p>The differentiating tool of the whole server: a {@code SELECT} with a {@code WHERE} and a
 * {@code JOIN} over vanilla Kafka, no Confluent Cloud, no DDL for the caller to write — auto
 * registration infers the table from the topic. It is also the tool most able to hurt the cluster,
 * which is why every ceiling here is hard.
 *
 * <p><b>A user error is returned as a user error.</b> {@code FlinkSqlService} already separates the
 * planner's own complaints (a parse error, an unknown column) from an engine failure, and the
 * distinction has to survive the trip to the agent: a model told "engine unavailable" for a
 * misspelled column retries the same query, while the planner's message names the column and the
 * position and gets it right on the second attempt. Anything the service reports as an error comes
 * back as {@code -32046} with that message intact, rather than an empty result set — which is the
 * one shape a model reads as "no matching rows".
 *
 * <p>The write surface stays closed here whatever the readonly flag says: {@code FlinkSqlService}
 * whitelists {@code SELECT}, {@code EXPLAIN}, {@code SHOW}, {@code DESCRIBE} and
 * {@code CREATE TABLE}, so this read-only tool must refuse that mutating exception before it
 * reaches the engine. The engine remains the authority for the other unsupported statements.
 */
public class SqlMcpTools implements ReadOnlyMcpTools {

    private final FlinkSqlService flink;
    private final FlinkTableStore tableStore;
    private final ToolGuard guard;

    /**
     * The scope guard for a statement, as opposed to for a topic name.
     *
     * <p>This tool takes SQL, so {@code checkTopicScope} has nothing to be handed until the
     * statement's sources have been read out of it and matched back to topics. That is the whole of
     * {@link SqlSourceScope}, and its absence was how {@code explorer.mcp.allowed-topic-prefixes}
     * came to be enforced by every tool except the one that can read a whole topic.
     */
    private final SqlSourceScope scope;

    public SqlMcpTools(FlinkSqlService flink, FlinkTableStore tableStore, KafkaAdminService kafka,
                       ToolGuard guard) {
        this.flink = flink;
        this.tableStore = tableStore;
        this.guard = guard;
        this.scope = new SqlSourceScope(kafka, guard);
    }

    @Override
    public ToolCategory category() {
        return ToolCategory.EXPLORATION;
    }

    @McpTool(name = "kex_sql_query", annotations = @McpTool.McpAnnotations(
            readOnlyHint = true, destructiveHint = false, idempotentHint = true, openWorldHint = true),
            description = """
            Run a read-only SQL statement against the Kafka topics of this cluster and return the
            rows. A topic can be queried by name with no DDL: the table is inferred from a sample of
            its records on first use. Call kex_infer_schema first if you need the column names.

            Only read-only statements are accepted here: SELECT, EXPLAIN, SHOW and DESCRIBE.
            CREATE TABLE changes the Flink catalogue and is not available through this tool.

            Read `engine` in the answer. FLINK means the planner ran the statement, with JOIN and
            subquery support. KAFKA_DIRECT means a bounded direct reader answered instead: it reads
            a single table and applies only the predicates it can evaluate, and any it dropped are
            listed in `warnings`. A result whose warnings mention a dropped predicate is NOT a
            filtered result.

            `coverage.stopReason` RECORD_LIMIT means the row cap cut the answer: there are more
            matching rows than were returned.""")
    public ToolResult<SqlView.SqlAnswer> sqlQuery(
            @McpToolParam(description = "The SQL statement") String sql,
            @McpToolParam(required = false, description = "earliest (default for scans) or latest; honoured for single-table reads")
            String readMode,
            @McpToolParam(required = false, description = "Maximum rows; clamped by the server ceiling")
            Integer maxRows,
            @McpToolParam(required = false, description = "Time budget in ms; clamped by the server ceiling")
            Integer timeoutMs) {

        long startedAt = System.currentTimeMillis();
        if (sql == null || sql.isBlank()) {
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION,
                    "sql is required");
        }

        // The engine's whitelist includes CREATE TABLE for the interactive editor. This MCP
        // tool is always registered as read-only, even when explorer.mcp.readonly=true, so it
        // cannot delegate that statement to the engine. Prepare it just as the engine does to
        // prevent a leading comment or quoted identifier from changing the classification.
        if (SqlStatements.classifiableBody(FlinkSqlService.prepareSql(sql)).startsWith("CREATE TABLE")) {
            throw new McpToolException(McpErrorCode.POLICY_DENIED, McpGuard.READONLY,
                    "CREATE TABLE changes the Flink catalogue and is not available from kex_sql_query");
        }

        // Before the read, not after it: the whole point of a scope check is that what it refuses
        // was never fetched. -32041 here, with the offending name, exactly as every other tool.
        scope.check(sql);

        int rowCap = guard.clampRows(maxRows);
        long budget = guard.clampBudget(timeoutMs);
        List<Warning> warnings = new ArrayList<>(guard.clampWarnings("maxRows", maxRows, rowCap));
        warnings.addAll(guard.clampWarnings("timeoutMs", timeoutMs, budget));

        QueryResult result = flink.executeSync(new QueryRequest(sql, null, rowCap, budget, readMode));

        if (result.error() != null) {
            // The planner's own sentence, carried through. Substituting a generic failure here
            // would cost the model the line and column it needs to fix the statement, and an empty
            // result set would be worse still: it reads as "nothing matched".
            throw new McpToolException(McpErrorCode.VALIDATION_FAILED, McpGuard.VALIDATION, result.error());
        }

        result.warnings().forEach(w -> warnings.add(Warning.warn("ENGINE", guard.dlp().scrub(w))));

        // The rows are the payload, and until now they were the one payload in this module that
        // left unredacted: `dlp.mode` reached this tool's warnings and not its result set, so the
        // setting held on kex_preview_messages and lapsed on the tool that can read a whole topic.
        List<Map<String, Object>> rows = scrub(result.rows());
        boolean atCap = rows.size() >= rowCap;
        long elapsed = System.currentTimeMillis() - startedAt;

        SqlView.SqlAnswer answer = new SqlView.SqlAnswer(
                result.columns() == null ? List.of() : result.columns(),
                rows,
                result.engine(),
                result.changelog() == null ? null : result.changelog().toString());

        Coverage coverage = atCap
                ? Coverage.partial(1, 1, List.of(), rows.size(), elapsed, StopReason.RECORD_LIMIT, null)
                : Coverage.exhausted(1, rows.size(), elapsed);

        return new ToolResult<>(answer, coverage, warnings, atCap);
    }

    @McpTool(name = "kex_list_tables", annotations = @McpTool.McpAnnotations(
            readOnlyHint = true, destructiveHint = false, idempotentHint = true, openWorldHint = true),
            description = """
            List the Flink tables this application currently has registered, with their columns and
            the CREATE TABLE that defines them.

            The list is the state of this process: a table auto-registered by an earlier
            kex_sql_query appears here, and a topic that has never been queried does not — its
            absence says nothing about whether the topic exists. Use kex_list_topics for that.

            Credentials in the DDL are redacted.""")
    public ToolResult<List<SqlView.RegisteredTable>> listTables() {
        long startedAt = System.currentTimeMillis();

        List<String> names;
        try {
            names = flink.listTables();
        } catch (RuntimeException e) {
            throw new McpToolException(McpErrorCode.DEPENDENCY_UNAVAILABLE,
                    "the Flink runtime could not be read: " + e.getMessage());
        }

        Map<String, String> storedDdl = new java.util.HashMap<>();
        if (tableStore.isEnabled()) {
            tableStore.all().forEach(stored -> storedDdl.put(stored.name(), stored.sql()));
        }

        List<Warning> warnings = new ArrayList<>();
        List<SqlView.RegisteredTable> tables = new ArrayList<>();
        // The registry is process-wide and shared with the UI, so it can hold a table an operator
        // registered for a topic this deployment does not expose. Listing it with its columns and
        // its DDL would describe, to the row, what the prefixes withhold.
        List<String> topics = scope.topicsForFiltering();
        int withheld = 0;
        for (String name : names) {
            if (!scope.tableIsInScope(name, topics)) {
                withheld++;
                continue;
            }
            Map<String, String> columns;
            try {
                columns = flink.getTableSchema(name);
            } catch (RuntimeException e) {
                columns = Map.of();
                warnings.add(Warning.warn("SCHEMA_UNREAD",
                        "columns unavailable for table " + name + ": " + e.getMessage()));
            }
            tables.add(new SqlView.RegisteredTable(name, columns, guard.dlp().scrubDdl(storedDdl.get(name))));
        }
        if (withheld > 0) {
            // Counted, never named: the count says the list is a slice — which an empty answer would
            // otherwise deny — while the names are the very thing the scope withholds.
            warnings.add(Warning.warn("SCOPE",
                    ("%d registered table(s) are outside explorer.mcp.allowed-topic-prefixes (%s) "
                            + "and are not listed. They are not absent from this server, they are "
                            + "out of your scope.")
                            .formatted(withheld,
                                    String.join(", ", guard.properties().getAllowedTopicPrefixes()))));
        }

        return ToolResult.of(tables,
                Coverage.exhausted(tables.size(), 0L, System.currentTimeMillis() - startedAt), warnings);
    }

    /**
     * Every string cell through the redactor, the rest untouched.
     *
     * <p>Strings only, as {@code DlpScrubber.scrubParams} already does for arguments: a number
     * carries no credential and no address, and running three regexes over a thousand rows of them
     * would be paid on every query for nothing. In {@code dlp.mode=block} the scrubber raises
     * {@code -32045} from here rather than returning a masked row, which is what that mode means.
     */
    private List<Map<String, Object>> scrub(List<Map<String, Object>> rows) {
        if (rows == null || rows.isEmpty() || !guard.dlp().active()) {
            return rows == null ? List.of() : rows;
        }
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            Map<String, Object> scrubbed = new LinkedHashMap<>();
            row.forEach((column, value) -> scrubbed.put(column,
                    value instanceof String text ? guard.dlp().scrub(text) : value));
            out.add(scrubbed);
        }
        return List.copyOf(out);
    }
}
