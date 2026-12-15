// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Badge, Button, GlassPopover } from '../components/ui';
import { copyText } from '../clipboard';
import {
  ChromaticLegend,
  FlowDataTable,
  HotspotsPopover,
  MiniSparkline,
  ShortcutsHelpPopover,
  TimeScrubberBar,
} from '../components/flow/FlowStudioOverlays';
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
  buildFlowSnapshotJson,
  buildFlowStudioQuery,
  detectFlowHotspots,
  flattenTelemetryRows,
  formatRate,
  historyUpTo,
  rankTopologyByActivity,
  readFlowStudioQuery,
  refreshSelectedEntity,
  summarizeClusterTick,
} from '../visualizers/visualizerLogic';
import { FlowTelemetryClient, type StreamStatus } from '../visualizers/telemetryClient';
import { isWebGL2Available } from '../visualizers/webglSupport';
import { AqueductRenderer } from '../visualizers/aqueduct/AqueductRenderer';
import { ThermalTopographyRenderer } from '../visualizers/topography/ThermalTopographyRenderer';
import { Topography2DFallback } from '../visualizers/topography/Topography2DFallback';
import { TemporalLoomRenderer } from '../visualizers/loom/TemporalLoomRenderer';

/** How many ticks the replay scrubber keeps (two minutes at the default 1 s poll). */
const REPLAY_TICKS = 120;
/** Topics Aqueduct and Loom draw at once; the topic filter accepts the same number. */
const MAX_SCENE_TOPICS = 6;
/** How long a topic ranking holds before the scene may be rebuilt around a new one. */
const RANK_HOLD_MS = 30_000;
/** No tick for this long while live: the stream is stale. Three default poll intervals and some. */
const STALE_AFTER_MS = 5_000;
/** Below this frame rate the HUD shows it; above, it is noise. */
const LOW_FPS = 30;
/** Hotspots the popover lists; the pill counts all of them. */
const HOTSPOTS_LISTED = 12;

const VIEW_META: Record<VisualizerKind, { label: string; short: string; icon: string; subtitle: string }> = {
  aqueduct: {
    label: 'Bioluminescent Aqueduct',
    short: 'Aqueduct',
    icon: 'water',
    subtitle: 'Per-partition flow, backpressure and DLQ spillways',
  },
  topography: {
    label: 'Thermal Topography',
    short: 'Topography',
    icon: 'terrain',
    subtitle: 'Every partition over time (joy plot)',
  },
  loom: {
    label: 'Temporal Loom',
    short: 'Loom',
    icon: 'waves',
    subtitle: 'Ordering, lag vibration, rebalancing and compaction',
  },
};

function createRenderer(view: VisualizerKind, webgl2: boolean): IKafkaVisualizerRenderer {
  if (!webgl2) return new Topography2DFallback();
  if (view === 'topography') return new ThermalTopographyRenderer();
  if (view === 'loom') return new TemporalLoomRenderer();
  return new AqueductRenderer();
}

/** What the scene is built from: topics, their partition counts and their DLQs, in no order. */
function topologyShape(topology: FlowTopology): string {
  return topology.topics
    .map(t => `${t.name}:${t.partitions.length}:${t.dlqTopic ?? ''}`)
    .sort()
    .join('|');
}

const FlowStudio: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const initial = useMemo(() => readFlowStudioQuery(location.search), [location.search]);

  const prefersReducedMotion = useMemo(
    () => typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const [view, setView] = useState<VisualizerKind>(initial.view);
  const [selectedTopics, setSelectedTopics] = useState<string[]>(initial.topics);
  const [mockMode, setMockMode] = useState<boolean>(initial.mock);
  const [paused, setPaused] = useState(prefersReducedMotion);
  const [performanceMode, setPerformanceMode] = useState(prefersReducedMotion);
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
  const [tickRing, setTickRing] = useState<FlowTelemetryTick[]>([]);
  const [fps, setFps] = useState<number>(60);
  const [selected, setSelected] = useState<SelectedEntity | null>(null);
  const [hovered, setHovered] = useState<HoveredEntity | null>(null);
  const [openMenu, setOpenMenu] = useState<'none' | 'topics' | 'display' | 'hotspots' | 'help' | 'snapshot'>('none');
  const [wallboard, setWallboard] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [webglLost, setWebglLost] = useState(false);
  const [legendCollapsed, setLegendCollapsed] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const [lastTickAt, setLastTickAt] = useState<number | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [topicSearch, setTopicSearch] = useState('');

  const webgl2 = useMemo(() => isWebGL2Available(), []);
  const effectiveWebgl2 = webgl2 && !webglLost;
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<IKafkaVisualizerRenderer | null>(null);
  const historyRef = useRef<CompactTopographyTick[]>([]);
  const topologyRef = useRef<FlowTopology | null>(null);
  // Every tick received, paused or not. `tickRing` is what the scrubber shows and stays frozen
  // while paused: an absolute index into a ring that kept sliding moved the replayed instant
  // forward one tick per second under a cursor that had not moved.
  const liveRingRef = useRef<FlowTelemetryTick[]>([]);
  const pausedRef = useRef(paused);
  useEffect(() => { pausedRef.current = paused; }, [paused]);
  // The topology as the scene receives it: ranked by activity when no topic is chosen. The
  // ranking holds for RANK_HOLD_MS so a scene is not rebuilt every time two topics trade places.
  const rankedAtRef = useRef(0);
  const selectedTopicsRef = useRef(selectedTopics);
  useEffect(() => { selectedTopicsRef.current = selectedTopics; }, [selectedTopics]);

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

  /** Leaves replay: the scene, the HUD and the scrubber jump to what arrived while paused. */
  const catchUpToLive = useCallback(() => {
    const live = liveRingRef.current;
    setTickRing(live);
    const last = live[live.length - 1];
    if (last) {
      setLatestTick(last);
      rendererRef.current?.pushTelemetryTick(last);
    }
    if (historyRef.current.length > 0) rendererRef.current?.pushHistory?.(historyRef.current);
  }, []);

  const recenterCamera = useCallback(() => {
    rendererRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  const toggleWallboard = useCallback(() => {
    setWallboard(prev => {
      const next = !prev;
      if (next && rootRef.current?.requestFullscreen && !document.fullscreenElement) {
        rootRef.current.requestFullscreen().catch(() => { /* fallback to CSS wallboard */ });
      } else if (!next && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => { /* ignore */ });
      }
      return next;
    });
  }, []);

  // A menu takes the focus when it opens and gives it back to what opened it when it closes:
  // otherwise a keyboard user lands at the top of the page, and a screen reader is never told
  // the dialog appeared.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (openMenu === 'none') {
      const back = returnFocusRef.current;
      returnFocusRef.current = null;
      if (back && document.contains(back)) back.focus();
      return;
    }
    if (!returnFocusRef.current) returnFocusRef.current = document.activeElement as HTMLElement | null;
    const popover = rootRef.current?.querySelector('[data-flow-popover]');
    popover?.querySelector<HTMLElement>('input:not([disabled]), select, button, [tabindex]:not([tabindex="-1"])')?.focus();
  }, [openMenu]);

  // Sync wallboard state if the user exits native fullscreen via browser Esc
  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setWallboard(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Keyboard shortcuts: 1/2/3 switch view, Space pause, R recenter, F fullscreen, ? help, Esc close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // A control that already handled the key (a table row selecting itself) keeps it.
      if (e.defaultPrevented) return;
      // Space and Enter activate the focused control. Claiming Space here used to pause the
      // view instead, so no button, tab or row on this page could be activated from a keyboard.
      if ((e.key === ' ' || e.key === 'Enter') && target?.closest?.(
        'button, a[href], [role="tab"], [role="button"], [role="checkbox"], [tabindex]:not([tabindex="-1"]), summary',
      )) {
        return;
      }

      if (e.key === '1') { setView('aqueduct'); setSelected(null); }
      else if (e.key === '2') { setView('topography'); setSelected(null); }
      else if (e.key === '3') { setView('loom'); setSelected(null); }
      else if (e.key === ' ') {
        e.preventDefault();
        if (pausedRef.current) {
          setReplayIndex(null);
          setPaused(false);
          pausedRef.current = false;
          catchUpToLive();
        } else {
          pausedRef.current = true;
          setPaused(true);
        }
      }
      else if (e.key === 'r' || e.key === 'R') { recenterCamera(); }
      else if (e.key === 't' || e.key === 'T') { setTableOpen(o => !o); }
      else if (e.key === 'f' || e.key === 'F') { toggleWallboard(); }
      else if (e.key === '?') { setOpenMenu(m => (m === 'help' ? 'none' : 'help')); }
      else if (e.key === 'Escape') {
        setOpenMenu('none');
        setSelected(null);
        setTableOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [recenterCamera, toggleWallboard, catchUpToLive]);

  // Mount & hot-swap the active IKafkaVisualizerRenderer
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const renderer = createRenderer(view, effectiveWebgl2);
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
      maxTopics: MAX_SCENE_TOPICS,
    });
    renderer.onSelectEntity(entity => {
      setSelected(entity);
      if (view === 'topography' && entity?.aggregated) {
        setExpandedTopic(prev => (prev === entity.topic ? null : entity.topic));
      }
    });
    renderer.onHoverEntity?.(hover => setHovered(hover));
    renderer.onDrillDownTopic?.(drillDownToAqueduct);
    renderer.onFpsSample?.(sample => setFps(prev => (Math.abs(prev - sample) >= 2 ? sample : prev)));
    renderer.onContextLost?.(() => setWebglLost(true));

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
  }, [view, effectiveWebgl2, drillDownToAqueduct]);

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
      selectedTopic: selected?.topic ?? null,
      selectedPartitionId: selected?.partitionId ?? null,
    });
  }, [performanceMode, paused, cameraMode, topographySort, topographyAggregate, expandedTopic, scaleMode, focusRebalance, selected]);

  // Manage shared SSE telemetry stream
  const topicsKey = selectedTopics.join(',');
  useEffect(() => {
    const client = new FlowTelemetryClient(mockMode, selectedTopics, {
      onStatus: (next, err) => {
        setStatus(next);
        setStreamError(err ?? null);
      },
      onTopology: topo => {
        setTopology(topo);
        // A periodic re-read that changed nothing must not rebuild the scene (and reset its
        // particles and its camera); only a new topic, partition or DLQ does.
        const previous = topologyRef.current;
        if (previous && topologyShape(previous) === topologyShape(topo)) return;
        topologyRef.current = topo;
        rankedAtRef.current = 0;
        rendererRef.current?.updateTopology(topo);
      },
      onHistory: history => {
        historyRef.current = history;
        rendererRef.current?.pushHistory?.(history);
      },
      onTick: (tick, compact) => {
        liveRingRef.current = [...liveRingRef.current.slice(-(REPLAY_TICKS - 1)), tick];
        historyRef.current = [...historyRef.current.slice(-(REPLAY_TICKS - 1)), compact];
        // While paused the scene shows the replayed instant: a live tick would overwrite it.
        if (pausedRef.current) return;
        const topo = topologyRef.current;
        if (topo && selectedTopicsRef.current.length === 0 && tick.timestamp - rankedAtRef.current >= RANK_HOLD_MS) {
          rankedAtRef.current = tick.timestamp;
          const ranked = rankTopologyByActivity(topo, tick);
          const shownBefore = topo.topics.slice(0, MAX_SCENE_TOPICS).map(t => t.name).join('\n');
          const shownAfter = ranked.topics.slice(0, MAX_SCENE_TOPICS).map(t => t.name).join('\n');
          topologyRef.current = ranked;
          if (shownAfter !== shownBefore) rendererRef.current?.updateTopology(ranked);
        }
        setLatestTick(tick);
        setLastTickAt(Date.now());
        setTickRing(liveRingRef.current);
        rendererRef.current?.pushTelemetryTick(tick, compact);
      },
    });
    client.start();
    return () => client.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mockMode, topicsKey]);

  const displayTick = useMemo(
    () => (replayIndex !== null ? (tickRing[replayIndex] ?? latestTick) : latestTick),
    [replayIndex, tickRing, latestTick],
  );
  const summary = useMemo(() => summarizeClusterTick(displayTick), [displayTick]);
  const hotspots = useMemo(() => detectFlowHotspots(displayTick), [displayTick]);
  const tableRows = useMemo(() => (tableOpen ? flattenTelemetryRows(displayTick) : []), [tableOpen, displayTick]);
  const criticalCount = useMemo(() => hotspots.filter(h => h.severity === 'critical').length, [hotspots]);
  // The topics past the partition cap or outside the filter are choosable too: listing only the
  // topology's own topics meant a topic past the cap, or any topic once a filter was set, could
  // not be added from this menu.
  const availableTopics = useMemo(
    () => [...(topology?.topics ?? []).map(t => t.name), ...(topology?.omittedTopics ?? [])],
    [topology],
  );
  const coverage = displayTick?.coverage;
  const groupsUnknown = coverage?.groupsMeasured === false;
  const groupsPartial = !!coverage && coverage.groupsMeasured && coverage.groupsRead < coverage.groupsEligible;
  const cappedTopics = selectedTopics.length === 0 ? (topology?.omittedTopics?.length ?? 0) : 0;

  // A live stream that stopped delivering is not live: a failed poll sends nothing, and the scene
  // used to sit on its last tick under a green dot. Checked once a second while the stream is live.
  useEffect(() => {
    if (status !== 'live' || paused) return undefined;
    const id = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [status, paused]);
  const staleSeconds = !paused && status === 'live' && lastTickAt !== null && clock - lastTickAt > STALE_AFTER_MS
    ? Math.round((clock - lastTickAt) / 1000)
    : null;
  const liveSelected = useMemo(() => refreshSelectedEntity(selected, displayTick), [selected, displayTick]);
  const isSilentCluster = !mockMode
    && status === 'live'
    && !streamError
    && displayTick !== null
    && displayTick.coverage?.ratesMeasured !== false
    && (displayTick.topics.length === 0 || displayTick.cluster.throughputMsgPerSec <= 0);

  const selectedSeries = useMemo(() => {
    if (!selected) return { rates: [] as number[], lags: [] as number[] };
    const end = replayIndex !== null ? replayIndex + 1 : tickRing.length;
    const windowTicks = tickRing.slice(Math.max(0, end - 30), end);
    const rates: number[] = [];
    const lags: number[] = [];
    for (const tick of windowTicks) {
      const topic = tick.topics.find(t => t.name === selected.topic);
      if (!topic) continue;
      if (selected.partitionId !== undefined) {
        const part = topic.partitions.find(p => p.id === selected.partitionId);
        if (!part) continue;
        rates.push(part.producerRateMsgPerSec);
        lags.push(part.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0));
      } else {
        let sumRate = 0;
        let maxLag = 0;
        for (const part of topic.partitions) {
          sumRate += part.producerRateMsgPerSec;
          maxLag = Math.max(maxLag, part.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0));
        }
        rates.push(sumRate);
        lags.push(maxLag);
      }
    }
    return { rates, lags };
  }, [selected, tickRing, replayIndex]);

  const handleScrub = useCallback((index: number) => {
    const clamped = Math.max(0, Math.min(tickRing.length - 1, index));
    pausedRef.current = true;
    setPaused(true);
    setReplayIndex(clamped);
    const targetTick = tickRing[clamped];
    if (targetTick) {
      rendererRef.current?.pushTelemetryTick(targetTick);
    }
    if (targetTick && historyRef.current.length > 0) {
      // Matched by time, not by distance from the end: the history keeps growing while paused.
      rendererRef.current?.pushHistory?.(historyUpTo(historyRef.current, targetTick.timestamp));
    }
  }, [tickRing]);

  const handleReturnLive = useCallback(() => {
    setReplayIndex(null);
    setPaused(false);
    pausedRef.current = false;
    catchUpToLive();
  }, [catchUpToLive]);

  const triggerDownload = (filename: string, href: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleExportPng = () => {
    const dataUrl = rendererRef.current?.captureDataUrl?.();
    if (!dataUrl) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    triggerDownload(`flow-studio-${view}-${stamp}.png`, dataUrl);
    setOpenMenu('none');
  };

  const handleExportJson = () => {
    const snapshot = buildFlowSnapshotJson(view, topology, displayTick, hotspots);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    triggerDownload(`flow-studio-${view}-${stamp}.json`, url);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setOpenMenu('none');
  };

  const toggleTopic = (name: string) => {
    setSelectedTopics(prev => (prev.includes(name) ? prev.filter(t => t !== name) : [...prev, name].slice(0, MAX_SCENE_TOPICS)));
  };

  const handleCopyShareLink = async () => {
    await copyText(window.location.href);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  return (
    <div
      ref={rootRef}
      style={wallboard ? undefined : { position: 'absolute', inset: 0, display: 'flex', overflow: 'hidden' }}
      // The canvas is dark whatever the app theme, so the HUD above it takes the dark tokens:
      // in the light theme its outline buttons drew rgb(28,41,58) on #050810, about 1.4:1.
      className={`kse-force-dark ${wallboard ? 'fixed inset-0 z-50 flex overflow-hidden bg-[#050810]' : 'bg-[#050810]'}`}
    >
      {/* Main 3D / 2D Canvas */}
      <main className="flex-1 relative overflow-hidden">
        <div
          ref={canvasHostRef}
          onPointerDown={() => setOpenMenu('none')}
          className="w-full h-full"
          // A canvas says nothing to a screen reader: this names what it shows and where the
          // same figures can be read. An aria-label on a role-less div is ignored altogether.
          role="img"
          aria-label={`${VIEW_META[view].label}: ${summary.throughput}, ${hotspots.length} hotspot${hotspots.length === 1 ? '' : 's'}. Press T for the table of every partition.`}
        />

        {/* Top floating HUD bar */}
        <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
          {/* View switcher */}
          <div role="tablist" aria-label="Visualization mode"
            onKeyDown={e => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              const kinds = Object.keys(VIEW_META) as VisualizerKind[];
              const next = kinds[(kinds.indexOf(view) + (e.key === 'ArrowRight' ? 1 : kinds.length - 1)) % kinds.length];
              setView(next);
              setSelected(null);
              (e.currentTarget.querySelector(`[data-view="${next}"]`) as HTMLElement | null)?.focus();
            }}
            className="pointer-events-auto inline-flex items-center bg-surface-container/90 backdrop-blur-md border border-outline-variant/70 rounded-full p-0.5 shadow-xl">
            {(Object.keys(VIEW_META) as VisualizerKind[]).map(kind => {
              const active = view === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  data-view={kind}
                  aria-label={VIEW_META[kind].label}
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  title={VIEW_META[kind].subtitle}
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
                  <span className="hidden md:inline">{VIEW_META[kind].label}</span>
                  <span className="md:hidden">{VIEW_META[kind].short}</span>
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
            <span className="text-on-surface-variant tabular-nums">{summary.partitions ?? '—'} partitions</span>
            {view !== 'topography' && availableTopics.length > MAX_SCENE_TOPICS && (
              <>
                <span className="text-outline">·</span>
                <span
                  className="text-on-surface-variant tabular-nums"
                  title={selectedTopics.length > 0
                    ? 'Topics chosen in the filter'
                    : 'The most active topics are drawn; choose others with Topics'}
                >
                  {Math.min(MAX_SCENE_TOPICS, selectedTopics.length || MAX_SCENE_TOPICS)}/{availableTopics.length} topics
                </span>
              </>
            )}
            {/* A debugging figure: shown only when it is a problem worth knowing about. */}
            {fps < LOW_FPS && (
              <>
                <span className="text-outline">·</span>
                <span className="text-warning font-mono tabular-nums" title="Low frame rate: Display › Perf Mode turns the bloom off">{fps} FPS</span>
              </>
            )}
            {summary.rebalancing && <Badge tone="warning">Rebalancing</Badge>}
            {webglLost ? (
              <Badge tone="warning">WebGL lost · 2D Fallback</Badge>
            ) : !effectiveWebgl2 && (
              <Badge tone="neutral">2D Fallback</Badge>
            )}
            {mockMode && <Badge tone="primary">Demo</Badge>}
            {staleSeconds !== null && (
              <span title="No tick received recently: the scene shows the last one">
                <Badge tone="warning">{`Stale · ${staleSeconds}s`}</Badge>
              </span>
            )}
            {groupsUnknown && (
              <span title={coverage?.groupsProblem ?? 'Consumer groups could not be read'}>
                <Badge tone="warning">Lag unknown</Badge>
              </span>
            )}
            {groupsPartial && coverage && (
              <span title="Only the first groups were read; a lagging group past them does not appear">
                <Badge tone="warning">{`Groups ${coverage.groupsRead}/${coverage.groupsEligible}`}</Badge>
              </span>
            )}
            {cappedTopics > 0 && (
              <span title="Past explorer.flow-telemetry-max-partitions: choose them with Topics">
                <Badge tone="neutral">{`+${cappedTopics} topics not collected`}</Badge>
              </span>
            )}
          </div>

          {/* Clickable Hotspots pill */}
          <button
            type="button"
            onClick={() => setOpenMenu(m => (m === 'hotspots' ? 'none' : 'hotspots'))}
            aria-expanded={openMenu === 'hotspots'}
            className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium backdrop-blur-md transition-colors ${
              criticalCount > 0
                ? 'bg-error/15 border-error/60 text-error hover:bg-error/25'
                : hotspots.length > 0 || groupsUnknown
                  ? 'bg-warning/15 border-warning/60 text-warning hover:bg-warning/25'
                  : 'bg-surface-container/85 border-outline-variant/60 text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[15px]">
              {hotspots.length > 0 || groupsUnknown ? 'warning' : 'verified'}
            </span>
            <span>
              {hotspots.length > 0
                ? `${hotspots.length} hotspot${hotspots.length > 1 ? 's' : ''}`
                // No lag read is not no lag: "healthy" would be a claim about what was not measured.
                : groupsUnknown ? 'Lag unknown' : displayTick ? 'Healthy' : '—'}
            </span>
          </button>

          {/* Playback & Mode controls */}
          <div className="pointer-events-auto ml-auto flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" icon={paused ? 'play_arrow' : 'pause'}
              onClick={() => {
                if (paused) handleReturnLive();
                else { pausedRef.current = true; setPaused(true); }
              }}
              aria-label={paused ? 'Resume' : 'Pause'}>
              <span className="hidden sm:inline">{paused ? 'Resume' : 'Pause'}</span>
            </Button>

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

            <Button size="sm" variant={openMenu === 'topics' ? 'primary' : 'outline'} icon="filter_list"
              aria-expanded={openMenu === 'topics'}
              aria-label={`Topics${selectedTopics.length > 0 ? ` (${selectedTopics.length})` : ''}`}
              onClick={() => setOpenMenu(m => (m === 'topics' ? 'none' : 'topics'))}>
              <span className="hidden sm:inline">Topics {selectedTopics.length > 0 ? `(${selectedTopics.length})` : ''}</span>
            </Button>

            <Button size="sm" variant={openMenu === 'display' ? 'primary' : 'outline'} icon="tune"
              aria-expanded={openMenu === 'display'}
              aria-label="Display"
              onClick={() => setOpenMenu(m => (m === 'display' ? 'none' : 'display'))}>
              <span className="hidden sm:inline">Display</span>
            </Button>

            <Button size="sm" variant={tableOpen ? 'primary' : 'outline'} icon="table_rows"
              title="Toggle live telemetry table (T)"
              aria-label="Table"
              aria-pressed={tableOpen}
              onClick={() => setTableOpen(o => !o)}>
              <span className="hidden sm:inline">Table</span>
            </Button>

            <Button size="sm" variant={openMenu === 'snapshot' ? 'primary' : 'outline'} icon="photo_camera"
              title="Export 3D PNG or allowlisted JSON snapshot (no payloads)"
              aria-label="Export snapshot"
              onClick={() => setOpenMenu(m => (m === 'snapshot' ? 'none' : 'snapshot'))}
            />

            <Button size="sm" variant={wallboard ? 'primary' : 'outline'}
              icon={wallboard ? 'fullscreen_exit' : 'fullscreen'}
              title="Toggle fullscreen wallboard mode (F)"
              aria-label="Toggle fullscreen"
              onClick={toggleWallboard}
            />

            <Link
              to="/strata"
              title="Open Kafka Strata 3D"
              aria-label="Open Strata 3D"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-outline-variant bg-surface-container/90 text-xs font-medium text-on-surface hover:border-primary/60 hover:text-primary transition-colors"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[15px]">view_in_ar</span>
              <span className="hidden lg:inline">Strata 3D</span>
            </Link>

            <Button size="sm" variant={openMenu === 'help' ? 'primary' : 'outline'}
              icon="help"
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              onClick={() => setOpenMenu(m => (m === 'help' ? 'none' : 'help'))}
            />
          </div>
        </div>

        {/* Hotspots popover */}
        {openMenu === 'hotspots' && (
          <HotspotsPopover
            hotspots={hotspots.slice(0, HOTSPOTS_LISTED)}
            total={hotspots.length}
            onSelect={entity => setSelected(entity)}
            onIsolate={topic => setSelectedTopics([topic])}
            onClose={() => setOpenMenu('none')}
          />
        )}

        {/* Topic filter popover */}
        {openMenu === 'topics' && (
          <div role="dialog" aria-label="Filter topics" data-flow-popover
            className="absolute top-16 right-3 z-30 w-72 max-w-[calc(100vw-1.5rem)] max-h-80 overflow-y-auto custom-scrollbar bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-xl shadow-2xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                Filter topics (max {MAX_SCENE_TOPICS})
              </span>
              {selectedTopics.length > 0 && (
                <button type="button" onClick={() => setSelectedTopics([])}
                  className="text-[11px] text-primary hover:underline">
                  Reset (most active)
                </button>
              )}
            </div>
            {availableTopics.length > 8 && (
              <input
                type="search"
                aria-label="Search topics"
                placeholder="Search topics…"
                value={topicSearch}
                onChange={e => setTopicSearch(e.target.value)}
                className="kse-input h-8 w-full px-2 rounded-md border border-outline-variant bg-background-dark text-xs text-on-surface"
              />
            )}
            {selectedTopics.length >= MAX_SCENE_TOPICS && (
              <p role="status" className="text-[11px] text-warning">
                {MAX_SCENE_TOPICS} topics chosen, the most a scene draws: untick one to choose another.
              </p>
            )}
            {availableTopics.length === 0 ? (
              <p className="text-xs text-outline">No topics reported yet. Try Simulator mode.</p>
            ) : (
              <div className="space-y-1">
                {availableTopics.filter(name => name.toLowerCase().includes(topicSearch.trim().toLowerCase())).map(name => {
                  const checked = selectedTopics.includes(name);
                  return (
                    <label key={name} className="flex items-center gap-2 text-xs font-mono text-on-surface-variant hover:text-on-surface cursor-pointer">
                      <input type="checkbox" checked={checked} onChange={() => toggleTopic(name)}
                        disabled={!checked && selectedTopics.length >= MAX_SCENE_TOPICS} />
                      <span className="truncate">{name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Display settings popover (Camera, Grouping, Perf Mode, Simulator) */}
        {openMenu === 'display' && (
          <div
            role="dialog"
            data-flow-popover
            aria-label="Display settings"
            className="absolute top-16 right-3 z-30 w-72 bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-xl shadow-2xl p-3 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                Display &amp; source
              </span>
              <button type="button" onClick={() => setOpenMenu('none')} aria-label="Close display settings"
                className="text-on-surface-variant hover:text-on-surface">
                <span aria-hidden="true" className="material-symbols-outlined text-base">close</span>
              </button>
            </div>

            {effectiveWebgl2 && (
              <div className="space-y-1">
                <label htmlFor="flow-camera-preset" className="text-[11px] text-on-surface-variant">Camera preset</label>
                <div className="flex items-center gap-1.5">
                  <select
                    id="flow-camera-preset"
                    aria-label="Camera preset"
                    value={cameraMode}
                    onChange={e => setCameraMode(e.target.value as CameraMode)}
                    className="kse-input kse-select h-8 flex-1 px-2 rounded-md border border-outline-variant bg-background-dark text-xs text-on-surface"
                  >
                    <option value="ISOMETRIC">Isometric</option>
                    <option value="FREE">Perspective</option>
                    <option value="TOP_DOWN">Top-Down</option>
                  </select>
                  <Button size="sm" variant="outline" onClick={recenterCamera} title="Recenter camera (R)">
                    Reset
                  </Button>
                </div>
              </div>
            )}

            {view === 'topography' && (
              <div className="space-y-1">
                <label htmlFor="flow-ridge-group" className="text-[11px] text-on-surface-variant">Ridge grouping</label>
                <select
                  id="flow-ridge-group"
                  aria-label="Ridge grouping"
                  value={topographyAggregate}
                  onChange={e => {
                    setTopographyAggregate(e.target.value as TopographyAggregateMode);
                    setExpandedTopic(null);
                  }}
                  className="kse-input kse-select h-8 w-full px-2 rounded-md border border-outline-variant bg-background-dark text-xs text-on-surface"
                >
                  <option value="auto">Auto (&gt;256 partitions)</option>
                  <option value="topic">Group by topic</option>
                  <option value="partition">All partitions</option>
                </select>
              </div>
            )}

            <div className="pt-2 border-t border-outline-variant/40 flex flex-col gap-2">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-on-surface-variant">Perf Mode (no Bloom)</span>
                <input type="checkbox" checked={performanceMode} onChange={() => setPerformanceMode(p => !p)} />
              </label>
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-on-surface-variant">Simulator mode (demo)</span>
                <input type="checkbox" checked={mockMode} onChange={() => setMockMode(m => !m)} />
              </label>
            </div>
          </div>
        )}

        {/* Snapshot export popover */}
        {openMenu === 'snapshot' && (
          <div
            role="dialog"
            data-flow-popover
            aria-label="Export snapshot"
            className="absolute top-16 right-3 z-30 w-64 bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-xl shadow-2xl p-3 space-y-2 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                Export Snapshot
              </span>
              <button type="button" onClick={() => setOpenMenu('none')} aria-label="Close snapshot menu"
                className="text-on-surface-variant hover:text-on-surface">
                <span aria-hidden="true" className="material-symbols-outlined text-base">close</span>
              </button>
            </div>
            <p className="text-[11px] text-on-surface-variant">
              Captures the current view, or a JSON of the figures shown (no Kafka keys or payloads).
            </p>
            <div className="flex flex-col gap-1.5 pt-1">
              <Button size="sm" variant="outline" icon="image" onClick={handleExportPng}>
                Export PNG (3D canvas)
              </Button>
              <Button size="sm" variant="outline" icon="data_object" onClick={handleExportJson}>
                Export JSON (KPIs &amp; hotspots)
              </Button>
            </div>
          </div>
        )}

        {/* Keyboard shortcuts popover */}
        {openMenu === 'help' && <ShortcutsHelpPopover onClose={() => setOpenMenu('none')} />}

        {/* Error notice */}
        {streamError && !mockMode && (
          <div role="alert" className="absolute bottom-24 sm:bottom-4 left-1/2 -translate-x-1/2 z-20 w-max max-w-[calc(100vw-2rem)] sm:max-w-md bg-error/15 border border-error/40 text-error px-3 py-2 rounded-lg text-xs flex items-center gap-2">
            <span aria-hidden="true" className="material-symbols-outlined text-base">error</span>
            <span>{streamError}</span>
            <button type="button" onClick={() => setMockMode(true)} className="ml-auto underline font-semibold">
              Try Simulator
            </button>
          </div>
        )}

        {/* Silent / empty real cluster guidance */}
        {isSilentCluster && (
          <div
            role="status"
            className="absolute bottom-24 sm:bottom-4 left-1/2 -translate-x-1/2 z-20 w-max max-w-[calc(100vw-2rem)] sm:max-w-sm bg-surface-container/90 backdrop-blur-md border border-outline-variant/60 text-on-surface-variant px-3.5 py-2 rounded-xl text-xs flex flex-wrap items-center gap-2 shadow-lg"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-base text-primary">info</span>
            <span>Connected: 0 msg/s observed.</span>
            {selectedTopics.length > 0 && (
              <button type="button" onClick={() => setSelectedTopics([])} className="text-primary underline font-medium">
                Reset filter
              </button>
            )}
            <button type="button" onClick={() => setMockMode(true)} className="text-primary underline font-medium">
              Try Simulator
            </button>
          </div>
        )}

        {/* Context-aware chromatic legend at bottom-left */}
        {!tableOpen && (
          <ChromaticLegend
            view={view}
            collapsed={legendCollapsed}
            onToggle={() => setLegendCollapsed(c => !c)}
          />
        )}

        {/* Time-Scrubber Replay Bar when paused with >= 2 buffered ticks */}
        {paused && !tableOpen && (
          <TimeScrubberBar
            ticks={tickRing}
            replayIndex={replayIndex}
            onScrub={handleScrub}
            onReturnLive={handleReturnLive}
          />
        )}

        {/* Synchronous accessible data table overlay */}
        {tableOpen && (
          <FlowDataTable
            rows={tableRows}
            selectedKey={liveSelected && liveSelected.partitionId !== undefined ? `${liveSelected.topic}:${liveSelected.partitionId}` : null}
            onSelect={entity => setSelected(entity)}
            onClose={() => setTableOpen(false)}
          />
        )}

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

      {/* Right Inspector Drawer (responsive overlay on mobile, docked on sm+) */}
      {liveSelected && (
        <aside className="fixed inset-y-0 right-0 sm:static w-80 max-w-[90vw] shrink-0 border-l border-outline-variant/60 bg-background-dark flex flex-col z-30 sm:z-20 shadow-2xl sm:shadow-none">
          <div className="p-4 border-b border-outline-variant/60 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Badge tone={liveSelected.kind === 'dlq' ? 'error' : liveSelected.kind === 'consumer' ? 'warning' : 'primary'}>
                {liveSelected.kind}
              </Badge>
              <h2 className="mt-1.5 text-sm font-bold font-mono text-on-surface break-all">
                {liveSelected.kind === 'dlq' && liveSelected.dlqTopic ? liveSelected.dlqTopic : liveSelected.topic}
              </h2>
              {liveSelected.aggregated ? (
                <p className="text-[11px] text-warning font-mono">Aggregated topic ridge (click to toggle partitions)</p>
              ) : liveSelected.partitionId !== undefined && (
                <p className="text-[11px] text-on-surface-variant font-mono">Partition #{liveSelected.partitionId}</p>
              )}
            </div>
            <button type="button" onClick={() => setSelected(null)} aria-label="Close inspector"
              className="text-on-surface-variant hover:text-on-surface">
              <span aria-hidden="true" className="material-symbols-outlined text-lg">close</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3 text-xs">
            {/* Rolling real-time mini-sparklines */}
            <div className="space-y-2">
              <MiniSparkline
                label="Ingestion (30 ticks)"
                values={selectedSeries.rates}
                stroke="#00f0ff"
                currentText={liveSelected.producerRateMsgPerSec !== undefined ? formatRate(liveSelected.producerRateMsgPerSec) : '—'}
              />
              <MiniSparkline
                label="Consumer lag (30 ticks)"
                values={selectedSeries.lags}
                stroke="#ff9900"
                currentText={liveSelected.lagOffsets !== undefined ? `${liveSelected.lagOffsets.toLocaleString()} offsets` : '—'}
              />
            </div>

            <dl className="space-y-2 font-mono">
              {liveSelected.groupId && (
                <div className="flex justify-between"><dt className="text-outline">Consumer Group</dt><dd className="text-on-surface">{liveSelected.groupId}</dd></div>
              )}
              {liveSelected.consumerState && (
                <div className="flex justify-between"><dt className="text-outline">State</dt><dd className="text-warning">{liveSelected.consumerState}</dd></div>
              )}
              {liveSelected.producerRateMsgPerSec !== undefined && (
                <div className="flex justify-between"><dt className="text-outline">Ingestion</dt><dd className="text-primary">{formatRate(liveSelected.producerRateMsgPerSec)}</dd></div>
              )}
              {liveSelected.consumeRateMsgPerSec !== undefined && (
                <div className="flex justify-between"><dt className="text-outline">Consumption</dt><dd className="text-success">{formatRate(liveSelected.consumeRateMsgPerSec)}</dd></div>
              )}
              {liveSelected.lagOffsets !== undefined && (
                <div className="flex justify-between"><dt className="text-outline">Lag</dt><dd className="text-on-surface">{liveSelected.lagOffsets.toLocaleString()} offsets</dd></div>
              )}
              {liveSelected.isrCount !== undefined && liveSelected.replicaCount !== undefined && (
                <div className="flex justify-between">
                  <dt className="text-outline">ISR / Replicas</dt>
                  <dd className={liveSelected.isrCount < liveSelected.replicaCount ? 'text-warning' : 'text-success'}>
                    {liveSelected.isrCount} / {liveSelected.replicaCount}
                  </dd>
                </div>
              )}
              {liveSelected.cleanupPolicy && (
                <div className="flex justify-between"><dt className="text-outline">Cleanup policy</dt><dd className="text-on-surface">{liveSelected.cleanupPolicy}</dd></div>
              )}
              {liveSelected.dlqRateMsgPerSec !== undefined && liveSelected.dlqRateMsgPerSec > 0 && (
                <div className="flex justify-between"><dt className="text-outline">DLQ rate</dt><dd className="text-error">{formatRate(liveSelected.dlqRateMsgPerSec)}</dd></div>
              )}
            </dl>

            <div className="pt-3 border-t border-outline-variant/40 flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" icon="filter_center_focus" className="flex-1"
                  onClick={() => setSelectedTopics([liveSelected.topic])}>
                  Isolate topic
                </Button>
                <Button size="sm" variant="outline" icon={copiedLink ? 'check' : 'link'}
                  onClick={handleCopyShareLink}>
                  {copiedLink ? 'Copied' : 'Link'}
                </Button>
              </div>
              {view !== 'aqueduct' && (
                <Button size="sm" variant="primary" icon="water" onClick={() => drillDownToAqueduct(liveSelected.topic)}>
                  Inspect in Aqueduct
                </Button>
              )}
              <Link
                to={`/topic/${encodeURIComponent(liveSelected.kind === 'dlq' && liveSelected.dlqTopic ? liveSelected.dlqTopic : liveSelected.topic)}`}
                className="inline-flex items-center gap-1.5 text-primary hover:underline"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[15px]">open_in_new</span>
                Open in Topic Explorer
              </Link>
              {liveSelected.kind === 'dlq' && (
                <Link to="/dead-letter" className="inline-flex items-center gap-1.5 text-error hover:underline">
                  <span aria-hidden="true" className="material-symbols-outlined text-[15px]">report</span>
                  Open Dead Letter monitor
                </Link>
              )}
              {liveSelected.kind === 'consumer' && (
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
