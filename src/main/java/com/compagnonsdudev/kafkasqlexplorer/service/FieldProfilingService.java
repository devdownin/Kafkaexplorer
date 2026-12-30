// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.service;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.compagnonsdudev.kafkasqlexplorer.config.ClaudeConfig;
import com.compagnonsdudev.kafkasqlexplorer.config.ProcessMiningConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.FieldProfileResult;
import com.compagnonsdudev.kafkasqlexplorer.domain.LlmUsage;
import com.compagnonsdudev.kafkasqlexplorer.domain.LlmResponse;
import com.compagnonsdudev.kafkasqlexplorer.domain.PayloadDigest;
import com.compagnonsdudev.kafkasqlexplorer.domain.PayloadShape;
import com.compagnonsdudev.kafkasqlexplorer.domain.SnapshotConfig;
import com.compagnonsdudev.kafkasqlexplorer.domain.SnapshotRead;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

@Service
public class FieldProfilingService {

    private static final Logger log = LoggerFactory.getLogger(FieldProfilingService.class);

    /** The shape the profiling answer must take — see {@link LlmSchemas}. */
    private static final LlmOutputSchema PROFILING_SCHEMA =
        new LlmOutputSchema("field_profile_result", LlmSchemas.fieldProfileResult());

    /** What every topic is sampled for, however many are selected: a role needs a few values. */
    private static final int MIN_MESSAGES_PER_TOPIC = 50;
    /**
     * Ceiling on the digests one profiling run holds. These are the widest ones the application
     * builds (every shape path, not only the mapped ones), so 10 000 messages, the most the form
     * accepts, multiplied by "Select all" is not a sample but a heap problem.
     */
    private static final int MAX_MESSAGES = 5_000;

    private final KafkaSnapshotReader snapshotReader;
    private final ClaudeConfig claudeConfig;
    private final ProcessMiningConfig processMiningConfig;
    private final PayloadDigestService payloadDigestService;
    /** Resolved per call so a runtime provider/key change is honoured — see {@link LlmClientProvider}. */
    private final Supplier<LlmClient> llmClient;
    /** Lenient about unknown keys, for the reasons set out in {@link LlmAnalysisService}. */
    private final ObjectMapper objectMapper = JsonMapper.builder()
        .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
        .build();

    @org.springframework.beans.factory.annotation.Autowired
    public FieldProfilingService(KafkaSnapshotReader snapshotReader, ClaudeConfig claudeConfig,
                                  ProcessMiningConfig processMiningConfig,
                                  PayloadDigestService payloadDigestService,
                                  LlmClientProvider llmClientProvider) {
        this(snapshotReader, claudeConfig, processMiningConfig, payloadDigestService,
            llmClientProvider::get);
    }

    /** Test seam: defaults the ingestion tuning so unit tests only have to supply an LlmClient. */
    public FieldProfilingService(KafkaSnapshotReader snapshotReader, ClaudeConfig claudeConfig, LlmClient llmClient) {
        this(snapshotReader, claudeConfig, new ProcessMiningConfig(),
            new PayloadDigestService(new ProcessMiningConfig()), () -> llmClient);
    }

    public FieldProfilingService(KafkaSnapshotReader snapshotReader, ClaudeConfig claudeConfig,
                                  ProcessMiningConfig processMiningConfig,
                                  PayloadDigestService payloadDigestService, Supplier<LlmClient> llmClient) {
        this.snapshotReader = snapshotReader;
        this.claudeConfig = claudeConfig;
        this.processMiningConfig = processMiningConfig;
        this.payloadDigestService = payloadDigestService;
        this.llmClient = llmClient;
    }

    public FieldProfileResult profile(List<String> topics, SnapshotConfig config) {
        // Not only the key: an endpoint that is absent, or that is not an address anything can be
        // sent to, is just as final and was checked nowhere — see ClaudeConfig.configurationProblem.
        String llmProblem = claudeConfig.configurationProblem();
        if (llmProblem != null) {
            log.warn("Profiling refused before reading anything: {}", llmProblem);
            return FieldProfileResult.failed(llmProblem);
        }

        // 1. Read samples from where the caller asked, digested on the fly. Profiling only needs
        //    paths and example values, so a 1 MB document contributes its leaf paths and a
        //    bounded set of samples instead of a megabyte of prompt.
        SnapshotConfig samplingConfig = samplingConfig(topics.size(), config);
        SnapshotRead read = snapshotReader.readSnapshot(
            topics, samplingConfig, null, processMiningConfig.getMaxShapePaths());

        // A read that came back with nothing is not worth a model call: the prompt would be
        // headings, and what comes back is a proposal about topics nobody showed it. Saying which
        // of the three empties it was costs nothing and points somewhere.
        //
        // Which of the two shapes it takes follows the rule this record was written for: `error`
        // means the profiling did not happen — an endpoint, a model, a key or, here, a broker to go
        // and fix — while topics that simply hold nothing is a finding about the cluster, and the
        // page already has a branch for it. Reported either way; only the destination differs.
        if (read.isEmpty()) {
            if (read.readError() != null) {
                return FieldProfileResult.failed(read.emptyReadExplanation());
            }
            return new FieldProfileResult(List.of(), null, List.of(read.emptyReadExplanation()));
        }

        // 2. Group by topic
        Map<String, List<PayloadDigest>> byTopic = new LinkedHashMap<>();
        for (String topic : topics) {
            byTopic.put(topic, new ArrayList<>());
        }
        for (PayloadDigest digest : read.digests()) {
            byTopic.computeIfAbsent(digest.topic(), k -> new ArrayList<>()).add(digest);
        }

        // 3. Build user prompt
        String userPrompt = buildProfilingPrompt(topics, byTopic);

        // 4. Call LLM API
        String rawResponse;
        LlmUsage usage = null;
        boolean schemaSent = false;
        try {
            String systemPrompt = """
                Expert Kafka & Data Mining. Analyze Kafka message samples.
                Return ONLY valid JSON. NO markdown, NO prose outside JSON.
                If confidence is low, prefer empty arrays and warnings instead of free-form explanations.
                """;
            // generateWithMeta, not generate: the latter threw away the usage — and, on SpectraLLM,
            // the cited sources with it — for no reason other than the narrower return type.
            LlmResponse response =
                llmClient.get().generateWithMeta(systemPrompt, userPrompt, PROFILING_SCHEMA);
            usage = response.usage();
            // What the client actually sent, not what was configured: AUTO may have declined for
            // this provider, or the per-model latch may have learned a refusal.
            schemaSent = response.schemaSent();
            if (usage != null) {
                log.info("Field profiling — {}", usage.summary());
            }
            rawResponse = response.text();
        } catch (Exception e) {
            log.error("LLM API call failed during profiling: {}", e.getMessage(), e);
            return FieldProfileResult.failed("LLM API error: "
                + SqlErrorClassifier.explain(e));
        }

        // 5. Parse response. The accounting is attached here rather than parsed: it describes the
        // call, not the answer, and the answer is the model's own JSON — which must never be able
        // to state what it cost.
        //
        // The scope notes are attached the same way and for a stronger reason: a topic that was
        // never read produces no row in the validation panel, so it is indistinguishable there from
        // a topic the model looked at and had nothing to say about. They go first, because they
        // explain an absence the model's own warnings cannot know about.
        // The signals follow the scope notes rather than leading them: a note explains an absence
        // the model could not know about, while these describe the call that produced the answer.
        List<String> notes = new ArrayList<>(read.scopeNotes());
        if (config != null && config.maxMessages() > samplingConfig.maxMessages()) {
            notes.add("Profiled up to " + samplingConfig.maxMessages() + " messages per topic instead of the "
                + config.maxMessages() + " asked for: one run holds at most " + MAX_MESSAGES
                + " across its topics. Select fewer topics to read more of each.");
        }
        notes.addAll(answerSignals(rawResponse, userPrompt, usage, schemaSent));
        return parseProfileResult(rawResponse).withUsage(usage).withScopeNotes(notes);
    }

    /**
     * The depth the caller asked for, bounded across the selection.
     *
     * <p>This used to be the last 50 messages whatever the form said, so "From beginning" and
     * "From timestamp" profiled today's records under a label naming others. A depth that states no
     * count or no mode (the fields of a JSON body are all optional) keeps that former reading.
     */
    private static SnapshotConfig samplingConfig(int topicCount, SnapshotConfig asked) {
        if (asked == null) {
            return SnapshotConfig.latestN(MIN_MESSAGES_PER_TOPIC);
        }
        int ceiling = Math.max(MIN_MESSAGES_PER_TOPIC, MAX_MESSAGES / Math.max(1, topicCount));
        int perTopic = asked.maxMessages() > 0
            ? Math.min(asked.maxMessages(), ceiling) : MIN_MESSAGES_PER_TOPIC;
        return new SnapshotConfig(asked.mode() == null ? "LATEST_N" : asked.mode(), perTopic,
            asked.durationMinutes(), asked.fromTimestamp());
    }

    /**
     * A schema accepted and not applied, and a prompt the endpoint read only part of.
     *
     * <p>Both are failures that leave no error behind — see {@link LlmAnswerSignals} — and this
     * half of the pipeline is the one that runs first, so a truncated prompt shows up here before
     * it shows up in an analysis. Logged as well as carried, on the same reasoning as the
     * analysis half: a run that succeeded while resting on less than it appears to is the failure
     * mode with no other symptom.
     */
    private List<String> answerSignals(String rawResponse, String userPrompt,
                                       LlmUsage usage, boolean schemaSent) {
        List<String> signals = new ArrayList<>(2);
        String payload = rawResponse == null ? null : LlmJsonSupport.extractJsonPayload(rawResponse);
        String constraint = LlmAnswerSignals.constraintWarning(schemaSent, rawResponse, payload);
        if (constraint != null) signals.add(constraint);
        String truncation = LlmAnswerSignals.truncationWarning(
            userPrompt == null ? 0 : userPrompt.length(),
            usage == null ? null : usage.inputTokens());
        if (truncation != null) signals.add(truncation);
        signals.forEach(signal -> log.warn("Field profiling — {}", signal));
        return signals;
    }

    /**
     * Builds the profiling prompt from digests: the structure of each topic (leaf paths, array
     * cardinalities) plus a few example values per path. That is exactly what role inference
     * needs, and it stays bounded whatever the payload size.
     */
    private String buildProfilingPrompt(List<String> topics, Map<String, List<PayloadDigest>> byTopic) {
        StringBuilder sb = new StringBuilder();
        sb.append("## TOPICS À ANALYSER\n");
        for (String topic : topics) {
            sb.append("- ").append(topic).append("\n");
        }
        sb.append("""

## CHAMPS OBSERVÉS PAR TOPIC
Les payloads ne sont pas fournis bruts : pour chaque topic tu reçois les structures
observées (chemins des feuilles, index de tableau réduits à []) puis, pour chaque chemin,
quelques valeurs d'exemple. Les chemins sont en notation pointée ; réponds en JSONPath
($.chemin).
""");

        // The same arithmetic that had to be corrected in LlmAnalysisService.appendMessages, and for
        // the same reason: a per-topic floor multiplied by the topic count is not a budget. At 4 000
        // characters apiece, the "Select all" gesture on a hundred-topic cluster claims 400 000
        // against a 120 000 prompt-char-budget — and this is the prompt that runs first, on every
        // pipeline. So the floor still governs what one topic gets, a global remainder governs how
        // many topics get it, and the topics past it are named rather than dropped in silence.
        int perTopicBudget = Math.max(4_000,
            claudeConfig.effectivePromptCharBudget(processMiningConfig.getPromptCharBudget()) / Math.max(1, byTopic.size()));
        int globalRemaining = Math.max(perTopicBudget, claudeConfig.effectivePromptCharBudget(processMiningConfig.getPromptCharBudget()));
        int topicsOmitted = 0;

        for (Map.Entry<String, List<PayloadDigest>> entry : byTopic.entrySet()) {
            List<PayloadDigest> digests = entry.getValue();
            if (globalRemaining <= 0) {
                topicsOmitted++;
                continue;
            }
            int topicBudget = Math.min(perTopicBudget, globalRemaining);
            int topicStart = sb.length();
            long maxBytes = digests.stream().mapToLong(PayloadDigest::payloadBytes).max().orElse(0);
            String format = digests.isEmpty() ? "?" : digests.get(0).format();

            sb.append("\n### Topic: ").append(entry.getKey())
              .append(" — ").append(digests.size()).append(" message(s) échantillonné(s), format ")
              .append(format).append(", payload max ").append(maxBytes).append(" octets\n");

            if (digests.isEmpty()) {
                sb.append("(aucun message)\n");
                globalRemaining -= (sb.length() - topicStart);
                continue;
            }

            Set<String> shapeIds = new LinkedHashSet<>();
            Map<String, Integer> arrayCounts = new LinkedHashMap<>();
            Map<String, Set<String>> valuesByPath = new LinkedHashMap<>();
            for (PayloadDigest digest : digests) {
                if (digest.shapeId() != null) {
                    shapeIds.add(digest.shapeId());
                }
                digest.arrayCounts().forEach((path, count) -> arrayCounts.merge(path, count, Math::max));
                collectValues(valuesByPath, digest.fields());
                collectValues(valuesByPath, digest.sample());
                if (digest.preview() != null) {
                    valuesByPath.computeIfAbsent("(payload brut)", k -> new LinkedHashSet<>())
                        .add(digest.preview());
                }
            }

            List<PayloadShape> shapes = payloadDigestService.shapesFor(shapeIds);
            if (!shapes.isEmpty()) {
                sb.append("#### Structures (").append(shapes.size()).append(")\n");
                for (PayloadShape shape : shapes) {
                    sb.append(shape.toPromptBlock(processMiningConfig.getMaxShapePathsInPrompt()));
                }
            }

            sb.append("#### Valeurs d'exemple par chemin\n");
            int budgetStart = sb.length();
            for (Map.Entry<String, Set<String>> field : valuesByPath.entrySet()) {
                if (sb.length() - budgetStart > topicBudget) {
                    sb.append("  … (chemins suivants omis, budget atteint)\n");
                    break;
                }
                sb.append("  ").append(field.getKey()).append(" = [");
                boolean first = true;
                for (String value : field.getValue()) {
                    if (!first) sb.append(", ");
                    appendJsonString(sb, value);
                    first = false;
                }
                sb.append("]\n");
            }

            if (!arrayCounts.isEmpty()) {
                sb.append("#### Cardinalité des tableaux\n");
                arrayCounts.forEach((path, count) ->
                    sb.append("  ").append(path).append(" -> ").append(count).append(" élément(s) max\n"));
            }

            globalRemaining -= (sb.length() - topicStart);
        }

        if (topicsOmitted > 0) {
            sb.append("\n(").append(topicsOmitted)
              .append(" topic(s) non détaillé(s) — budget global du prompt atteint. "
                  + "Leur absence ici ne signifie pas qu'ils sont vides ; ne propose pas de mapping "
                  + "pour eux.)\n");
        }

        sb.append("""

## INSTRUCTIONS
Pour chaque topic et chaque champ JSON, détecte :
- CORRELATION_ID : id/key/ref/saga, UUID ou code stable, présent dans plusieurs topics
- TIMESTAMP : date/time/at/on/created, ISO8601 ou epoch
- STATUS : status/state/step/type, valeurs d'un ensemble fermé
- AMOUNT : amount/price/total/qty, valeur numérique

Réponds avec ce JSON exact (camelCase, sans markdown) :
{
  "topics": [
    {
      "name": "topic-name",
      "format": "JSON",
      "fields": [
        {
          "path": "$.fieldName",
          "sampleValues": ["val1", "val2"],
          "inferredType": "STRING|NUMBER|BOOLEAN|DATE|UUID|ENUM",
          "semanticRole": "CORRELATION_ID|TIMESTAMP|STATUS|AMOUNT|ACTOR|UNKNOWN",
          "confidence": 0.95,
          "reasoning": "explication"
        }
      ],
      "candidateCorrelationKeys": ["$.id"],
      "candidateTimestamps": ["$.createdAt"],
      "candidateStatuses": ["$.status"]
    }
  ],
  "unificationProposal": {
    "correlationId": {
      "canonicalName": "correlationId",
      "mappings": {"topic-name": "$.id"},
      "confidence": 0.9,
      "conflicts": []
    },
    "timestamp": {
      "canonicalName": "timestamp",
      "mappings": {"topic-name": "$.createdAt"},
      "confidence": 0.85,
      "conflicts": []
    },
    "status": {
      "canonicalName": "status",
      "mappings": {"topic-name": "$.status"},
      "confidence": 0.8,
      "conflicts": []
    },
    "amount": {
      "canonicalName": "amount",
      "mappings": {},
      "confidence": 0.0,
      "conflicts": []
    },
    "warnings": []
  },
  "warnings": []
}
""");

        return sb.toString();
    }

    /** Keeps up to 4 distinct example values per path — enough to infer a role, bounded in size. */
    private void collectValues(Map<String, Set<String>> valuesByPath, Map<String, String> values) {
        if (values == null) {
            return;
        }
        values.forEach((path, value) -> {
            Set<String> examples = valuesByPath.computeIfAbsent(path, k -> new LinkedHashSet<>());
            if (examples.size() < 4) {
                examples.add(value);
            }
        });
    }

    private void appendJsonString(StringBuilder sb, String value) {
        if (value == null) {
            sb.append("null");
            return;
        }
        sb.append('"');
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                }
            }
        }
        sb.append('"');
    }


    private FieldProfileResult parseProfileResult(String rawResponse) {
        if (rawResponse == null || rawResponse.isBlank()) {
            return FieldProfileResult.failed("LLM returned an empty response.");
        }

        String json = LlmJsonSupport.extractJsonPayload(rawResponse);
        if (json.isBlank()) {
            // A reasoning model that used its whole budget thinking answered nothing at all; the
            // parse error that used to follow described a malformed object that was never written.
            return FieldProfileResult.failed(
                LlmJsonSupport.hasUnterminatedReasoning(rawResponse)
                    ? "The model spent its whole output budget reasoning and never reached an "
                        + "answer. Raise claude.max-tokens (currently " + claudeConfig.getMaxTokens()
                        + "), or use a model that does not think before answering."
                    : "The model's answer contained no JSON object.");
        }

        try {
            return objectMapper.readValue(json, FieldProfileResult.class);
        } catch (Exception e) {
            log.error("Failed to parse LLM profiling response as FieldProfileResult: {}", e.getMessage());
            log.debug("Raw response was: {}", rawResponse);
            return FieldProfileResult.failed("Failed to parse LLM response: "
                + SqlErrorClassifier.explain(e));
        }
    }
}
