// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import React from 'react';
import { Badge } from '../ui';
import type { SelectedEntity, VisualizerKind } from '../../visualizers/types';
import { buildSparklinePath, type FlowHotspot } from '../../visualizers/visualizerLogic';

const LEGEND_TITLE: Record<VisualizerKind, { label: string; aria: string }> = {
  aqueduct: { label: 'Backpressure', aria: 'Aqueduct color legend' },
  topography: { label: 'Lag thermique', aria: 'Thermal topography color legend' },
  loom: { label: 'Métier à Tisser', aria: 'Temporal loom legend' },
};

/** Context-aware, collapsible chromatic legend rendered in the bottom-left HUD corner. */
export const ChromaticLegend: React.FC<{
  view: VisualizerKind;
  collapsed?: boolean;
  onToggle?: () => void;
}> = React.memo(({ view, collapsed = false, onToggle }) => {
  const meta = LEGEND_TITLE[view];
  if (collapsed) {
    return (
      <button
        type="button"
        aria-label={meta.aria}
        aria-expanded={false}
        onClick={onToggle}
        className="absolute bottom-4 left-4 z-10 inline-flex items-center gap-1.5 bg-surface-container/85 backdrop-blur-md border border-outline-variant/60 rounded-full px-3 py-1.5 text-[11px] font-medium text-on-surface-variant hover:text-on-surface shadow-lg"
      >
        <span aria-hidden="true" className="material-symbols-outlined text-[14px]">palette</span>
        <span>Légende</span>
      </button>
    );
  }

  return (
    <div
      aria-label={meta.aria}
      className="absolute bottom-4 left-4 z-10 bg-surface-container/85 backdrop-blur-md border border-outline-variant/60 rounded-xl px-3.5 py-2.5 text-[11px] text-on-surface-variant shadow-lg space-y-1.5 max-w-[calc(100vw-2rem)] sm:max-w-md"
    >
      <div className="flex items-center gap-2">
        <span className="font-semibold text-on-surface">{meta.label}</span>
        {view === 'aqueduct' && (
          <>
            <span className="text-[10px]">Fluide</span>
            <div
              className="h-2 w-28 rounded-full"
              style={{ background: 'linear-gradient(90deg, #00f0ff 0%, #ff9900 50%, #ff3300 100%)' }}
            />
            <span className="text-[10px]">Saturation</span>
          </>
        )}
        {view === 'topography' && (
          <>
            <span className="text-[10px]">0</span>
            <div
              className="h-2 w-28 rounded-full"
              style={{ background: 'linear-gradient(90deg, #0066ff 0%, #00f0ff 33%, #9900ff 66%, #ff0066 100%)' }}
            />
            <span className="text-[10px]">Critique</span>
          </>
        )}
        {view === 'loom' && (
          <div
            className="h-2 w-24 rounded-full"
            style={{ background: 'linear-gradient(90deg, #00f0ff 0%, #a855f7 50%, #ff9900 100%)' }}
          />
        )}
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Replier la légende"
            aria-expanded={true}
            className="ml-auto text-on-surface-variant hover:text-on-surface"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[15px]">expand_more</span>
          </button>
        )}
      </div>

      {view === 'aqueduct' && (
        <div className="flex flex-wrap items-center gap-3 text-[10px]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#ff0044]" /> DLQ spillway
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#00aaff]" /> ISR sain
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#ff9900]" /> ISR dégradé
          </span>
        </div>
      )}
      {view === 'topography' && (
        <div className="text-[10px]">
          Hauteur = msg/s · Clic sur crête agrégée = déplier · Double-clic → Aqueduc
        </div>
      )}
      {view === 'loom' && (
        <div className="flex flex-wrap items-center gap-3 text-[10px]">
          <span>Vibration = lag</span>
          <span>·</span>
          <span>Onde transverse = Rebalancing</span>
          <span>·</span>
          <span>Cylindre gauche = Compaction</span>
        </div>
      )}
    </div>
  );
});
ChromaticLegend.displayName = 'ChromaticLegend';

/** Clickable real-time anomaly list (DLQ, URP, Rebalancing, High Lag). */
export const HotspotsPopover: React.FC<{
  hotspots: readonly FlowHotspot[];
  onSelect: (entity: SelectedEntity) => void;
  onIsolate: (topic: string) => void;
  onClose: () => void;
}> = React.memo(({ hotspots, onSelect, onIsolate, onClose }) => (
  <div
    role="dialog"
    aria-label="Active flow hotspots"
    className="absolute top-16 left-3 z-30 w-80 max-w-[calc(100vw-1.5rem)] max-h-80 overflow-y-auto custom-scrollbar bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-xl shadow-2xl p-3 space-y-2"
  >
    <div className="flex items-center justify-between">
      <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
        Hotspots temps réel ({hotspots.length})
      </span>
      <button type="button" onClick={onClose} aria-label="Close hotspots" className="text-on-surface-variant hover:text-on-surface">
        <span aria-hidden="true" className="material-symbols-outlined text-base">close</span>
      </button>
    </div>

    {hotspots.length === 0 ? (
      <p className="text-xs text-success py-2">Aucune anomalie détectée sur le flux actif.</p>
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
              title={`Isoler ${h.topic}`}
              onClick={() => { onIsolate(h.topic); onSelect(h.entity); onClose(); }}
              className="shrink-0 text-[10px] px-2 py-1 rounded border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary"
            >
              Isoler
            </button>
          </li>
        ))}
      </ul>
    )}
  </div>
));
HotspotsPopover.displayName = 'HotspotsPopover';

/** Compact keyboard shortcuts and mouse gestures cheat-sheet popover. */
export const ShortcutsHelpPopover: React.FC<{ onClose: () => void }> = React.memo(({ onClose }) => (
  <div
    role="dialog"
    aria-label="Keyboard shortcuts"
    className="absolute top-16 right-3 z-30 w-72 max-w-[calc(100vw-1.5rem)] bg-surface-container/95 backdrop-blur-md border border-outline-variant rounded-xl shadow-2xl p-3 space-y-2.5 text-xs"
  >
    <div className="flex items-center justify-between">
      <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
        Raccourcis &amp; contrôles
      </span>
      <button type="button" onClick={onClose} aria-label="Close shortcuts help" className="text-on-surface-variant hover:text-on-surface">
        <span aria-hidden="true" className="material-symbols-outlined text-base">close</span>
      </button>
    </div>
    <dl className="space-y-1.5 text-[11px]">
      {[
        ['1 / 2 / 3', 'Aqueduc / Topographie / Métier'],
        ['Espace', 'Pause / Reprendre le flux'],
        ['R', 'Recentrer la caméra'],
        ['F', 'Mode Plein écran (NOC)'],
        ['?', 'Afficher / masquer cette aide'],
        ['Échap', 'Fermer inspecteur / menus'],
      ].map(([key, desc]) => (
        <div key={key} className="flex items-center justify-between gap-2">
          <dt><kbd className="px-1.5 py-0.5 rounded bg-background-dark border border-outline-variant font-mono text-[10px] text-on-surface">{key}</kbd></dt>
          <dd className="text-on-surface-variant text-right">{desc}</dd>
        </div>
      ))}
    </dl>
    <p className="pt-2 border-t border-outline-variant/40 text-[10px] text-on-surface-variant">
      Souris : glisser = orbite · molette = zoom · clic = inspecter · double-clic (Topographie) = ouvrir dans Aqueduc.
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
        <p className="text-[10px] text-outline font-mono py-2">Collecte des ticks en cours…</p>
      )}
    </div>
  );
});
MiniSparkline.displayName = 'MiniSparkline';
