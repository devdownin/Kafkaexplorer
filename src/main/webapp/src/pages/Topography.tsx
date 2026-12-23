// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Badge, Button, GlassPopover } from '../components/ui';
import { copyText } from '../clipboard';
import {
  RidgeLegend,
  FlowDataTable,
  HotspotsPopover,
  MiniSparkline,
  ShortcutsHelpPopover,
  TimeScrubberBar,
} from '../components/topography/TopographyOverlays';
import type {
  CameraMode,
  CompactTopographyTick,
  FlowTelemetryTick,
  FlowTopology,
  HoveredEntity,
  ITopographyRenderer,
  RidgeSummary,
  ScaleMode,
  SelectedEntity,
  TopographyAggregateMode,
  TopographyOptions,
  TopographySort,
} from '../visualizers/types';
import {
  buildFlowSnapshotJson,
  buildTopographyQuery,
  detectFlowHotspots,
  flattenTelemetryRows,
  formatRate,
  historyUpTo,
  mergeHistory,
  readTopographyQuery,
  refreshSelectedEntity,
  summarizeClusterTick,
  TOPOGRAPHY_AGGREGATE_THRESHOLD,
} from '../visualizers/visualizerLogic';
import { FlowTelemetryClient, type StreamStatus } from '../visualizers/telemetryClient';
import { isWebGL2Available } from '../visualizers/webglSupport';
import { RIDGE_COLUMNS, RIDGE_ROWS_MAX } from '../visualizers/topography/RidgeField';
import { RidgeRenderer } from '../visualizers/topography/RidgeRenderer';
import { Ridge2DFallback } from '../visualizers/topography/Ridge2DFallback';

/** How many ticks the replay scrubber keeps (two minutes at the default 1 s poll). */
const REPLAY_TICKS = RIDGE_COLUMNS;
/** Topics the filter accepts: as many as the page draws by default. */
const MAX_FILTER_TOPICS = 24;
/** No tick for this long while live: the stream is stale. Three default poll intervals and some. */
const STALE_AFTER_MS = 5_000;
/** Hotspots the popover lists; the pill counts all of them. */
const HOTSPOTS_LISTED = 12;

const Topography: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const initial = useMemo(() => readTopographyQuery(location.search), [location.search]);

  const prefersReducedMotion = useMemo(
    () => typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const [selectedTopics, setSelectedTopics] = useState<string[]>(initial.topics);
  const [mockMode, setMockMode] = useState<boolean>(initial.mock);
  const [paused, setPaused] = useState(prefersReducedMotion);
  const [cameraMode, setCameraMode] = useState<CameraMode>('FRONT');
  const [topographySort, setTopographySort] = useState<TopographySort>('topic');
  const [topographyAggregate, setTopographyAggregate] = useState<TopographyAggregateMode>('auto');
  const [expandedTopic, setExpandedTopic] = useState<string | null>(null);
  const [scaleMode, setScaleMode] = useState<ScaleMode>('linear');
  const [maxRidges, setMaxRidges] = useState(() => (window.innerWidth < 640 ? 12 : 24));
  const [topInset, setTopInset] = useState(56);
  const [ridges, setRidges] = useState<RidgeSummary | null>(null);

  const [status, setStatus] = useState<StreamStatus>('connecting');
  const [streamError, setStreamError] = useState<string | null>(null);
  const [topology, setTopology] = useState<FlowTopology | null>(null);
  const [latestTick, setLatestTick] = useState<FlowTelemetryTick | null>(null);
  const [tickRing, setTickRing] = useState<FlowTelemetryTick[]>([]);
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
  const rendererRef = useRef<ITopographyRenderer | null>(null);
  const historyRef = useRef<CompactTopographyTick[]>([]);
  // Every tick received, paused or not. `tickRing` is what the scrubber shows and stays frozen
  // while paused: an absolute index into a ring that kept sliding moved the replayed instant
  // forward one tick per second under a cursor that had not moved.
  const liveRingRef = useRef<FlowTelemetryTick[]>([]);
  const pausedRef = useRef(paused);
  useEffect(() => { pausedRef.current = paused; }, [paused]);
  // Sync URL query params so filters are shareable
  useEffect(() => {
    const nextSearch = buildTopographyQuery(selectedTopics, mockMode);
    if (nextSearch !== location.search) {
      navigate({ search: nextSearch }, { replace: true });
    }
  }, [selectedTopics, mockMode, location.search, navigate]);

  /** Shows a topic partition by partition among the others, or folds it back into one ridge. */
  const toggleTopicPartitions = useCallback((topic: string) => {
    setExpandedTopic(previous => (previous === topic ? null : topic));
  }, []);

  /** Leaves replay: the scene, the HUD and the scrubber jump to what arrived while paused. */
  const catchUpToLive = useCallback(() => {
    const live = liveRingRef.current;
    setTickRing(live);
    const last = live[live.length - 1];
    if (last) setLatestTick(last);
    if (historyRef.current.length > 0) rendererRef.current?.setHistory(historyRef.current);
  }, []);

  const recenterCamera = useCallback(() => rendererRef.current?.resetCamera(), []);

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

  // Keyboard shortcuts: Space pause, R recenter, F fullscreen, ? help, Esc close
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

      if (e.key === ' ') {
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

  const options = useMemo<TopographyOptions>(() => ({
    sort: topographySort,
    scaleMode,
    aggregate: topographyAggregate,
    expandedTopic,
    maxRidges,
    cameraMode,
    topInset,
    selectedTopic: selected?.topic ?? null,
    selectedPartitionId: selected?.partitionId ?? null,
  }), [topographySort, scaleMode, topographyAggregate, expandedTopic, maxRidges, cameraMode, topInset, selected]);
  const optionsRef = useRef(options);
  const hudRef = useRef<HTMLDivElement>(null);

  // Mount the scene, or its 2D fallback when WebGL2 is missing or its context was lost
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const renderer: ITopographyRenderer = effectiveWebgl2 ? new RidgeRenderer() : new Ridge2DFallback();
    rendererRef.current = renderer;
    renderer.mount(host);
    renderer.setOptions(optionsRef.current);
    renderer.onSelectEntity(setSelected);
    renderer.onHoverEntity(setHovered);
    renderer.onToggleTopic(toggleTopicPartitions);
    renderer.onRidges(setRidges);
    renderer.onContextLost?.(() => setWebglLost(true));
    if (historyRef.current.length > 0) renderer.setHistory(historyRef.current);

    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => renderer.resize(host.clientWidth, host.clientHeight))
      : null;
    observer?.observe(host);

    return () => {
      observer?.disconnect();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [effectiveWebgl2, toggleTopicPartitions]);

  // The controls wrap on a narrow window: the scene starts under them, however many rows they take
  useEffect(() => {
    const hud = hudRef.current;
    if (!hud || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setTopInset(hud.offsetTop + hud.offsetHeight));
    observer.observe(hud);
    return () => observer.disconnect();
  }, []);

  // Push option updates into the live renderer without recreating the WebGL context
  useEffect(() => {
    optionsRef.current = options;
    rendererRef.current?.setOptions(options);
  }, [options]);

  // Manage shared SSE telemetry stream
  const topicsKey = selectedTopics.join(',');
  useEffect(() => {
    const client = new FlowTelemetryClient(mockMode, selectedTopics, {
      onStatus: (next, err) => {
        setStatus(next);
        setStreamError(err ?? null);
      },
      onTopology: setTopology,
      onHistory: history => {
        historyRef.current = mergeHistory(history, historyRef.current).slice(-REPLAY_TICKS);
        if (!pausedRef.current || liveRingRef.current.length === 0) {
          rendererRef.current?.setHistory(historyRef.current);
        }
      },
      onTick: (tick, compact) => {
        liveRingRef.current = [...liveRingRef.current.slice(-(REPLAY_TICKS - 1)), tick];
        // A first sample has no rate, two being needed for one: it is not a column of zeros.
        // Nor is the tick the history already ends with, which the stream repeats on connection.
        const newest = historyRef.current[historyRef.current.length - 1]?.timestamp ?? -Infinity;
        const measured = tick.coverage?.ratesMeasured !== false && tick.timestamp > newest;
        if (measured) historyRef.current = [...historyRef.current.slice(-(REPLAY_TICKS - 1)), compact];
        // While paused the scene shows the replayed instant: a live tick would overwrite it.
        if (pausedRef.current) return;
        setLatestTick(tick);
        setLastTickAt(Date.now());
        setTickRing(liveRingRef.current);
        if (measured) rendererRef.current?.pushTick(compact);
      },
    });
    client.start();
    return () => {
      client.stop();
      // Another filter or source is another history: ridges of both on one axis would be a lie.
      historyRef.current = [];
      liveRingRef.current = [];
      rendererRef.current?.setHistory([]);
    };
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
    if (targetTick && historyRef.current.length > 0) {
      // Matched by time, not by distance from the end: the history keeps growing while paused.
      rendererRef.current?.setHistory(historyUpTo(historyRef.current, targetTick.timestamp));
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
    triggerDownload(`topography-${stamp}.png`, dataUrl);
    setOpenMenu('none');
  };

  const handleExportJson = () => {
    const snapshot = buildFlowSnapshotJson(topology, displayTick, hotspots);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    triggerDownload(`topography-${stamp}.json`, url);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setOpenMenu('none');
  };

  const toggleTopic = (name: string) => {
    setSelectedTopics(prev => (prev.includes(name) ? prev.filter(t => t !== name) : [...prev, name].slice(0, MAX_FILTER_TOPICS)));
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
      {/* The scene */}
      <main className="flex-1 relative overflow-hidden">
        <div
          ref={canvasHostRef}
          onPointerDown={() => setOpenMenu('none')}
          className="relative w-full h-full"
          // A canvas says nothing to a screen reader: this names what it shows and where the
          // same figures can be read. An aria-label on a role-less div is ignored altogether.
          role="img"
          aria-label={`Topography, throughput and lag over time: ${summary.throughput}, ${hotspots.length} hotspot${hotspots.length === 1 ? '' : 's'}. Press T for the table of every partition.`}
        />

        {/* Top floating HUD bar */}
        <div ref={hudRef} className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
          {/* Cluster KPI pill */}
          <div className="pointer-events-auto flex items-center gap-2.5 bg-surface-container/85 backdrop-blur-md border border-outline-variant/60 px-3 py-1.5 rounded-full text-xs">
            <span className={`w-2 h-2 rounded-full ${
              status === 'live' ? 'bg-success' : status === 'error' ? 'bg-error' : 'bg-warning animate-pulse'
            }`} />
            <span className="font-mono text-primary font-semibold tabular-nums">{summary.throughput}</span>
            <span className="text-outline">·</span>
            {!ridges || ridges.shown >= ridges.total ? (
              <span className="text-on-surface-variant tabular-nums">{summary.partitions ?? '—'} partitions</span>
            ) : (
                <span className="text-on-surface-variant tabular-nums"
                  title="Drawn: whatever is in trouble, then the busiest. Choose others with Topics, or draw more with Display.">
                  {ridges.shown} of {ridges.total} {ridges.aggregated ? 'topics' : 'partitions'}
                </span>
            )}
            {summary.rebalancing && <Badge tone="warning">Rebalancing</Badge>}
            {webglLost ? (
              <Badge tone="warning">WebGL lost · 2D fallback</Badge>
            ) : !effectiveWebgl2 && (
              <Badge tone="neutral">2D fallback</Badge>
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

            <select
              aria-label="Sort ridges by"
              value={topographySort}
              onChange={e => setTopographySort(e.target.value as TopographySort)}
              className="kse-input kse-select h-8 px-2 rounded-md border border-outline-variant bg-surface-container/90 text-xs text-on-surface"
            >
              <option value="topic">Sort: Topic</option>
              <option value="lag">Sort: Most lag</option>
              <option value="throughput">Sort: Busiest</option>
            </select>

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
              onClick={() => setTableOpen(o => !o)}
            />

            <Button size="sm" variant={openMenu === 'snapshot' ? 'primary' : 'outline'} icon="photo_camera"
              title="Export a PNG or an allowlisted JSON snapshot (no payloads)"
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
                Filter topics (max {MAX_FILTER_TOPICS})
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
            {selectedTopics.length >= MAX_FILTER_TOPICS && (
              <p role="status" className="text-[11px] text-warning">
                {MAX_FILTER_TOPICS} topics chosen, the most this filter takes: untick one to choose another.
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
                        disabled={!checked && selectedTopics.length >= MAX_FILTER_TOPICS} />
                      <span className="truncate">{name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Display settings popover (camera, ridges, height scale, simulator) */}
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
                    <option value="FRONT">Front</option>
                    <option value="ANGLED">Angled</option>
                  </select>
                  <Button size="sm" variant="outline" onClick={recenterCamera} title="Recenter camera (R)">
                    Reset
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="topography-group" className="text-[11px] text-on-surface-variant">One ridge per</label>
              <select
                id="topography-group"
                value={topographyAggregate}
                onChange={e => {
                  setTopographyAggregate(e.target.value as TopographyAggregateMode);
                  setExpandedTopic(null);
                }}
                className="kse-input kse-select h-8 w-full px-2 rounded-md border border-outline-variant bg-background-dark text-xs text-on-surface"
              >
                <option value="auto">Auto (topic above {TOPOGRAPHY_AGGREGATE_THRESHOLD} partitions)</option>
                <option value="topic">Topic</option>
                <option value="partition">Partition</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="topography-max" className="text-[11px] text-on-surface-variant">Ridges drawn at most</label>
              <select
                id="topography-max"
                value={maxRidges}
                onChange={e => setMaxRidges(Number(e.target.value))}
                className="kse-input kse-select h-8 w-full px-2 rounded-md border border-outline-variant bg-background-dark text-xs text-on-surface"
              >
                <option value={12}>12</option>
                <option value={24}>24</option>
                <option value={48}>48</option>
                <option value={RIDGE_ROWS_MAX}>{RIDGE_ROWS_MAX}</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="topography-scale" className="text-[11px] text-on-surface-variant">Height scale</label>
              <select
                id="topography-scale"
                value={scaleMode}
                onChange={e => setScaleMode(e.target.value as ScaleMode)}
                className="kse-input kse-select h-8 w-full px-2 rounded-md border border-outline-variant bg-background-dark text-xs text-on-surface"
              >
                <option value="linear">Linear (compare volumes)</option>
                <option value="log">Logarithmic (see quiet topics)</option>
              </select>
            </div>

            <div className="pt-2 border-t border-outline-variant/40 flex flex-col gap-2">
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
                Export PNG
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

        {/* Legend at bottom-left */}
        {!tableOpen && (
          <RidgeLegend
            ceiling={ridges?.ceiling ?? null}
            scaleMode={scaleMode}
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
            <p className="font-mono font-semibold text-on-surface break-words">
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
                {liveSelected.aggregated ? 'topic' : liveSelected.kind}
              </Badge>
              <h2 className="mt-1.5 text-sm font-bold font-mono text-on-surface break-all">
                {liveSelected.kind === 'dlq' && liveSelected.dlqTopic ? liveSelected.dlqTopic : liveSelected.topic}
              </h2>
              {liveSelected.aggregated ? (
                <p className="text-[11px] text-warning font-mono">All partitions of the topic</p>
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
                stroke="#7d93b5"
                currentText={liveSelected.producerRateMsgPerSec !== undefined ? formatRate(liveSelected.producerRateMsgPerSec) : '—'}
              />
              <MiniSparkline
                label="Consumer lag (30 ticks)"
                values={selectedSeries.lags}
                stroke="#f0a63a"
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
              {ridges?.aggregated && (
                <Button size="sm" variant="primary" icon={expandedTopic === liveSelected.topic ? 'unfold_less' : 'unfold_more'}
                  onClick={() => toggleTopicPartitions(liveSelected.topic)}>
                  {expandedTopic === liveSelected.topic ? 'Fold partitions' : 'Show partitions'}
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

export default Topography;
