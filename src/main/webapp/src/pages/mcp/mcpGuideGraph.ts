// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

/**
 * Curated, source-backed *reference paths*. They are NOT runtime spans or fabricated
 * recordings. Argos Supervisor publishes its request sequence in docs/ARCHITECTURE.md,
 * tool constraints in docs/TOOL-CONTROLS.md, and reviewed skill loading in
 * docs/GOVERNED-GENERAL-AGENT.md. Argos Explorer provides the typed MCP adapters.
 *
 * Keep the graph editorially stable: a new implementation is not silently made a
 * "measured call" just because a file or tool exists.
 */
export const HARNESS_ARCHITECTURE =
  'https://github.com/devdownin/Kex-anHarness/blob/main/docs/ARCHITECTURE.md';
export const HARNESS_CONTROLS =
  'https://github.com/devdownin/Kex-anHarness/blob/main/docs/TOOL-CONTROLS.md';
export const HARNESS_SKILLS =
  'https://github.com/devdownin/Kex-anHarness/blob/main/docs/GOVERNED-GENERAL-AGENT.md';
export const EXPLORER_MCP =
  'https://github.com/devdownin/Kafkaexplorer/blob/main/docs/notes/mcp-server.md';
export const EXPLORER_SKILLS =
  'https://github.com/devdownin/Kafkaexplorer/blob/main/docs/mcp-skills.md';

export type ScenarioId = 'incident' | 'forecast' | 'skill';

export type GraphNodeId =
  | 'request' | 'entry' | 'agent' | 'policy' | 'client'
  | 'server' | 'backend' | 'evidence' | 'answer';
export type GraphNodeKind = 'human' | 'agent' | 'guard' | 'transport' | 'service' | 'evidence';
export interface GuideNode {
  id: GraphNodeId;
  label: string;
  subtitle: string;
  description: string;
  guardrail: string;
  kind: GraphNodeKind;
  source: string;
}
export interface GuideScenario {
  id: ScenarioId;
  title: string;
  intro: string;
  userQuestion: string;
  outcome: string;
  warning: string;
  nodes: GuideNode[];
}

const reference = {
  request: HARNESS_ARCHITECTURE, entry: HARNESS_ARCHITECTURE,
  agent: HARNESS_ARCHITECTURE, policy: HARNESS_CONTROLS,
  client: HARNESS_ARCHITECTURE, server: EXPLORER_MCP,
  backend: EXPLORER_MCP, evidence: EXPLORER_MCP,
  answer: HARNESS_ARCHITECTURE,
} satisfies Record<GraphNodeId, string>;

function node(
  id: GraphNodeId, label: string, subtitle: string,
  description: string, guardrail: string, kind: GraphNodeKind,
  source = reference[id],
): GuideNode {
  return { id, label, subtitle, description, guardrail, kind, source };
}

export const GRAPH_ORDER: GraphNodeId[] = [
  'request', 'entry', 'agent', 'policy', 'client',
  'server', 'backend', 'evidence', 'answer',
];

export const SCENARIOS: Record<ScenarioId, GuideScenario> = {
  incident: {
    id: 'incident',
    title: 'Incident diagnosis',
    intro: 'A business question turns into a sequence of bounded, verifiable measurements.',
    userQuestion: '"Where did order ORD-1042 go?"',
    outcome: 'Hypotheses, observed hops, offsets, coverage, and safe next verification steps.',
    warning: 'An absence in a partial sample does not prove the message does not exist.',
    nodes: [
      node('request', 'Business question', 'User',
        'The user sets the correlation key, scope, and search window.',
        'A question grants no additional permissions.', 'human'),
      node('entry', 'AgentController', 'Argos Supervisor · authenticated API',
        'The Argos Supervisor API receives the request and enforces authentication before starting the conversation.',
        'The API key must never be passed to the model.', 'agent'),
      node('agent', 'AgentService', 'ChatClient · tool selection',
        'The model selects available tools and drives the investigation. An approved skill can structure the steps.',
        'The model cannot invent a tool that is not exposed.', 'agent'),
      node('policy', 'Tool controls', 'Recording callbacks',
        'Argos Supervisor selection and policy rules filter arguments, connections, and tools before invocation.',
        'A denied tool must not be bypassed through another call.', 'guard'),
      node('client', 'McpSyncClient', 'Streamable HTTP',
        'The Argos Supervisor MCP client sends tools/list then tools/call to Argos Explorer using the bearer bound to its URL.',
        'Connection credentials are never injected into responses.', 'transport'),
      node('server', 'kex_trace_key', 'Argos Explorer MCP Server',
        'Argos Explorer exposes the diagnostic tool and enforces scope, budgets, read-only posture, and data reduction.',
        'An out-of-scope or unavailable call must be refused, not silently degraded.', 'service'),
      node('backend', 'Trace & Kafka', 'StreamFlowService',
        'Adapters reuse Argos Explorer services to search for hops across authorized topics.',
        'Sampling bounds, timeouts, and partition coverage must remain explicit.', 'service'),
      node('evidence', 'Measured evidence', 'Coverage · Measured',
        'The result reports what was read, unreachable topics, stopReason, and measured or unknown values.',
        'UNKNOWN is not zero; TIME_BUDGET is not EXHAUSTED.', 'evidence'),
      node('answer', 'Argos Supervisor summary', 'Answer with limits',
        'The agent reports confirmed hops, uncertainties, and safe verification actions.',
        'Only conclude "not found" when scope and coverage are genuinely sufficient.', 'agent'),
    ],
  },
  forecast: {
    id: 'forecast',
    title: 'Forecast analysis',
    intro: 'Projections stay strictly distinct from measured history and observed model quality.',
    userQuestion: '"Will our backlog breach the threshold tomorrow?"',
    outcome: 'Actual history, prediction, uncertainty bands, and risk qualified by model quality.',
    warning: 'A reassuring forecast never replaces a live measurement or a real alert.',
    nodes: [
      node('request', 'Risk question', 'User',
        'The request identifies the metric, horizon, and threshold without assuming the model is ready.',
        'An undefined threshold must be stated as a limitation.', 'human'),
      node('entry', 'AgentController', 'Argos Supervisor · authenticated API',
        'The request enters the standard Argos Supervisor conversation flow.',
        'Authentication precedes tool selection.', 'agent'),
      node('agent', 'AgentService', 'ChatClient · orchestration',
        'The model picks the appropriate calls for the metric and compares history against the forecast.',
        'A business procedure is a guide, not a permission.', 'agent'),
      node('policy', 'Tool controls', 'Argos Supervisor authorizations',
        'Argos Supervisor restricts selection to tools authorized for this conversation and validates arguments.',
        'The model must not bypass a refusal or a missing tool.', 'guard'),
      node('client', 'McpSyncClient', 'Streamable HTTP',
        'The MCP client executes read calls against the Argos Explorer server.',
        'The server must be initialized and forecast tools actually exposed.', 'transport'),
      node('server', 'kex_forecast_*', 'Forecast tools',
        'The sequence can call kex_list_forecastable_metrics, kex_metric_history, kex_forecast_metric, and kex_get_forecast_quality.',
        'A series must be approved; reading must never trigger new inference.', 'service'),
      node('backend', 'ForecastPilot', 'Series & quality',
        'Argos Explorer returns history, stored predictions, realized quality, and configured thresholds.',
        'Horizons, model revisions, and timestamps must be preserved.', 'service'),
      node('evidence', 'History ≠ future', 'Bands + reliability',
        'The agent receives observed points, predicted points, and separate quality metrics.',
        'A nominal band is not a statistical guarantee of threshold crossing.', 'evidence'),
      node('answer', 'Qualified verdict', 'Proposed action',
        'The answer separates confirmed danger, projected risk, and insufficient data.',
        'No implicit alert activation or invented threshold.', 'agent'),
    ],
  },
  skill: {
    id: 'skill',
    title: 'Skill discovery',
    intro: 'The manifest states what can be loaded; the client decides whether and how to use the procedure.',
    userQuestion: '"Help me investigate using a validated procedure."',
    outcome: 'A SKILL.md identified, read, and verified; no implicit activation.',
    warning: 'Argos Supervisor internal read_skill and Argos Explorer skill:// Resources are two distinct mechanisms.',
    nodes: [
      node('request', 'Business need', 'User',
        'The user asks for a reusable method for a clearly defined task.',
        'The request neither installs nor executes any skill.', 'human'),
      node('entry', 'AgentController', 'Argos Supervisor · request',
        'The Argos Supervisor conversation receives the request and keeps its permission context.',
        'A request cannot grant itself the ADMIN role.', 'agent'),
      node('agent', 'Argos Supervisor skills', 'Index · read_skill',
        'Argos Supervisor indexes its approved domain skills and can load their instructions via read_skill.',
        'PENDING Argos Supervisor skills are not injected before explicit review.', 'agent', HARNESS_SKILLS),
      node('policy', 'Review & permissions', 'ADMIN · policy',
        'Per-connection permissions and invocation rules remain independent from a skill text.',
        'A procedure never authorizes calling a denied tool.', 'guard', HARNESS_SKILLS),
      node('client', 'McpSyncClient', 'MCP Resources',
        'A compatible client can call resources/read to discover kex://skills and fetch skill://…/SKILL.md.',
        'Resource support in Argos Supervisor does not imply automatic import into its memory.', 'transport', HARNESS_ARCHITECTURE),
      node('server', 'kex://skills', 'Argos Explorer manifest',
        'Argos Explorer publishes a static catalog of SKILL.md files and their URIs with SHA-256 digests.',
        'This catalog does not advertise the native skills/list or skills/get extension.', 'service', EXPLORER_SKILLS),
      node('backend', 'SKILL.md', 'Classpath resource',
        'The file is read from packaged resources and an allowlist — never from a Kafka-supplied path.',
        'No arbitrary file loading and no script execution.', 'service', EXPLORER_SKILLS),
      node('evidence', 'Verified manifest', 'URI · SHA-256',
        'The client can compare the SHA-256 digest against the received SKILL.md content.',
        'A digest proves byte integrity, not the safety of the procedure.', 'evidence', EXPLORER_SKILLS),
      node('answer', 'Explicit choice', 'Host-side activation',
        'The agent or operator can inspect, review, and select a procedure through their client controls.',
        'Do not confuse "read", "approved", and "activated".', 'agent', HARNESS_SKILLS),
    ],
  },
};

/** Reference architecture only; the arrows are not a recorded MCP trace. */
export const GRAPH_EDGES: readonly [GraphNodeId, GraphNodeId, 'call' | 'return'][] = [
  ['request', 'entry', 'call'], ['entry', 'agent', 'call'],
  ['agent', 'policy', 'call'], ['policy', 'client', 'call'],
  ['client', 'server', 'call'], ['server', 'backend', 'call'],
  ['backend', 'evidence', 'return'], ['evidence', 'answer', 'return'],
  ['answer', 'request', 'return'],
];

/**
 * Optional lenses highlight a responsibility without hiding intermediate edges. Hiding
 * nodes would otherwise misrepresent a call path as a direct invocation.
 */
export type GraphLens = 'all' | GraphNodeKind;
export const GRAPH_LENSES: ReadonlyArray<{ id: GraphLens; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'human', label: 'User' },
  { id: 'agent', label: 'Agent' },
  { id: 'guard', label: 'Governance' },
  { id: 'transport', label: 'Transport' },
  { id: 'service', label: 'Services' },
  { id: 'evidence', label: 'Evidence' },
];

export interface GuideSelection {
  scenario: ScenarioId;
  step: GraphNodeId;
  lens: GraphLens;
}

export function parseGuideSelection(search: string): GuideSelection {
  const query = new URLSearchParams(search);
  const rawScenario = query.get('scenario');
  const rawStep = query.get('step');
  const rawLens = query.get('focus');
  return {
    scenario: rawScenario && Object.prototype.hasOwnProperty.call(SCENARIOS, rawScenario)
      ? rawScenario as ScenarioId : 'incident',
    step: rawStep && GRAPH_ORDER.some((id) => id === rawStep)
      ? rawStep as GraphNodeId : 'server',
    lens: GRAPH_LENSES.some(({ id }) => id === rawLens)
      ? rawLens as GraphLens : 'all',
  };
}

export function serializeGuideSelection({ scenario, step, lens }: GuideSelection): string {
  const query = new URLSearchParams();
  query.set('scenario', scenario);
  query.set('step', step);
  if (lens !== 'all') query.set('focus', lens);
  return query.toString();
}

/** Portable copy-as-code output from the exact authored graph, not a runtime trace. */
export function scenarioMermaid(scenario: ScenarioId): string {
  const lines = [
    'flowchart LR',
    '%% Documented architecture: reference example, not an execution trace',
    ...SCENARIOS[scenario].nodes.map(({ id, label }) =>
      `  ${id}["${label.replace(/"/g, "'")}"]`),
    ...GRAPH_EDGES.map(([from, to, kind]) =>
      `  ${from} ${kind === 'call' ? '-->' : '-.->'} ${to}`),
  ];
  return lines.join('\n');
}
