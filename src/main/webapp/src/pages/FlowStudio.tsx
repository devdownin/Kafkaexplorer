// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Badge, Button, GlassPopover } from '../components/ui';
import type {
  CameraMode,
  CompactTopographyTick,
  FlowTelemetryTick,
  FlowTopology,
  HoveredEntity,
  IKafkaVisualizerRenderer,
  ScaleMode,
  SelectedEntity,
  TopographyAggregateMode,
  TopographySort,
  VisualizerKind,
} from '../visualizers/types';
import {
  buildFlowStudioQuery,
  formatRate,
  readFlowStudioQuery,
  summarizeClusterTick,
} from '../visualizers/visualizerLogic';
import { FlowTelemetryClient, type StreamStatus } from '../visualizers/telemetryClient';
import { isWebGL2Available } from '../visualizers/webglSupport';
import { AqueductRenderer } from '../visualizers/aqueduct/AqueductRenderer';
import { ThermalTopographyRenderer } from '../visualizers/topography/ThermalTopographyRenderer';
import { Topography2DFallback } from '../visualizers/topography/Topography2DFallback';
import { TemporalLoomRenderer } from '../visualizers/loom/TemporalLoomRenderer';

const VIEW_META: Record<VisualizerKind, { label: string; icon: string; subtitle: string }> = {
  aqueduct: {
    label: 'Aqueduc Bioluminescent',
    icon: 'water',
    subtitle: 'Flux microscopique, backpressure & déversoirs DLQ',
  },
  topography: {
    label: 'Topographie Thermique',
    icon: 'terrain',
    subtitle: 'Supervision macroscopique multi-partitions (Joy Plot)',
  },
  loom: {
    label: 'Métier à Tisser',
    icon: 'waves',
    subtitle: 'Ordonnancement, vibrations de lag, rebalancing & compaction',
  },
};

function createRenderer(view: VisualizerKind, webgl2: boolean): IKafkaVisualizerRenderer {
  if (!webgl2) return new Topography2DFallback();
  if (view === 'topography') return new ThermalTopographyRenderer();
  if (view === 'loom') return new TemporalLoomRenderer();
  return new AqueductRenderer();
}

const FlowStudio: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const initial = useMemo(() => readFlowStudioQuery(location.search), [location.search]);

  const [view, setView] = useState<VisualizerKind>(initial.view);
  const [selectedTopics, setSelectedTopics] = useState<string[]>(initial.topics);
  const [mockMode, setMockMode] = useState<boolean>(initial.mock);
  const [paused, setPaused] = useState(false);
  const [performanceMode, setPerformanceMode] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('ISOMETRIC');
  const [topographySort, setTopographySort] = useState<TopographySort>('topic');
  const [topographyAggregate, setTopographyAggregate] = useState<TopographyAggregateMode>('auto');
  const [expandedTopic, setExpandedTopic] = useState<string | null>(null);
  const [scaleMode, setScaleMode] = useState<ScaleMode>('log');
  const [focusRebalance, setFocusRebalance] = useState(false);

  const [status, setStatus] = useState<StreamStatus>('connecting');
  const [streamError, setStreamError] = useState<string | null>(null);
  const [topology, setTopology] = useState<FlowTopology | null>(null);
  const [latestTick, setLatestTick] = useState<FlowTelemetryTick | null>(null);
  const [fps, setFps] = useState<number>(60);
  const [selected, setSelected] = useState<SelectedEntity | null>(null);
  const [hovered, setHovered] = useState<HoveredEntity | null>(null);
  const [topicFilterOpen, setTopicFilterOpen] = useState(false);

  const webgl2 = useMemo(() => isWebGL2Available(), []);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<IKafkaVisualizerRenderer | null>(null);
  const historyRef = useRef<CompactTopographyTick[]>([]);
  const topologyRef = useRef<FlowTopology | null>(null);

  // Sync URL query params so views and filters are shareable
  useEffect(() => {
    const nextSearch = buildFlowStudioQuery(view, selectedTopics, mockMode);
    if (nextSearch !== location.search) {
      navigate({ search: nextSearch }, { replace: true });
    }
  }, [view, selectedTopics, mockMode, location.search, navigate]);

  const drillDownToAqueduct = useCallback((topic: string) => {
    setSelectedTopics([topic]);
    setView('aqueduct');
  }, []);

  // Mount & hot-swap the active IKafkaVisualizerRenderer
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const renderer = createRenderer(view, webgl2);
    rendererRef.current = renderer;
    renderer.mount(host);
    renderer.setOptions({
      performanceMode,
      paused,
      cameraMode,
      topographySort,
      topographyAggregate,
      expandedTopic,
      scaleMode,
      focusRebalance,
      maxTopics: view === 'loom' ? 6 : 5,
    });
    renderer.onSelectEntity(entity => {
      setSelected(entity);
      if (view === 'topography' && entity?.aggregated) {
        setExpandedTopic(prev => (prev === entity.topic ? null : entity.topic));
      }
    });
    renderer.onHoverEntity?.(hover => setHovered(hover));
    renderer.onDrillDownTopic?.(drillDownToAqueduct);
    renderer.onFpsSample?.(sample => setFps(sample));

    if (topologyRef.current) renderer.updateTopology(topologyRef.current);
    if (historyRef.current.length > 0) renderer.pushHistory?.(historyRef.current);

    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => renderer.resize(host.clientWidth, host.clientHeight))
      : null;
    observer?.observe(host);

    return () => {
      observer?.disconnect();
      renderer.dispose();
      rendererRef.current = null;
    };
    // Renderer lifecycle only recreates when view or WebGL2 capability changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, webgl2, drillDownToAqueduct]);

  // Push option updates into the live renderer without recreating the WebGL context
  useEffect(() => {
    rendererRef.current?.setOptions({
      performanceMode,
      paused,
      cameraMode,
      topographySort,
      topographyAggregate,
      expandedTopic,
      scaleMode,
      focusRebalance,
    });
  }, [performanceMode, paused, cameraMode, topographySort, topographyAggregate, expandedTopic, scaleMode, focusRebalance]);

  // Manage shared SSE telemetry stream
  const topicsKey = selectedTopics.join(',');
  useEffect(() => {
    const client = new FlowTelemetryClient(mockMode, selectedTopics, {
      onStatus: (next, err) => {
        setStatus(next);
        setStreamError(err ?? null);
      },
      onTopology: topo => {
        topologyRef.current = topo;
        setTopology(topo);
        rendererRef.current?.updateTopology(topo);
      },
      onHistory: history => {
        historyRef.current = history;
        rendererRef.current?.pushHistory?.(history);
      },
      onTick: (tick, compact) => {
        setLatestTick(tick);
        historyRef.current = [...historyRef.current.slice(-119), compact];
        rendererRef.current?.pushTelemetryTick(tick, compact);
      },
    });
    client.start();
    return () => client.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mockMode, topicsKey]);

  const summary = useMemo(() => summarizeClusterTick(latestTick), [latestTick]);
  const availableTopics = useMemo(() => (topology?.topics ?? []).map(t => t.name), [topology]);

  const toggleTopic = (name: string) => {
    setSelectedTopics(prev => (prev.includes(name) ? prev.filter(t => t !== name) : [...prev, name].slice(0, 6)));
  };

  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', overflow: 'hidden' }} className="bg-[#050810]">
      {/* Main 3D / 2D Canvas */}
      <main className="flex-1 relative overflow-hidden">
        <div ref={canvasHostRef} className="w-full h-full" aria-label={`Flow Studio — ${VIEW_META[view].label}`} />

        {/* Top floating HUD bar */}
        <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
          {/* View switcher */}
          <div role="tablist" aria-label="Visualization mode"
            className="pointer-events-auto inline-flex items-center bg-surface-container/90 backdrop-blur-md border border-outline-variant/70 rounded-full p-0.5 shadow-xl">
            {(Object.keys(VIEW_META) as VisualizerKind[]).map(kind => {
              const active = view === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => { setView(kind); setSelected(null); }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    active
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[15px]">
                    {VIEW_META[kind].icon}
                  </span>
                  <span>{VIEW_META[kind].label}</span>
                </button>
              );
            })}
          </div>

          {/* Cluster KPI pill */}
          <div className="pointer-events-auto flex items-center gap-2.5 bg-surface-container/85 backdrop-blur-md border border-outline-variant/60 px-3 py-1.5 rounded-full text-xs">
            <span className={`w-2 h-2 rounded-full ${
              status === 'live' ? 'bg-success' : status === 'error' ? 'bg-error' : 'bg-warning animate-pulse'
            }`} />
            <span className="font-mono text-primary font-semibold tabular-nums">{summary.throughput}</span>
            <span className="text-outline">·</span>
            <span className="text-on-surface-variant tabular-nums">{summary.partitions} partitions</span>
            <span className="text-outline">·</span>
            <span className="text-on-surface-variant font-mono tabular-nums">{fps} FPS</span>
            {summary.rebalancing && <Badge tone="warning">Rebalancing</Badge>}
            {!webgl2 && <Badge tone="neutral">2D Fallback</Badge>}
            {mockMode && <Badge tone="primary">Demo</Badge>}
          </div>

          {/* Playback & Mode controls */}
          <div className="pointer-events-auto ml-auto flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" icon={paused ? 'play_arrow' : 'pause'}
              onClick={() => setPaused(p => !p)}>
              {paused ? 'Resume' : 'Pause'}
            </Button>

            {webgl2 && (
              <select
                aria-label="Camera preset"
                value={cameraMode}
                onChange={e => setCameraMode(e.target.value as CameraMode)}
                className="kse-input kse-select h-8 px-2 rounded-md border border-outline-variant bg-surface-container/90 text-xs text-on-surface"
              >
                <option value="ISOMETRIC">Isometric</option>
                <option value="FREE">Perspective</option>
                <option value="TOP_DOWN">Top-Down</option>
              </select>
            )}

            {view === 'topography' && (
              <>
                <select
                  aria-label="Sort ridges by"
                  value={topographySort}
                  onChange={e => setTopographySort(e.target.value as TopographySort)}
                  className="kse-input kse-select h-8 px-2 rounded-md border border-outline-variant bg-surface-container/90 text-xs text-on-surface"
                >
                  <option value="topic">Sort: Topic</option>
                  <option value="lag">Sort: Lag ↓</option>
                  <option value="throughput">Sort: Throughput ↓</option>
                </select>
                <select
                  aria-label="Ridge grouping"
                  value={topographyAggregate}
                  onChange={e => {
                    setTopographyAggregate(e.target.value as TopographyAggregateMode);
                    setExpandedTopic(null);
                  }}
                  className="kse-input kse-select h-8 px-2 rounded-md border border-outline-variant bg-surface-container/90 text-xs text-on-surface"
                >
                  <option value="auto">Group: Auto (&gt;256)</option>
                  <option value="topic">Group: Topics</option>
                  <option value="partition">Group: Partitions</option>
                </select>
                <Button size="sm" variant="outline" onClick={() => setScaleMode(s => (s === 'log' ? 'linear' : 'log'))}>
                  Scale: {scaleMode === 'log' ? 'Log' : 'Linear'}
                </Button>
              </>
            )}

            {view === 'loom' && (
              <Button size="sm" variant={focusRebalance ? 'primary' : 'outline'}
                onClick={() => setFocusRebalance(f => !f)}>
                Focus Rebalance
              </Button>
            )}

            <Button size="sm" variant={topicFilterOpen ? 'primary' : 'outline'} icon="filter_list"
              onClick={() => setTopicFilterOpen(o => !o)}>
              Topics {selectedTopics.length > 0 ? `(${selectedTopics.length})` : ''}
            </Button>

            <Button size="sm" variant={performanceMode ? 'primary' : 'outline'}
              title="Disable Bloom post-processing and reduce particle count for integrated GPUs"
              onClick={() => setPerformanceMode(p => !p)}>
              Perf Mode
            </Button>

            <Button size="sm" variant={mockMode ? 'primary' : 'outline'}
              title="Toggle built-in deterministic telemetry simulator"
              onClick={() => setMockMode(m => !m)}>
              {mockMode ? 'Live Cluster' : 'Simulator'}
            </Button>
          </div>
        </div>

        {/* Topic filter popover */}
        {topicFilterOpen && (
          <div className="absolute top-16 right-3 z-30 w-72 max-h-72 overflow-y-auto custom-scrollbar bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-xl shadow-2xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                Filter topics (max 6)
              </span>
              {selectedTopics.length > 0 && (
                <button type="button" onClick={() => setSelectedTopics([])}
                  className="text-[11px] text-primary hover:underline">
                  Reset (Top-N)
                </button>
              )}
            </div>
            {availableTopics.length === 0 ? (
              <p className="text-xs text-outline">No topics reported yet. Try Simulator mode.</p>
            ) : (
              <div className="space-y-1">
                {availableTopics.map(name => {
                  const checked = selectedTopics.includes(name);
                  return (
                    <label key={name} className="flex items-center gap-2 text-xs font-mono text-on-surface-variant hover:text-on-surface cursor-pointer">
                      <input type="checkbox" checked={checked} onChange={() => toggleTopic(name)} />
                      <span className="truncate">{name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Error notice */}
        {streamError && !mockMode && (
          <div role="alert" className="absolute bottom-4 left-4 z-20 max-w-md bg-error/15 border border-error/40 text-error px-3 py-2 rounded-lg text-xs flex items-center gap-2">
            <span aria-hidden="true" className="material-symbols-outlined text-base">error</span>
            <span>{streamError}</span>
            <button type="button" onClick={() => setMockMode(true)} className="ml-auto underline font-semibold">
              Try Simulator
            </button>
          </div>
        )}

        {/* Subtle legend at bottom-left */}
        <div className="absolute bottom-4 left-4 z-10 pointer-events-none bg-surface-container/80 backdrop-blur-xs border border-outline-variant/50 rounded-lg px-3 py-1.5 text-[11px] text-on-surface-variant">
          <span className="font-semibold text-on-surface">{VIEW_META[view].label}</span>
          {' — '}{VIEW_META[view].subtitle}
          {view === 'topography' && ' · Double-clic sur une crête → Aqueduc'}
        </div>

        {/* Hover tooltip */}
        {hovered && (
          <GlassPopover
            role="tooltip"
            style={{
              position: 'fixed',
              left: Math.min(window.innerWidth - 260, hovered.clientX + 14),
              top: Math.max(12, hovered.clientY - 76),
              zIndex: 40,
              pointerEvents: 'none',
            }}
            className="rounded-xl px-3 py-2 text-xs max-w-[260px]"
          >
            <p className="font-mono font-semibold text-on-surface truncate">
              {hovered.entity.topic}
              {hovered.entity.aggregated
                ? ' (all partitions)'
                : hovered.entity.partitionId !== undefined
                  ? `:${hovered.entity.partitionId}`
                  : ''}
            </p>
            <div className="mt-1 space-y-0.5 text-[11px] text-on-surface-variant font-mono">
              {hovered.entity.producerRateMsgPerSec !== undefined && (
                <p>Throughput: {formatRate(hovered.entity.producerRateMsgPerSec)}</p>
              )}
              {hovered.entity.lagOffsets !== undefined && (
                <p>Lag: {hovered.entity.lagOffsets.toLocaleString()} offsets</p>
              )}
              {hovered.entity.isrCount !== undefined && hovered.entity.replicaCount !== undefined && (
                <p>ISR: {hovered.entity.isrCount}/{hovered.entity.replicaCount}</p>
              )}
              {hovered.timestampMs ? (
                <p>T: {new Date(hovered.timestampMs).toLocaleTimeString()}</p>
              ) : null}
            </div>
          </GlassPopover>
        )}
      </main>

      {/* Right Inspector Drawer */}
      {selected && (
        <aside className="w-80 shrink-0 border-l border-outline-variant/60 bg-background-dark flex flex-col z-20">
          <div className="p-4 border-b border-outline-variant/60 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Badge tone={selected.kind === 'dlq' ? 'error' : selected.kind === 'consumer' ? 'warning' : 'primary'}>
                {selected.kind}
              </Badge>
              <h2 className="mt-1.5 text-sm font-bold font-mono text-on-surface break-all">
                {selected.kind === 'dlq' && selected.dlqTopic ? selected.dlqTopic : selected.topic}
              </h2>
              {selected.aggregated ? (
                <p className="text-[11px] text-warning font-mono">Aggregated topic ridge (click to toggle partitions)</p>
              ) : selected.partitionId !== undefined && (
                <p className="text-[11px] text-on-surface-variant font-mono">Partition #{selected.partitionId}</p>
              )}
            </div>
            <button type="button" onClick={() => setSelected(null)} aria-label="Close inspector"
              className="text-on-surface-variant hover:text-on-surface">
              <span aria-hidden="true" className="material-symbols-outlined text-lg">close</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3 text-xs">
            <dl className="space-y-2 font-mono">
              {selected.groupId && (
                <div className="flex justify-between"><dt className="text-outline">Consumer Group</dt><dd className="text-on-surface">{selected.groupId}</dd></div>
              )}
              {selected.consumerState && (
                <div className="flex justify-between"><dt className="text-outline">State</dt><dd className="text-warning">{selected.consumerState}</dd></div>
              )}
              {selected.producerRateMsgPerSec !== undefined && (
                <div className="flex justify-between"><dt className="text-outline">Ingestion</dt><dd className="text-primary">{formatRate(selected.producerRateMsgPerSec)}</dd></div>
              )}
              {selected.consumeRateMsgPerSec !== undefined && (
                <div className="flex justify-between"><dt className="text-outline">Consumption</dt><dd className="text-success">{formatRate(selected.consumeRateMsgPerSec)}</dd></div>
              )}
              {selected.lagOffsets !== undefined && (
                <div className="flex justify-between"><dt className="text-outline">Lag</dt><dd className="text-on-surface">{selected.lagOffsets.toLocaleString()} offsets</dd></div>
              )}
              {selected.isrCount !== undefined && selected.replicaCount !== undefined && (
                <div className="flex justify-between">
                  <dt className="text-outline">ISR / Replicas</dt>
                  <dd className={selected.isrCount < selected.replicaCount ? 'text-warning' : 'text-success'}>
                    {selected.isrCount} / {selected.replicaCount}
                  </dd>
                </div>
              )}
              {selected.cleanupPolicy && (
                <div className="flex justify-between"><dt className="text-outline">Cleanup policy</dt><dd className="text-on-surface">{selected.cleanupPolicy}</dd></div>
              )}
              {selected.dlqRateMsgPerSec !== undefined && selected.dlqRateMsgPerSec > 0 && (
                <div className="flex justify-between"><dt className="text-outline">DLQ rate</dt><dd className="text-error">{formatRate(selected.dlqRateMsgPerSec)}</dd></div>
              )}
            </dl>

            <div className="pt-3 border-t border-outline-variant/40 flex flex-col gap-2">
              {view !== 'aqueduct' && (
                <Button size="sm" variant="primary" icon="water" onClick={() => drillDownToAqueduct(selected.topic)}>
                  Inspect in Aqueduct
                </Button>
              )}
              <Link
                to={`/topic/${encodeURIComponent(selected.kind === 'dlq' && selected.dlqTopic ? selected.dlqTopic : selected.topic)}`}
                className="inline-flex items-center gap-1.5 text-primary hover:underline"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[15px]">open_in_new</span>
                Open in Topic Explorer
              </Link>
              {selected.kind === 'dlq' && (
                <Link to="/dead-letter" className="inline-flex items-center gap-1.5 text-error hover:underline">
                  <span aria-hidden="true" className="material-symbols-outlined text-[15px]">report</span>
                  Open Dead Letter monitor
                </Link>
              )}
              {selected.kind === 'consumer' && (
                <Link to="/cluster" className="inline-flex items-center gap-1.5 text-primary hover:underline">
                  <span aria-hidden="true" className="material-symbols-outlined text-[15px]">hub</span>
                  Inspect consumer groups in Cluster
                </Link>
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};

export default FlowStudio;
