// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { useEffect, useRef, useState, type FC, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { copyText } from '../clipboard';
import { Badge, Button, Card, PageHeader } from '../components/ui';
import {
  EXPLORER_MCP, EXPLORER_SKILLS, GRAPH_EDGES, GRAPH_ORDER, GRAPH_LENSES,
  HARNESS_ARCHITECTURE, HARNESS_CONTROLS, HARNESS_SKILLS,
  SCENARIOS, parseGuideSelection, serializeGuideSelection, scenarioMermaid,
  type GraphLens, type GraphNodeId, type GraphNodeKind, type GuideSelection, type ScenarioId,
} from './mcp/mcpGuideGraph';

/** No runtime API and no simulated Kafka calls: a documented, cited architecture explorer. */
const CONCEPTS = [
  {
    name: 'Skill', icon: 'auto_stories', label: 'The method',
    description: 'A reusable procedure: goal, steps, guardrails, and verifiable outcome.',
    example: 'kafka-incident-triage',
    when: 'Investigating an incident or running a multi-step workflow.',
  },
  {
    name: 'Tool', icon: 'construction', label: 'The capability',
    description: 'A typed call exposed by an MCP server. The application performs the actual measurement.',
    example: 'kex_trace_key',
    when: 'Reading, computing, diagnosing, or acting within a controlled scope.',
  },
  {
    name: 'Resource', icon: 'inventory_2', label: 'The context',
    description: 'A URI-addressable document or snapshot read when needed.',
    example: 'kex://skills',
    when: 'Reading a contract, catalog, reference, or SKILL.md.',
  },
  {
    name: 'Prompt', icon: 'format_quote', label: 'The framing',
    description: 'A parameterized template that frames an investigation; it executes nothing on its own.',
    example: 'kex_incident_triage',
    when: 'Starting an investigation or standardizing a report.',
  },
] as const;

const POSITION: Record<GraphNodeId, { x: number; y: number }> = {
  request: { x: 28, y: 113 },
  entry: { x: 251, y: 113 },
  agent: { x: 474, y: 113 },
  policy: { x: 697, y: 113 },
  client: { x: 920, y: 113 },
  server: { x: 1143, y: 113 },
  backend: { x: 1143, y: 326 },
  evidence: { x: 697, y: 326 },
  answer: { x: 474, y: 326 },
};
const WIDTH = 195;
const HEIGHT = 110;

/** All edges are directional and stable across scenarios; content is mapped in mcpGuideGraph.ts. */
const PATHS: Record<string, string> = {
  'request-entry': 'M 223 168 L 251 168',
  'entry-agent': 'M 446 168 L 474 168',
  'agent-policy': 'M 669 168 L 697 168',
  'policy-client': 'M 892 168 L 920 168',
  'client-server': 'M 1115 168 L 1143 168',
  'server-backend': 'M 1241 223 L 1241 326',
  'backend-evidence': 'M 1143 381 L 892 381',
  'evidence-answer': 'M 697 381 L 669 381',
  'answer-request': 'M 474 381 L 134 381 Q 110 381 110 352 L 110 223',
};

const NODE_VISUALS: Record<GraphNodeKind, { icon: string; border: string; dot: string }> = {
  human: { icon: 'person', border: 'border-primary/35', dot: 'bg-primary' },
  agent: { icon: 'smart_toy', border: 'border-sky-500/35', dot: 'bg-sky-500' },
  guard: { icon: 'shield', border: 'border-amber-500/45', dot: 'bg-amber-500' },
  transport: { icon: 'swap_horiz', border: 'border-cyan-500/40', dot: 'bg-cyan-500' },
  service: { icon: 'dns', border: 'border-violet-500/35', dot: 'bg-violet-500' },
  evidence: { icon: 'verified', border: 'border-emerald-500/45', dot: 'bg-emerald-500' },
};

const SectionHeading: FC<{
  id: string; eyebrow: string; title: string; description?: string;
}> = ({ id, eyebrow, title, description }) => (
  <header className="space-y-2">
    <p className="text-[11px] uppercase tracking-[0.16em] font-semibold text-primary">{eyebrow}</p>
    <h2 id={id} className="scroll-mt-24 text-[23px] sm:text-[27px] tracking-tight font-semibold text-on-surface">{title}</h2>
    {description && <p className="text-[13px] leading-relaxed text-on-surface-variant max-w-3xl">{description}</p>}
  </header>
);

const Token: FC<{ children: ReactNode }> = ({ children }) => (
  <code className="rounded-md px-1.5 py-1 bg-surface-container-high font-mono text-[11px] text-on-surface break-all">{children}</code>
);

const ProcessGraph: FC<{
  scenario: ScenarioId;
  selected: GraphNodeId;
  lens: GraphLens;
  onScenarioChange: (scenario: ScenarioId) => void;
  onStepChange: (step: GraphNodeId) => void;
  onLensChange: (lens: GraphLens) => void;
}> = ({ scenario, selected, lens, onScenarioChange, onStepChange, onLensChange }) => {
  const [zoom, setZoom] = useState(1);
  const nodeRefs = useRef<Partial<Record<GraphNodeId, HTMLButtonElement | null>>>({});
  const graphViewportRef = useRef<HTMLDivElement | null>(null);

  // Keep deep-linked and keyboard-selected nodes visible without scrolling the entire page.
  useEffect(() => {
    const viewport = graphViewportRef.current;
    if (!viewport || !viewport.clientWidth) return;
    const nodeCenter = (POSITION[selected].x + WIDTH / 2) * zoom;
    const maxScroll = Math.max(0, 1390 * zoom - viewport.clientWidth);
    const left = Math.max(0, Math.min(maxScroll, nodeCenter - viewport.clientWidth / 2));
    viewport.scrollTo?.({ left, behavior: 'smooth' });
  }, [scenario, selected, zoom]);
  const focusStep = (step: GraphNodeId) => {
    onStepChange(step);
    nodeRefs.current[step]?.focus({ preventScroll: true });
  };
  const current = SCENARIOS[scenario];
  const node = current.nodes.find((item) => item.id === selected) ?? current.nodes[0];
  const selectedIndex = GRAPH_ORDER.indexOf(selected);

  return (
    <section className="space-y-5" aria-labelledby="graph">
      <SectionHeading id="graph" eyebrow="02 / How it works"
        title="The call graph — from question to evidence"
        description="Documented architecture of Argos Supervisor connected to Argos Explorer capabilities.
          Pick a scenario and a node to inspect its responsibility and guardrail." />
      <div className="rounded-2xl border border-outline-variant/70 bg-surface-container-low overflow-hidden shadow-sm">
        <div className="flex flex-col gap-3 px-4 sm:px-6 py-4 border-b border-outline-variant/70 bg-surface-container/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[19px]" aria-hidden="true">account_tree</span>
              <span className="text-[13px] font-semibold text-on-surface">Architecture explorer</span>
              <Badge tone="neutral">Reference, not live trace</Badge>
            </div>
            <span className="text-xs text-on-surface-variant">9 nodes · directed path · read-only</span>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a scenario">
            {(Object.keys(SCENARIOS) as ScenarioId[]).map((key) => (
              <button key={key} type="button" aria-pressed={scenario === key}
                className={`rounded-full px-3.5 py-2 text-[12px] font-medium border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${scenario === key
                  ? 'border-primary/45 bg-primary/12 text-primary'
                  : 'border-outline-variant bg-surface text-on-surface-variant hover:text-on-surface hover:border-primary/35'}`}
                onClick={() => onScenarioChange(key)}
              >{SCENARIOS[key].title}</button>
            ))}
          </div>
          <p className="text-[12px] text-on-surface-variant">{current.intro}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-outline-variant/60">
          <div role="group" aria-label="Filter responsibilities" className="flex flex-wrap gap-1.5">
            {GRAPH_LENSES.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={lens === id}
                onClick={() => onLensChange(id)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary
                  ${lens === id ? 'bg-primary/12 border-primary/40 text-primary' : 'bg-surface-container border-outline-variant/60 text-on-surface-variant hover:text-on-surface'}`}
              >{label}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 items-center">
            <div className="hidden lg:flex items-center gap-1" role="group" aria-label="Graph zoom">
              <button type="button" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 0.75}
                onClick={() => setZoom((value) => Math.max(0.75, value - 0.25))}
                className="rounded-md border border-outline-variant px-2 py-1.5 text-[12px] disabled:opacity-40 hover:bg-surface-container-high">−</button>
              <output className="w-12 text-center text-[11px] font-mono text-on-surface-variant" aria-label="Current zoom">
                {Math.round(zoom * 100)}%
              </output>
              <button type="button" aria-label="Zoom in" title="Zoom in" disabled={zoom >= 1.25}
                onClick={() => setZoom((value) => Math.min(1.25, value + 0.25))}
                className="rounded-md border border-outline-variant px-2 py-1.5 text-[12px] disabled:opacity-40 hover:bg-surface-container-high">+</button>
              <button type="button" aria-label="Reset zoom" title="Default size"
                onClick={() => setZoom(1)}
                className="rounded-md border border-outline-variant px-2 py-1.5 text-[11px] hover:bg-surface-container-high">100%</button>
            </div>
            <button type="button" onClick={() => void copyText(scenarioMermaid(scenario))}
              className="rounded-lg border border-outline-variant px-3 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-container-high">
              Copy Mermaid
            </button>
            <button type="button" onClick={() => void copyText(window.location.href)}
              className="rounded-lg border border-outline-variant px-3 py-1.5 text-[11px] font-medium text-on-surface hover:bg-surface-container-high">
              Copy this path
            </button>
          </div>
          {lens !== 'all' && (
            <p className="basis-full text-[11px] text-on-surface-variant" role="status">
              Focus {GRAPH_LENSES.find((item) => item.id === lens)?.label}:
              other steps remain visible to preserve call relationships.
            </p>
          )}
        </div>

        <div className="hidden lg:block px-4 sm:px-6 py-3 border-b border-outline-variant/60 bg-surface-container-low"
          aria-label="Reference path landmarks">
          <div className="flex items-center justify-between gap-2 mb-2 text-[11px] text-on-surface-variant">
            <span>Quick navigation · reference steps, no execution state</span>
            <span className="font-mono tabular-nums">Position {String(selectedIndex + 1).padStart(2, '0')} / 09</span>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Quick step access">
            {current.nodes.map((item, index) => (
              <div key={item.id} className="flex shrink-0 items-center gap-1.5">
                {index === 7 && (
                  <span className="text-[10px] text-on-surface-variant px-1" aria-hidden="true">↩ Return</span>
                )}
                <button type="button" aria-current={item.id === selected ? 'step' : undefined}
                  title={item.label} onClick={() => onStepChange(item.id)}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary
                    ${item.id === selected
                      ? 'border-primary bg-primary/12 text-primary'
                      : 'border-outline-variant bg-surface text-on-surface-variant hover:border-primary/40 hover:text-on-surface'}`}>
                  <span className="font-mono tabular-nums">{String(index + 1).padStart(2, '0')}</span>
                  <span className="max-w-[90px] truncate">{item.label}</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        <ol className="lg:hidden grid gap-2 p-3" aria-label="Accessible path on mobile and tablet">
          {current.nodes.map((item, index) => {
            const active = selected === item.id;
            const highlighted = lens === 'all' || lens === item.kind || active;
            return (
              <li key={item.id}>
                <button type="button" aria-pressed={active} onClick={() => onStepChange(item.id)}
                  className={`w-full flex items-center gap-3 rounded-xl border p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary
                    ${active ? 'border-primary bg-primary/10' : 'border-outline-variant bg-surface-container'} ${!highlighted ? 'opacity-55' : ''}`}
                  aria-label={`Select point ${index + 1}: ${item.label}`}>
                  <span className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary font-mono text-xs shrink-0">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-on-surface">{item.label}</span>
                    <span className="block text-[11px] text-on-surface-variant">{item.subtitle}</span>
                  </span>
                  <span aria-hidden="true" className="material-symbols-outlined text-[17px] text-on-surface-variant">chevron_right</span>
                </button>
              </li>
            );
          })}
        </ol>

        <div ref={graphViewportRef} className="hidden lg:block relative overflow-x-auto overscroll-x-contain p-3 sm:p-5"
          aria-label="Horizontally scrollable call graph">
          <div style={{ width: 1390 * zoom, height: 495 * zoom }} className="relative">
          <div className="relative rounded-xl border border-outline-variant/40"
            style={{
              width: 1390, height: 495, transform: `scale(${zoom})`,
              transformOrigin: 'top left',
              background: 'radial-gradient(ellipse at 50% 8%, rgb(var(--p) / 0.09), transparent 58%)',
            }}>
            <div className="absolute inset-0 opacity-[0.13] pointer-events-none"
              style={{ backgroundImage: 'radial-gradient(currentColor 0.65px, transparent 0.65px)', backgroundSize: '18px 18px' }} />
            <div className="absolute left-7 top-7 right-7 flex justify-between text-[10px] font-semibold tracking-[.12em] uppercase text-on-surface-variant">
              <span>User</span>
              <span>Argos Supervisor · orchestrator &amp; policies</span>
              <span>MCP Transport</span>
              <span>Argos Explorer</span>
            </div>
            <svg className="absolute inset-0 h-full w-full pointer-events-none" viewBox="0 0 1390 495"
              preserveAspectRatio="xMinYMin meet" aria-hidden="true">
              <defs>
                <marker id="mcp-guide-call-arrow" viewBox="0 0 10 10" refX="9" refY="5"
                  markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" className="fill-primary" />
                </marker>
                <marker id="mcp-guide-return-arrow" viewBox="0 0 10 10" refX="9" refY="5"
                  markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
                </marker>
              </defs>
              {GRAPH_EDGES.map(([from, to, kind]) => {
                const focus = from === selected || to === selected ||
                  (lens !== 'all' && current.nodes.some((entry) =>
                    (entry.id === from || entry.id === to) && entry.kind === lens));
                return (
                  <path key={`${from}-${to}`} d={PATHS[`${from}-${to}`]} fill="none"
                    stroke="currentColor" strokeWidth={focus ? 2.6 : 1.5}
                    strokeDasharray={kind === 'return' ? '5 5' : undefined}
                    className={focus ? 'text-primary' : 'text-on-surface-variant/30'}
                    markerEnd={kind === 'call' ? 'url(#mcp-guide-call-arrow)' : 'url(#mcp-guide-return-arrow)'}
                  />
                );
              })}
            </svg>
            {current.nodes.map((item, index) => {
              const { x, y } = POSITION[item.id];
              const style = NODE_VISUALS[item.kind];
              const active = selected === item.id;
              const dimmed = lens !== 'all' && item.kind !== lens && !active;
              return (
                <button key={item.id} type="button" aria-pressed={active}
                  ref={(element) => { nodeRefs.current[item.id] = element; }}
                  style={{ left: x, top: y, width: WIDTH, height: HEIGHT }}
                  onClick={() => onStepChange(item.id)}
                  onKeyDown={(event) => {
                    const at = GRAPH_ORDER.indexOf(item.id);
                    let target: GraphNodeId | undefined;
                    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                      target = GRAPH_ORDER[(at + 1) % GRAPH_ORDER.length];
                    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                      target = GRAPH_ORDER[(at + GRAPH_ORDER.length - 1) % GRAPH_ORDER.length];
                    } else if (event.key === 'Home') {
                      target = GRAPH_ORDER[0];
                    } else if (event.key === 'End') {
                      target = GRAPH_ORDER[GRAPH_ORDER.length - 1];
                    }
                    if (target) {
                      event.preventDefault();
                      focusStep(target);
                    }
                  }}
                  className={`absolute z-10 text-left rounded-xl border p-3 shadow-sm transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary
                    ${active ? 'border-primary bg-primary/10 ring-2 ring-primary/20 -translate-y-1 shadow-md' :
                      `bg-surface-container-high/95 hover:bg-surface-container-high hover:-translate-y-0.5 ${style.border} ${dimmed ? 'opacity-40' : ''}`}`}
                  aria-label={`Step ${index + 1}: ${item.label}. ${item.subtitle}`}
                >
                  <span className="flex items-center justify-between gap-2 text-[10px] text-on-surface-variant">
                    <span className="inline-flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span aria-hidden="true" className="material-symbols-outlined text-[15px]">{style.icon}</span>
                  </span>
                  <span className="mt-2 block font-semibold text-[12px] text-on-surface leading-tight">{item.label}</span>
                  <span className="mt-1 block text-[10.5px] text-on-surface-variant leading-tight line-clamp-2">{item.subtitle}</span>
                </button>
              );
            })}
            <div className="absolute bottom-5 right-7 flex items-center gap-4 text-[10px] text-on-surface-variant">
              <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-primary" /> Call</span>
              <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-on-surface-variant/50" /> Return</span>
            </div>
            <div className="absolute bottom-5 left-7 text-[10px] text-on-surface-variant">Select a node to inspect its contract · Arrow keys, Home/End supported</div>
          </div>
          </div>
        </div>

        <div className="px-4 sm:px-6 py-4 bg-surface-container/60 border-t border-outline-variant/70 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <div aria-live="polite" aria-atomic="true" className="space-y-2">
            <p className="text-[10px] uppercase tracking-[.13em] text-primary font-semibold">
              Step {selectedIndex + 1} / {GRAPH_ORDER.length} · {selectedIndex < 7 ? 'Request and invocation' : 'Return and evidence'}
            </p>
            <h3 className="text-[18px] font-semibold text-on-surface">{node.label}</h3>
            <p className="text-[13px] text-on-surface-variant leading-relaxed">{node.description}</p>
            <a href={node.source} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
              View source <span aria-hidden="true" className="material-symbols-outlined text-[15px]">open_in_new</span>
            </a>
          </div>
          <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4 space-y-2">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-on-surface">
              <span className="material-symbols-outlined text-amber-600 text-[18px]" aria-hidden="true">shield</span>
              Contract &amp; guardrail
            </div>
            <p className="text-[12px] text-on-surface-variant leading-relaxed">{node.guardrail}</p>
            <div className="flex gap-2 pt-1">
              <Button size="sm" variant="outline" onClick={() => onStepChange(GRAPH_ORDER[(selectedIndex + GRAPH_ORDER.length - 1) % GRAPH_ORDER.length])}>
                Previous
              </Button>
              <Button size="sm" variant="outline" onClick={() => onStepChange(GRAPH_ORDER[(selectedIndex + 1) % GRAPH_ORDER.length])}>
                Next
              </Button>
            </div>
          </div>
        </div>
        <div className="px-4 sm:px-6 py-3 border-t border-outline-variant/60 bg-surface-container-low text-[11px] text-on-surface-variant leading-relaxed">
          <strong className="text-on-surface">Scope of truth:</strong> this diagram illustrates the documented
          responsibilities of Argos Supervisor and Argos Explorer. It is not derived from a live run, provides
          neither measured latency nor OpenTelemetry traces, and proves no actual invocation.
          Argos Supervisor internal skills (review + read_skill) are not automatically installed from <Token>skill://</Token> URIs.
        </div>
      </div>
      <div className="rounded-xl border border-outline-variant/70 bg-surface-container px-4 py-3 flex gap-3">
        <span className="material-symbols-outlined text-primary shrink-0 text-[20px]" aria-hidden="true">forum</span>
        <div className="space-y-1">
          <p className="text-[12px] font-semibold text-on-surface">Example question: {current.userQuestion}</p>
          <p className="text-[12px] text-on-surface-variant">{current.outcome}</p>
          <p className="text-[12px] text-on-surface-variant">{current.warning}</p>
        </div>
      </div>
    </section>
  );
};

const FAQ = [
  {
    q: 'Does a Skill automatically execute a Tool?',
    a: 'No. A Skill is a procedure. The host or model can follow its steps, but every tool call remains subject to the MCP server, configured scope, and agent permissions.',
  },
  {
    q: 'What is the difference between a Prompt and a Skill?',
    a: 'A Prompt frames a parameterized request or answer. A Skill describes an end-to-end procedure with preconditions, checks, and acceptance criteria. Both complement each other.',
  },
  {
    q: 'Does Argos Supervisor load Argos Explorer skills directly?',
    a: 'Do not assume so. Argos Supervisor maintains its own reviewed skills system loaded via read_skill. Argos Explorer publishes its SKILL.md files as MCP Resources; importing or enabling them belongs to the client.',
  },
  {
    q: 'Can you conclude a message is absent after a partial scan?',
    a: 'No. Partial coverage establishes what was found, not absence in what was never inspected. Always check coverage, stopReason, topicsNotReached, and Measured values.',
  },
  {
    q: 'Does this graph reflect a real execution history?',
    a: 'No. It is a documented reference view built from the components and sequences published by Argos Supervisor and Argos Explorer. Real executions must be verified in their logs and correlated traces.',
  },
];

const McpGuide: FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const selection = parseGuideSelection(searchParams.toString());
  const { scenario, step, lens } = selection;
  const updateSelection = (change: Partial<GuideSelection>) => {
    setSearchParams(serializeGuideSelection({ ...selection, ...change }), { replace: true });
  };
  return (
  <div className="space-y-10 pb-12">
    <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[12px] text-on-surface-variant">
      <Link to="/mcp" className="text-primary hover:underline">MCP</Link>
      <span aria-hidden="true">/</span>
      <span>Skills &amp; Services Guide</span>
    </nav>

    <div className="relative overflow-hidden rounded-3xl border border-outline-variant/60 bg-surface-container-low p-6 sm:p-8 lg:p-10">
      <div className="absolute -top-40 -right-36 h-80 w-80 rounded-full pointer-events-none blur-3xl bg-primary/10" />
      <div className="absolute -bottom-40 left-1/3 h-72 w-72 rounded-full pointer-events-none blur-3xl bg-sky-500/10" />
      <div className="relative z-10 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
        <div className="space-y-4 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">PRACTICAL GUIDE</Badge>
            <span className="text-[11px] text-on-surface-variant">MCP · Skills · Argos Supervisor</span>
          </div>
          <PageHeader kicker="Verifiable agentic architectures"
            title="Skills & Services via MCP"
            description="Choose cleanly between a procedure, a tool, a resource, and a prompt.
              Understand how they work together, trace an invocation path, and recognize architecture pitfalls." />
          <div className="flex flex-wrap gap-2">
            <a href="#graph"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[12px] font-semibold text-on-primary hover:bg-primary-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">account_tree</span>
              Explore the graph
            </a>
            <a href="#best-practices"
              className="inline-flex items-center gap-2 rounded-lg border border-outline-variant bg-surface-container px-4 py-2.5 text-[12px] font-semibold text-on-surface hover:bg-surface-container-high">
              View best practices
            </a>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 min-w-[210px] max-w-xs">
          {[['4', 'primitives to separate'], ['3', 'walkthrough scenarios'], ['9', 'graph steps'], ['0', 'live calls triggered']].map(([number, label]) => (
            <div key={label} className="rounded-xl border border-outline-variant/70 bg-surface-container-high/80 px-3 py-3">
              <p className="text-2xl font-semibold tracking-tight text-on-surface tabular-nums">{number}</p>
              <p className="text-[11px] text-on-surface-variant leading-tight">{label}</p>
            </div>
          ))}
        </div>
      </div>
    </div>

    <nav aria-label="Guide table of contents" className="sticky top-2 z-20 flex flex-wrap items-center gap-1.5 rounded-xl border border-outline-variant/60 bg-surface-container-high/95 p-2 shadow-sm backdrop-blur-sm text-[12px]">
      {[
        ['#foundations', 'Foundations'], ['#graph', 'Call graph'],
        ['#examples', 'Examples'], ['#best-practices', 'Best practices'], ['#faq', 'FAQ'],
      ].map(([href, label]) => (
        <a key={href} href={href}
          className="rounded-lg px-3 py-2 text-on-surface-variant font-medium hover:text-primary hover:bg-primary/8 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">{label}</a>
      ))}
    </nav>

    <section className="space-y-5" aria-labelledby="foundations">
      <SectionHeading id="foundations" eyebrow="01 / Mental model"
        title="Four concepts, four responsibilities"
        description="MCP is the transport protocol. A Skill is not a new privilege:
          it describes how to combine available capabilities to reach an outcome." />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {CONCEPTS.map((concept, index) => (
          <Card key={concept.name} className="p-5 space-y-3 border border-outline-variant/55 bg-surface-container-low">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center justify-center rounded-xl bg-primary/10 h-10 w-10 text-primary">
                <span aria-hidden="true" className="material-symbols-outlined text-[22px]">{concept.icon}</span>
              </span>
              <span className="text-xs font-mono text-on-surface-variant">0{index + 1}</span>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-primary">{concept.label}</p>
              <h3 className="text-[19px] font-semibold text-on-surface">{concept.name}</h3>
            </div>
            <p className="text-[12px] leading-relaxed text-on-surface-variant min-h-[66px]">{concept.description}</p>
            <Token>{concept.example}</Token>
            <p className="text-[11px] leading-relaxed text-on-surface-variant"><strong className="text-on-surface">When: </strong>{concept.when}</p>
          </Card>
        ))}
      </div>
      <div className="overflow-x-auto rounded-xl border border-outline-variant/65">
        <table className="w-full text-[12px] min-w-[680px]">
          <caption className="sr-only">When to use each MCP primitive or a Skill</caption>
          <thead className="text-left bg-surface-container-high text-on-surface-variant">
            <tr>{['Question', 'Recommended answer', 'Why'].map((h) => <th key={h} className="p-3 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-outline-variant/50 text-on-surface">
            {[
              ['"How do I run a full investigation?"', 'Skill', 'Steps, guardrails, and consistent deliverable'],
              ['"What is this group\'s lag right now?"', 'Tool', 'Bounded measurement with provenance and permissions'],
              ['"Where is the measurement contract?"', 'Resource', 'Addressable, reusable document'],
              ['"How do I kick off a structured triage?"', 'Prompt', 'Parameterized framing without execution'],
            ].map(([question, answer, why]) => (
              <tr key={answer} className="bg-surface-container-low/50">
                <td className="px-3 py-3">{question}</td>
                <td className="px-3 py-3 font-semibold text-primary">{answer}</td>
                <td className="px-3 py-3 text-on-surface-variant">{why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>

    <ProcessGraph scenario={scenario} selected={step} lens={lens}
      onScenarioChange={(id) => updateSelection({ scenario: id, step: 'server' })}
      onStepChange={(id) => updateSelection({ step: id })}
      onLensChange={(id) => {
        const firstMatching = SCENARIOS[scenario].nodes.find((item) => item.kind === id);
        updateSelection({ lens: id, step: id === 'all' ? step : firstMatching?.id ?? step });
      }} />

    <section className="space-y-5" aria-labelledby="examples">
      <SectionHeading id="examples" eyebrow="03 / Hands-on"
        title="Three paths to reproduce"
        description="These examples are recommended sequences, not calls launched by this page. Start by discovering the tools authorized on your deployment." />
      <div className="grid gap-4 lg:grid-cols-3">
        {[
          {
            title: 'Kafka incident',
            icon: 'troubleshoot', skill: 'kafka-incident-triage',
            steps: ['Bound key, window, and topics', 'Trace the key and measure lag / DLQ', 'Report Coverage and unread segments'],
            outcome: 'An evidence-backed diagnosis, without automatic replay.',
            id: 'incident' as ScenarioId,
          },
          {
            title: 'Capacity forecast',
            icon: 'monitoring', skill: 'kafka-forecast-analyst',
            steps: ['Verify the series is approved', 'Read history, forecast, and quality', 'Separate projected risk from current state'],
            outcome: 'A cautious verdict, with no invented threshold.',
            id: 'forecast' as ScenarioId,
          },
          {
            title: 'Skill discovery',
            icon: 'auto_stories', skill: 'kex://skills',
            steps: ['Read the catalog and SHA-256 manifest', 'Fetch the corresponding SKILL.md', 'Review and enable on the client side only'],
            outcome: 'An explicit procedure choice, with no implicit privilege.',
            id: 'skill' as ScenarioId,
          },
        ].map((item) => (
          <Card key={item.title} className="border border-outline-variant/60 p-5 space-y-4">
            <div className="flex items-center gap-3">
              <span className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                <span className="material-symbols-outlined text-xl" aria-hidden="true">{item.icon}</span>
              </span>
              <h3 className="font-semibold text-[15px] text-on-surface">{item.title}</h3>
            </div>
            <Token>{item.skill}</Token>
            <ol className="space-y-2">
              {item.steps.map((step, i) => (
                <li key={step} className="flex gap-2 text-[12px] text-on-surface-variant">
                  <span className="font-mono font-semibold text-primary">{i + 1}.</span>
                  {step}
                </li>
              ))}
            </ol>
            <p className="text-[12px] text-on-surface leading-relaxed">{item.outcome}</p>
            <a href="#graph" onClick={() => updateSelection({ scenario: item.id, step: 'server' })}
              className="text-[12px] font-medium text-primary hover:underline">
              Walk the matching graph
            </a>
          </Card>
        ))}
      </div>
    </section>

    <section className="space-y-5" aria-labelledby="best-practices">
      <SectionHeading id="best-practices" eyebrow="04 / Production"
        title="Simple rules, real guarantees"
        description="Orchestration quality is proven by contracts and refusals, not by how fluent the generated prose sounds." />
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border border-emerald-500/25 p-5 space-y-3">
          <h3 className="flex items-center gap-2 text-[14px] font-semibold text-on-surface">
            <span className="material-symbols-outlined text-emerald-600" aria-hidden="true">check_circle</span>
            Recommended
          </h3>
          <ul className="space-y-3 text-[12px] text-on-surface-variant leading-relaxed">
            <li><strong className="text-on-surface">Skill:</strong> state an objective, preconditions, required evidence, and stop criteria.</li>
            <li><strong className="text-on-surface">Tool:</strong> choose a measurable, bounded, authorized function as close to the service as possible.</li>
            <li><strong className="text-on-surface">Resource:</strong> read versioned context and verify its URI and freshness.</li>
            <li><strong className="text-on-surface">Prompt:</strong> guide the analysis and explicitly ask for evidence, limits, and uncertainties.</li>
            <li><strong className="text-on-surface">Governance:</strong> preserve permissions, approvals, and audit logging at every step.</li>
          </ul>
        </Card>
        <Card className="border border-rose-500/25 p-5 space-y-3">
          <h3 className="flex items-center gap-2 text-[14px] font-semibold text-on-surface">
            <span className="material-symbols-outlined text-rose-600" aria-hidden="true">block</span>
            Anti-patterns to avoid
          </h3>
          <ul className="space-y-3 text-[12px] text-on-surface-variant leading-relaxed">
            <li><strong className="text-on-surface">Do-everything prompt:</strong> hiding critical rules inside free-form instructions.</li>
            <li><strong className="text-on-surface">Superuser Skill:</strong> treating a SKILL.md as permission to access Kafka.</li>
            <li><strong className="text-on-surface">Unbounded Resource:</strong> presenting a capped inventory as exhaustive.</li>
            <li><strong className="text-on-surface">Zero fallback:</strong> turning unmeasured values into "no issue".</li>
            <li><strong className="text-on-surface">Fictional graph:</strong> presenting a reference architecture as a live execution trace.</li>
          </ul>
        </Card>
      </div>
      <div className="rounded-xl border border-outline-variant/70 bg-surface-container-low p-5 space-y-3">
        <p className="text-[12px] font-semibold text-on-surface">Checklist before delegating a workflow to an agent</p>
        <ol className="grid gap-2 sm:grid-cols-2 text-[12px] text-on-surface-variant">
          <li>1. Which MCP connection and tools are actually available?</li>
          <li>2. Which permissions remain enforced on both server and client?</li>
          <li>3. What budget, window, and coverage will be evidenced?</li>
          <li>4. What happens if a tool fails or refuses the call?</li>
          <li>5. Who approves writes or a new Skill?</li>
          <li>6. How will the outcome be verified with a fresh measurement?</li>
        </ol>
      </div>
    </section>

    <section className="space-y-4" aria-labelledby="faq">
      <SectionHeading id="faq" eyebrow="05 / Frequently asked questions"
        title="What to clarify before going further" />
      <div className="divide-y divide-outline-variant/70 rounded-2xl border border-outline-variant/70 bg-surface-container-low overflow-hidden">
        {FAQ.map(({ q, a }) => (
          <details key={q} className="group px-5 py-4 open:bg-surface-container-high/40">
            <summary className="cursor-pointer list-none flex items-center justify-between gap-3 text-[13px] font-semibold text-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              {q}
              <span className="material-symbols-outlined shrink-0 text-on-surface-variant group-open:rotate-180 transition-transform" aria-hidden="true">expand_more</span>
            </summary>
            <p className="mt-3 text-[12px] leading-relaxed text-on-surface-variant max-w-4xl">{a}</p>
          </details>
        ))}
      </div>
    </section>

    <section className="space-y-3" aria-label="Source documentation">
      <h2 className="text-[16px] font-semibold text-on-surface">Sources &amp; further reading</h2>
      <p className="text-[12px] leading-relaxed text-on-surface-variant">
        Graph built from documented components and sequences, not a production recording.
        Repositories evolve independently: verify server contracts and exposed capabilities before use.
      </p>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-[12px]">
        {[
          [HARNESS_ARCHITECTURE, 'Argos Supervisor · Architecture'],
          [HARNESS_CONTROLS, 'Argos Supervisor · Tool controls'],
          [HARNESS_SKILLS, 'Argos Supervisor · Approved skills'],
          [EXPLORER_MCP, 'Argos Explorer · MCP'],
          [EXPLORER_SKILLS, 'Argos Explorer · Skills distribution'],
        ].map(([href, label]) => (
          <a key={href} href={href} target="_blank" rel="noreferrer"
            className="text-primary hover:underline inline-flex items-center gap-1">
            {label} <span className="material-symbols-outlined text-[14px]" aria-hidden="true">open_in_new</span>
          </a>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 pt-3">
        <Link to="/mcp" className="text-[12px] font-semibold text-primary hover:underline">
          Back to MCP catalog
        </Link>
        <button type="button" className="text-[12px] font-semibold text-on-surface hover:underline"
          onClick={() => void copyText(window.location.href)}>
          Copy guide link
        </button>
      </div>
    </section>
  </div>
  );
};

export default McpGuide;
