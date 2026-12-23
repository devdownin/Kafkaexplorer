// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import React, { useMemo, useState } from 'react';
import { Badge, Button } from '../ui';
import { copyText } from '../../clipboard';
import type { FlowTelemetryTick, ScaleMode, SelectedEntity } from '../../visualizers/types';
import { SortButton } from '../ui/SortButton';
import {
  HEAT_COLORS,
  LAG_CRITICAL_DELAY_MS,
  LAG_WARNING_DELAY_MS,
  buildSparklinePath,
  flowRowsToCsv,
  formatDelay,
  formatRate,
  type FlowHotspot,
  type FlowTableRow,
} from '../../visualizers/visualizerLogic';

/** How to read a ridge: what its height is worth, and what its colour says. */
export const RidgeLegend: React.FC<{
  /** The rate drawn at full height, once something is drawn. */
  ceiling: number | null;
  scaleMode: ScaleMode;
  collapsed?: boolean;
  onToggle?: () => void;
}> = React.memo(({ ceiling, scaleMode, collapsed = false, onToggle }) => {
  if (collapsed) {
    return (
      <button
        type="button"
        aria-label="Topography legend"
        aria-expanded={false}
        onClick={onToggle}
        className="absolute bottom-4 left-4 z-10 inline-flex items-center gap-1.5 bg-surface-container/85 backdrop-blur-md border border-outline-variant/60 rounded-full px-3 py-1.5 text-[11px] font-medium text-on-surface-variant hover:text-on-surface shadow-lg"
      >
        <span aria-hidden="true" className="material-symbols-outlined text-[14px]">palette</span>
        <span>Legend</span>
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Topography legend"
      className="absolute bottom-3 left-4 z-10 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-on-surface-variant max-w-[calc(100vw-2rem)]"
    >
      <span>
        Height: throughput{ceiling !== null && `, full height ${formatRate(ceiling)}`}{scaleMode === 'log' && ' (log)'}
      </span>
      {([
        ['calm', 'keeping up'],
        ['warning', `${formatDelay(LAG_WARNING_DELAY_MS)} behind`],
        ['critical', `${formatDelay(LAG_CRITICAL_DELAY_MS)} or more`],
      ] as const).map(([tone, label]) => (
        <span key={tone} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ background: HEAT_COLORS[tone] }} />
          {label}
        </span>
      ))}
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          aria-label="Collapse legend"
          aria-expanded={true}
          className="inline-flex h-6 w-6 items-center justify-center text-on-surface-variant hover:text-on-surface"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[15px]">expand_more</span>
        </button>
      )}
    </div>
  );
});
RidgeLegend.displayName = 'RidgeLegend';

/** Clickable real-time anomaly list (DLQ, URP, Rebalancing, High Lag). */
export const HotspotsPopover: React.FC<{
  hotspots: readonly FlowHotspot[];
  /** All hotspots of the tick, when the list shows only the first ones. */
  total?: number;
  onSelect: (entity: SelectedEntity) => void;
  onIsolate: (topic: string) => void;
  onClose: () => void;
}> = React.memo(({ hotspots, total, onSelect, onIsolate, onClose }) => (
  <div
    role="dialog"
    data-flow-popover
    aria-label="Active flow hotspots"
    className="absolute top-16 left-3 z-30 w-80 max-w-[calc(100vw-1.5rem)] max-h-80 overflow-y-auto custom-scrollbar bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-xl shadow-2xl p-3 space-y-2"
  >
    <div className="flex items-center justify-between">
      <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
        Live hotspots ({total ?? hotspots.length})
      </span>
      <button type="button" onClick={onClose} aria-label="Close hotspots" className="text-on-surface-variant hover:text-on-surface">
        <span aria-hidden="true" className="material-symbols-outlined text-base">close</span>
      </button>
    </div>

    {hotspots.length === 0 ? (
      <p className="text-xs text-success py-2">No anomaly detected on the active flow.</p>
    ) : (
      <ul className="space-y-1.5">
        {hotspots.map(h => (
          <li
            key={h.id}
            className="rounded-lg border border-outline-variant/50 bg-background-dark/60 p-2 flex items-start justify-between gap-2"
          >
            <button
              type="button"
              onClick={() => { onSelect(h.entity); onClose(); }}
              className="text-left min-w-0 flex-1 group"
            >
              <div className="flex items-center gap-1.5">
                <Badge tone={h.severity === 'critical' ? 'error' : 'warning'}>{h.category.toUpperCase()}</Badge>
                <span className="font-mono text-xs text-on-surface group-hover:text-primary truncate">
                  {h.topic}{h.partitionId !== undefined ? `:${h.partitionId}` : ''}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] font-mono text-on-surface-variant">{h.summary}</p>
            </button>
            <button
              type="button"
              title={`Isolate ${h.topic}`}
              onClick={() => { onIsolate(h.topic); onSelect(h.entity); onClose(); }}
              className="shrink-0 text-[10px] px-2 py-1 rounded border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary"
            >
              Isolate
            </button>
          </li>
        ))}
      </ul>
    )}
    {total !== undefined && total > hotspots.length && (
      <p className="text-[11px] text-on-surface-variant">
        {total - hotspots.length} more not listed: open the Table (T) to see every partition.
      </p>
    )}
  </div>
));
HotspotsPopover.displayName = 'HotspotsPopover';

/** Compact keyboard shortcuts and mouse gestures cheat-sheet popover. */
export const ShortcutsHelpPopover: React.FC<{ onClose: () => void }> = React.memo(({ onClose }) => (
  <div
    role="dialog"
    data-flow-popover
    aria-label="Keyboard shortcuts"
    className="absolute top-16 right-3 z-30 w-72 max-w-[calc(100vw-1.5rem)] bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-xl shadow-2xl p-3 space-y-2.5 text-xs"
  >
    <div className="flex items-center justify-between">
      <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
        Shortcuts &amp; controls
      </span>
      <button type="button" onClick={onClose} aria-label="Close shortcuts help" className="text-on-surface-variant hover:text-on-surface">
        <span aria-hidden="true" className="material-symbols-outlined text-base">close</span>
      </button>
    </div>
    <dl className="space-y-1.5 text-[11px]">
      {[
        ['Space', 'Pause / resume the stream'],
        ['R', 'Recenter the camera'],
        ['T', 'Open / close the table'],
        ['F', 'Fullscreen wallboard'],
        ['?', 'Show / hide this help'],
        ['Esc', 'Close the inspector and menus'],
      ].map(([key, desc]) => (
        <div key={key} className="flex items-center justify-between gap-2">
          <dt><kbd className="px-1.5 py-0.5 rounded bg-background-dark border border-outline-variant font-mono text-[10px] text-on-surface">{key}</kbd></dt>
          <dd className="text-on-surface-variant text-right">{desc}</dd>
        </div>
      ))}
    </dl>
    <p className="pt-2 border-t border-outline-variant/40 text-[10px] text-on-surface-variant">
      Mouse: drag = orbit · wheel = zoom · click = inspect · double-click = show or fold a topic's partitions.
    </p>
  </div>
));
ShortcutsHelpPopover.displayName = 'ShortcutsHelpPopover';

/** Lightweight SVG sparkline rendered inside the Inspector drawer. */
export const MiniSparkline: React.FC<{
  label: string;
  values: readonly number[];
  stroke: string;
  currentText: string;
}> = React.memo(({ label, values, stroke, currentText }) => {
  const path = buildSparklinePath(values, 240, 36, 3);
  return (
    <div className="rounded-lg border border-outline-variant/50 bg-surface-container/50 px-2.5 py-2 space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-outline">{label}</span>
        <span className="font-mono font-semibold text-on-surface">{currentText}</span>
      </div>
      {path ? (
        <svg viewBox="0 0 240 36" className="w-full h-9 overflow-visible" aria-hidden="true">
          <path d={path} fill="none" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <p className="text-[10px] text-outline font-mono py-2">Collecting ticks…</p>
      )}
    </div>
  );
});
MiniSparkline.displayName = 'MiniSparkline';

type TableSortKey = 'topic' | 'rate' | 'lag' | 'dlqRate';

/** Accessible synchronous data table mirroring the live SSE telemetry stream with CSV copy. */
export const FlowDataTable: React.FC<{
  rows: readonly FlowTableRow[];
  selectedKey: string | null;
  onSelect: (entity: SelectedEntity) => void;
  onClose: () => void;
}> = React.memo(({ rows, selectedKey, onSelect, onClose }) => {
  const [sortKey, setSortKey] = useState<TableSortKey>('lag');
  const [sortDesc, setSortDesc] = useState(true);
  const sortDir: 'asc' | 'desc' = sortDesc ? 'desc' : 'asc';
  const [copied, setCopied] = useState(false);

  const sorted = useMemo(() => {
    const dir = sortDesc ? -1 : 1;
    return [...rows].sort((a, b) => {
      if (sortKey === 'topic') {
        return (a.topic.localeCompare(b.topic) || a.partitionId - b.partitionId) * dir;
      }
      return ((a[sortKey] - b[sortKey]) * dir) || a.key.localeCompare(b.key);
    });
  }, [rows, sortKey, sortDesc]);

  const toggleSort = (key: TableSortKey) => {
    if (sortKey === key) setSortDesc(d => !d);
    else { setSortKey(key); setSortDesc(key !== 'topic'); }
  };

  const handleCopyCsv = async () => {
    await copyText(flowRowsToCsv(sorted));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section
      role="region"
      aria-label="Live telemetry table"
      className="absolute left-3 right-3 bottom-3 z-25 max-h-64 flex flex-col bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-xl shadow-2xl overflow-hidden"
    >
      <div className="px-3 py-2 border-b border-outline-variant/60 flex items-center justify-between gap-2 text-xs">
        <span className="font-bold uppercase tracking-wider text-[11px] text-on-surface-variant">
          Live table ({sorted.length} partitions)
        </span>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" icon={copied ? 'check' : 'content_copy'} onClick={handleCopyCsv}>
            {copied ? 'CSV copied' : 'Copy CSV'}
          </Button>
          <button type="button" onClick={onClose} aria-label="Close telemetry table" className="text-on-surface-variant hover:text-on-surface">
            <span aria-hidden="true" className="material-symbols-outlined text-base">close</span>
          </button>
        </div>
      </div>

      <div className="overflow-auto custom-scrollbar flex-1">
        {sorted.length === 0 ? (
          <p className="p-3 text-xs text-outline">Waiting for telemetry…</p>
        ) : (
          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead className="sticky top-0 bg-background-dark/95 text-[10px] uppercase text-outline">
              <tr>
                <th className="px-3 py-1.5" aria-sort={sortKey === 'topic' ? (sortDesc ? 'descending' : 'ascending') : undefined}>
                  <SortButton k="topic" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort}>Topic</SortButton>
                </th>
                <th className="px-2 py-1.5">Part</th>
                <th className="px-2 py-1.5 text-right" aria-sort={sortKey === 'rate' ? (sortDesc ? 'descending' : 'ascending') : undefined}>
                  <SortButton k="rate" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort}>Ingestion</SortButton>
                </th>
                <th className="px-2 py-1.5 text-right" aria-sort={sortKey === 'lag' ? (sortDesc ? 'descending' : 'ascending') : undefined}>
                  <SortButton k="lag" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort}>Lag</SortButton>
                </th>
                <th className="px-2 py-1.5 text-center">ISR</th>
                <th className="px-2 py-1.5">State</th>
                <th className="px-3 py-1.5 text-right" aria-sort={sortKey === 'dlqRate' ? (sortDesc ? 'descending' : 'ascending') : undefined}>
                  <SortButton k="dlqRate" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort}>DLQ</SortButton>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/30">
              {sorted.map(row => {
                const isSelected = selectedKey === row.key;
                return (
                  <tr
                    key={row.key}
                    onClick={() => onSelect(row.entity)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(row.entity); } }}
                    tabIndex={0}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-primary/15 text-on-surface' : 'hover:bg-surface-container-high/60 text-on-surface-variant'
                    }`}
                  >
                    <td className="px-3 py-1.5 text-on-surface truncate max-w-[220px]">{row.topic}</td>
                    <td className="px-2 py-1.5">#{row.partitionId}</td>
                    <td className="px-2 py-1.5 text-right text-primary">{formatRate(row.rate)}</td>
                    <td className="px-2 py-1.5 text-right">{row.lag.toLocaleString()}</td>
                    <td className={`px-2 py-1.5 text-center ${row.isrCount < row.replicaCount ? 'text-warning font-semibold' : 'text-success'}`}>
                      {row.isrCount}/{row.replicaCount}
                    </td>
                    <td className="px-2 py-1.5">{row.state}</td>
                    <td className={`px-3 py-1.5 text-right ${row.dlqRate > 0 ? 'text-error font-semibold' : 'text-outline'}`}>
                      {row.dlqRate > 0 ? formatRate(row.dlqRate) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
});
FlowDataTable.displayName = 'FlowDataTable';

/** Compact bottom-center timeline scrubber shown in Pause mode for 120-tick incident replay. */
export const TimeScrubberBar: React.FC<{
  ticks: readonly FlowTelemetryTick[];
  replayIndex: number | null;
  onScrub: (index: number) => void;
  onReturnLive: () => void;
}> = React.memo(({ ticks, replayIndex, onScrub, onReturnLive }) => {
  if (ticks.length < 2) return null;
  const lastIdx = ticks.length - 1;
  const activeIdx = replayIndex !== null ? Math.min(lastIdx, Math.max(0, replayIndex)) : lastIdx;
  const activeTick = ticks[activeIdx];
  const latestTick = ticks[lastIdx];
  const deltaSec = Math.max(0, Math.round((latestTick.timestamp - activeTick.timestamp) / 1000));

  return (
    <div
      role="region"
      aria-label="Replay timeline scrubber"
      className="absolute bottom-4 right-4 z-20 flex items-center gap-2 bg-surface-container/95 backdrop-blur-md border border-outline-variant/80 rounded-full px-3.5 py-1.5 shadow-xl text-xs max-w-[calc(100vw-2rem)]"
    >
      <button
        type="button"
        onClick={() => onScrub(Math.max(0, activeIdx - 10))}
        disabled={activeIdx <= 0}
        className="font-mono text-[11px] px-1.5 py-0.5 rounded border border-outline-variant text-on-surface-variant hover:text-on-surface disabled:opacity-40"
        title="Step back 10 ticks"
      >
        -10
      </button>
      <input
        type="range"
        aria-label="Replay timeline"
        min={0}
        max={lastIdx}
        value={activeIdx}
        onChange={e => onScrub(Number(e.target.value))}
        className="w-36 sm:w-52 accent-primary cursor-pointer"
      />
      <button
        type="button"
        onClick={() => onScrub(Math.min(lastIdx, activeIdx + 1))}
        disabled={activeIdx >= lastIdx}
        className="font-mono text-[11px] px-1.5 py-0.5 rounded border border-outline-variant text-on-surface-variant hover:text-on-surface disabled:opacity-40"
        title="Step forward 1 tick"
      >
        +1
      </button>
      <span className="font-mono text-[11px] text-on-surface tabular-nums whitespace-nowrap">
        {new Date(activeTick.timestamp).toLocaleTimeString()}
      </span>
      <span className="font-mono text-[10px] text-warning tabular-nums whitespace-nowrap">
        {deltaSec === 0 ? 'LATEST' : `-${deltaSec}s`}
      </span>
      <Button size="sm" variant="primary" onClick={onReturnLive}>
        Live
      </Button>
    </div>
  );
});
TimeScrubberBar.displayName = 'TimeScrubberBar';
