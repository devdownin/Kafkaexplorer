// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors
package com.compagnonsdudev.kafkasqlexplorer.mcp;
import org.springframework.boot.context.properties.ConfigurationProperties;
import java.util.List;
import java.util.Set;

/** Everything {@code explorer.mcp.*} controls. */
@ConfigurationProperties(prefix = "explorer.mcp")
public class McpProperties {
    public static final String ANY = "*";
    private boolean enabled = false;
    private boolean readonly = true;
    /** POST /api/mcp/metrics/reconcile; see application.yml. */
    private boolean metricReconciliation = false;
    private String authToken;
    private String authMode = "bearer";
    private Oauth2 oauth2 = new Oauth2();
    private OAuth oauth = new OAuth();

    /**
     * The 2.x spelling of the OAuth issuer, keys and audience. Read only where
     * {@code explorer.mcp.oauth.*} leaves them unset, and logged as deprecated.
     */
    @Deprecated
    public static class Oauth2 {
        private String issuerUri;
        private String jwkSetUri;
        private String audience;
        public String getIssuerUri() { return issuerUri; }
        public void setIssuerUri(String issuerUri) { this.issuerUri = issuerUri; }
        public String getJwkSetUri() { return jwkSetUri; }
        public void setJwkSetUri(String jwkSetUri) { this.jwkSetUri = jwkSetUri; }
        public String getAudience() { return audience; }
        public void setAudience(String audience) { this.audience = audience; }
    }
    public String getAuthMode() { return authMode; }
    public void setAuthMode(String authMode) { this.authMode = authMode; }
    public Oauth2 getOauth2() { return oauth2; }
    public void setOauth2(Oauth2 oauth2) { this.oauth2 = oauth2; }
    /** Production HTTP MCP requires TLS; local development may explicitly opt out. */
    private boolean requireTls = true;
    /**
     * Browser origins allowed to call {@code /mcp}. A request carrying any other {@code Origin} is
     * refused with 403; a request carrying none (an agent, a server) is not concerned. Empty by
     * default: no web page has a reason to reach an agent endpoint.
     */
    private List<String> allowedOrigins = List.of();
    private Tools tools = new Tools();
    private RateLimit rateLimit = new RateLimit();
    private Modern modern = new Modern();
    private Console console = new Console();
    private Dlp dlp = new Dlp();
    private List<String> allowedTopicPrefixes = List.of(ANY);
    private List<String> allowedGroupPrefixes = List.of(ANY);
    private List<String> allowedForecastEnvironments = List.of();
    private Set<String> approvalRequiredTools = Set.of("kex_produce_message", "kex_set_cluster_target", "kex_create_metric", "kex_dlq_replay");
    private int hardMaxRows = 1000;
    private int hardMaxRecords = 50;
    private int hardMaxOutputBytes = 1_048_576;
    private int hardMaxTopics = 200;
    private int hardMaxGroups = 50;
    private long defaultBudgetMs = 20_000L;
    private long hardMaxBudgetMs = 60_000L;
    private String auditTopic = "internal.mcp.audit";
    /** Mount the same writable directory on every instance to share lag baselines. */
    private String lagHistoryDirectory;
    private long lagHistoryTtlMs = 172_800_000L;
    /** Brokers the operator expects; without it a missing broker cannot be seen by kex_cluster_health. */
    private Integer brokersExpected;
    private List<TopicPolicy> topicPolicies = List.of();
    private List<DlqRoute> dlqRoutes = List.of();
    private Deployments deployments = new Deployments();

    /** Explicit operator requirements, selected by environment, never universal Kafka defaults. */
    public static class TopicPolicy {
        private String environment;
        private Integer minReplicas;
        private Integer minInSyncReplicas;
        private Long minRetentionMs;
        private Long maxRetentionMs;
        private String cleanupPolicy;
        public String getEnvironment() { return environment; }
        public void setEnvironment(String environment) { this.environment = environment; }
        public Integer getMinReplicas() { return minReplicas; }
        public void setMinReplicas(Integer minReplicas) { this.minReplicas = minReplicas; }
        public Integer getMinInSyncReplicas() { return minInSyncReplicas; }
        public void setMinInSyncReplicas(Integer minInSyncReplicas) { this.minInSyncReplicas = minInSyncReplicas; }
        public Long getMinRetentionMs() { return minRetentionMs; }
        public void setMinRetentionMs(Long minRetentionMs) { this.minRetentionMs = minRetentionMs; }
        public Long getMaxRetentionMs() { return maxRetentionMs; }
        public void setMaxRetentionMs(Long maxRetentionMs) { this.maxRetentionMs = maxRetentionMs; }
        public String getCleanupPolicy() { return cleanupPolicy; }
        public void setCleanupPolicy(String cleanupPolicy) { this.cleanupPolicy = cleanupPolicy; }
    }

    /** Links come from the operator; the tool never guesses a source or replay path from a name. */
    public static class DlqRoute {
        private String queueTopic;
        private String sourceTopic;
        private List<String> retryTopics = List.of();
        private String connectorName;
        private String monitoringReference;
        private String replayRunbook;
        public String getQueueTopic() { return queueTopic; }
        public void setQueueTopic(String queueTopic) { this.queueTopic = queueTopic; }
        public String getSourceTopic() { return sourceTopic; }
        public void setSourceTopic(String sourceTopic) { this.sourceTopic = sourceTopic; }
        public List<String> getRetryTopics() { return retryTopics; }
        public void setRetryTopics(List<String> retryTopics) { this.retryTopics = retryTopics; }
        public String getConnectorName() { return connectorName; }
        public void setConnectorName(String connectorName) { this.connectorName = connectorName; }
        public String getMonitoringReference() { return monitoringReference; }
        public void setMonitoringReference(String monitoringReference) { this.monitoringReference = monitoringReference; }
        public String getReplayRunbook() { return replayRunbook; }
        public void setReplayRunbook(String replayRunbook) { this.replayRunbook = replayRunbook; }
    }

    /**
     * Where deployment events are read from. Kafka knows nothing of an application's deployments:
     * they exist here only when the operator's CI/CD publishes them to a topic and names it, and
     * {@code kex_deployment_events} answers NOT_CONFIGURED rather than guess one. Each field is a
     * dotted path into the record's JSON value.
     */
    public static class Deployments {
        private String topic;
        private String serviceField = "service";
        private String versionField = "version";
        private String timeField = "timestamp";
        private String statusField = "status";
        private String actorField = "actor";
        private String environmentField = "environment";
        private String descriptionField = "description";
        /** The {@code component_id} declared in catalog-info.yaml; snake case as the manifest writes it. */
        private String componentIdField = "component_id";
        private String commitField = "commit";
        public String getTopic() { return topic; }
        public void setTopic(String topic) { this.topic = topic; }
        public String getServiceField() { return serviceField; }
        public void setServiceField(String serviceField) { this.serviceField = serviceField; }
        public String getVersionField() { return versionField; }
        public void setVersionField(String versionField) { this.versionField = versionField; }
        public String getTimeField() { return timeField; }
        public void setTimeField(String timeField) { this.timeField = timeField; }
        public String getStatusField() { return statusField; }
        public void setStatusField(String statusField) { this.statusField = statusField; }
        public String getActorField() { return actorField; }
        public void setActorField(String actorField) { this.actorField = actorField; }
        public String getEnvironmentField() { return environmentField; }
        public void setEnvironmentField(String environmentField) { this.environmentField = environmentField; }
        public String getDescriptionField() { return descriptionField; }
        public void setDescriptionField(String descriptionField) { this.descriptionField = descriptionField; }
        public String getComponentIdField() { return componentIdField; }
        public void setComponentIdField(String componentIdField) { this.componentIdField = componentIdField; }
        public String getCommitField() { return commitField; }
        public void setCommitField(String commitField) { this.commitField = commitField; }
    }

    /**
     * The OAuth 2.1 resource server, active under {@code auth-mode: oauth2}. Discovery only ever
     * follows the operator-configured issuer, never a URL a caller supplies.
     */
    public static class OAuth {
        /** Deprecated spelling of {@code auth-mode: oauth2}. */
        private boolean enabled = false;
        /** Accepted JWS algorithms. Asymmetric only: a shared HMAC secret would let the resource forge tokens. */
        private List<String> jwsAlgorithms = List.of("RS256");
        private String issuerUri;
        private String jwkSetUri;
        private String audience;
        /** Canonical public HTTPS URL of this protected MCP resource, including /mcp. */
        private String resourceUri;
        private String readScope = "mcp.read";
        private String adminScope = "mcp.admin";
        private String auditScope = "mcp.audit";
        /** Optional exact tool-name -> additional verified JWT scope; no wildcard supported. */
        private java.util.Map<String, String> toolScopes = java.util.Map.of();
        public boolean isEnabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }
        public String getIssuerUri() { return issuerUri; }
        public void setIssuerUri(String issuerUri) { this.issuerUri = issuerUri; }
        public String getJwkSetUri() { return jwkSetUri; }
        public void setJwkSetUri(String jwkSetUri) { this.jwkSetUri = jwkSetUri; }
        public String getResourceUri() { return resourceUri; }
        public void setResourceUri(String resourceUri) { this.resourceUri = resourceUri; }
        public String getAudience() { return audience; }
        public void setAudience(String audience) { this.audience = audience; }
        public String getReadScope() { return readScope; }
        public void setReadScope(String readScope) { this.readScope = readScope; }
        public String getAdminScope() { return adminScope; }
        public void setAdminScope(String adminScope) { this.adminScope = adminScope; }
        public java.util.Map<String, String> getToolScopes() { return toolScopes; }
        public void setToolScopes(java.util.Map<String, String> toolScopes) {
            this.toolScopes = toolScopes == null ? java.util.Map.of() : java.util.Map.copyOf(toolScopes);
        }
        public List<String> getJwsAlgorithms() { return jwsAlgorithms; }
        public void setJwsAlgorithms(List<String> jwsAlgorithms) {
            this.jwsAlgorithms = jwsAlgorithms == null ? List.of() : List.copyOf(jwsAlgorithms);
        }
        public String getAuditScope() { return auditScope; }
        public void setAuditScope(String auditScope) { this.auditScope = auditScope; }
    }

    public static class Tools {
        private String allowed = ANY;
        private String denied = "";
        public String getAllowed() { return allowed; }
        public void setAllowed(String allowed) { this.allowed = allowed; }
        public String getDenied() { return denied; }
        public void setDenied(String denied) { this.denied = denied; }
    }
    /**
     * The MCP 2026-07-28 server, beside the 2025 one on the same path.
     *
     * <p>{@code maxRequestBytes} bounds a request body: the SDK's own default is 16 MiB, which is
     * generous for tool arguments that are a topic name and a limit, and a body is read whole before
     * it is parsed. {@code listTtlMs} is how long a client may keep {@code tools/list} and
     * {@code prompts/list} (the answer's {@code ttlMs}, {@code cacheScope: private}): both are fixed
     * at registration — the allow/deny lists and read-only decide what exists, and a runtime switch
     * refuses a call rather than removing the tool — so a client that re-asks every turn only spends
     * a round trip. Resources are deliberately not cached: {@code kafka://topics} and its siblings
     * are live snapshots. {@code ttlMs} never applies to {@code tools/call}.
     */
    public static class Modern {
        private int maxRequestBytes = 1_048_576;
        private long listTtlMs = 300_000L;
        public int getMaxRequestBytes() { return maxRequestBytes; }
        public void setMaxRequestBytes(int maxRequestBytes) { this.maxRequestBytes = Math.max(1_024, maxRequestBytes); }
        public long getListTtlMs() { return listTtlMs; }
        public void setListTtlMs(long listTtlMs) { this.listTtlMs = Math.max(0L, listTtlMs); }
    }
    public static class RateLimit {
        private int callsPerMinute = 120;
        private int burst = 20;
        public int getCallsPerMinute() { return callsPerMinute; }
        public void setCallsPerMinute(int callsPerMinute) { this.callsPerMinute = callsPerMinute; }
        public int getBurst() { return burst; }
        public void setBurst(int burst) { this.burst = burst; }
    }
    public static class Console {
        private boolean enabled = true;
        private int ringBufferSize = 2000;
        private boolean allowRuntimeToggle = true;
        private boolean allowTryIt = false;
        public boolean isEnabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }
        public int getRingBufferSize() { return ringBufferSize; }
        public void setRingBufferSize(int ringBufferSize) { this.ringBufferSize = ringBufferSize; }
        public boolean isAllowRuntimeToggle() { return allowRuntimeToggle; }
        public void setAllowRuntimeToggle(boolean allowRuntimeToggle) { this.allowRuntimeToggle = allowRuntimeToggle; }
        public boolean isAllowTryIt() { return allowTryIt; }
        public void setAllowTryIt(boolean allowTryIt) { this.allowTryIt = allowTryIt; }
    }
    public static class Dlp {
        public enum Mode { REDACT, BLOCK, OFF }
        private Mode mode = Mode.REDACT;
        public Mode getMode() { return mode; }
        public void setMode(Mode mode) { this.mode = mode; }
    }
    public static boolean unrestricted(List<String> prefixes) { return prefixes == null || prefixes.isEmpty() || prefixes.contains(ANY); }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public boolean isMetricReconciliation() { return metricReconciliation; }
    public void setMetricReconciliation(boolean metricReconciliation) { this.metricReconciliation = metricReconciliation; }
    public boolean isReadonly() { return readonly; }
    public void setReadonly(boolean readonly) { this.readonly = readonly; }
    public OAuth getOauth() { return oauth; }
    public void setOauth(OAuth oauth) { this.oauth = oauth; }
    public String getAuthToken() { return authToken; }
    public void setAuthToken(String authToken) { this.authToken = authToken; }
    public boolean isRequireTls() { return requireTls; }
    public List<String> getAllowedOrigins() { return allowedOrigins; }
    public void setAllowedOrigins(List<String> allowedOrigins) {
        this.allowedOrigins = allowedOrigins == null ? List.of() : List.copyOf(allowedOrigins);
    }
    public void setRequireTls(boolean requireTls) { this.requireTls = requireTls; }
    public Tools getTools() { return tools; }
    public void setTools(Tools tools) { this.tools = tools; }
    public Console getConsole() { return console; }
    public void setConsole(Console console) { this.console = console; }
    public Dlp getDlp() { return dlp; }
    public void setDlp(Dlp dlp) { this.dlp = dlp; }
    public List<String> getAllowedTopicPrefixes() { return allowedTopicPrefixes; }
    public void setAllowedTopicPrefixes(List<String> allowedTopicPrefixes) { this.allowedTopicPrefixes = allowedTopicPrefixes; }
    public List<String> getAllowedForecastEnvironments() { return allowedForecastEnvironments; }
    public void setAllowedForecastEnvironments(List<String> v) { allowedForecastEnvironments = List.copyOf(v); }
    public List<String> getAllowedGroupPrefixes() { return allowedGroupPrefixes; }
    public void setAllowedGroupPrefixes(List<String> allowedGroupPrefixes) { this.allowedGroupPrefixes = allowedGroupPrefixes; }
    public Set<String> getApprovalRequiredTools() { return approvalRequiredTools; }
    public void setApprovalRequiredTools(Set<String> approvalRequiredTools) { this.approvalRequiredTools = approvalRequiredTools; }
    public int getHardMaxRows() { return hardMaxRows; }
    public void setHardMaxRows(int hardMaxRows) { this.hardMaxRows = hardMaxRows; }
    public int getHardMaxRecords() { return hardMaxRecords; }
    public void setHardMaxRecords(int hardMaxRecords) { this.hardMaxRecords = hardMaxRecords; }
    public int getHardMaxOutputBytes() { return hardMaxOutputBytes; }
    public void setHardMaxOutputBytes(int hardMaxOutputBytes) { this.hardMaxOutputBytes = hardMaxOutputBytes; }
    public int getHardMaxTopics() { return hardMaxTopics; }
    public void setHardMaxTopics(int hardMaxTopics) { this.hardMaxTopics = hardMaxTopics; }
    public int getHardMaxGroups() { return hardMaxGroups; }
    public void setHardMaxGroups(int hardMaxGroups) { this.hardMaxGroups = hardMaxGroups; }
    public long getDefaultBudgetMs() { return defaultBudgetMs; }
    public void setDefaultBudgetMs(long defaultBudgetMs) { this.defaultBudgetMs = defaultBudgetMs; }
    public long getHardMaxBudgetMs() { return hardMaxBudgetMs; }
    public void setHardMaxBudgetMs(long hardMaxBudgetMs) { this.hardMaxBudgetMs = hardMaxBudgetMs; }
    public RateLimit getRateLimit() { return rateLimit; }
    public Modern getModern() { return modern; }
    public void setModern(Modern modern) { this.modern = modern; }
    public void setRateLimit(RateLimit rateLimit) { this.rateLimit = rateLimit; }
    public String getAuditTopic() { return auditTopic; }
    public void setAuditTopic(String auditTopic) { this.auditTopic = auditTopic; }
    public String getLagHistoryDirectory() { return lagHistoryDirectory; }
    public void setLagHistoryDirectory(String lagHistoryDirectory) { this.lagHistoryDirectory = lagHistoryDirectory; }
    public long getLagHistoryTtlMs() { return lagHistoryTtlMs; }
    public Integer getBrokersExpected() { return brokersExpected; }
    public void setBrokersExpected(Integer brokersExpected) { this.brokersExpected = brokersExpected; }
    public void setLagHistoryTtlMs(long lagHistoryTtlMs) { this.lagHistoryTtlMs = lagHistoryTtlMs; }
    public List<TopicPolicy> getTopicPolicies() { return topicPolicies; }
    public void setTopicPolicies(List<TopicPolicy> topicPolicies) { this.topicPolicies = topicPolicies; }
    public List<DlqRoute> getDlqRoutes() { return dlqRoutes; }
    public void setDlqRoutes(List<DlqRoute> dlqRoutes) { this.dlqRoutes = dlqRoutes; }
    public Deployments getDeployments() { return deployments; }
    public void setDeployments(Deployments deployments) { this.deployments = deployments == null ? new Deployments() : deployments; }
}
