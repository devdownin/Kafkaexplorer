// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import type { RidgeRow } from './RidgeField';
import { HEAT_WARNING, formatCount, formatRate, heatColorCss } from '../visualizerLogic';

/** Below this distance two labels touch. */
const LABEL_GAP_PX = 15;
const INK = '#e8eaf0';
const INK_MUTED = '#9aa3b2';
const ALERT = '#ff8a80';

export interface Point { x: number; y: number }

export interface AnnotatedRow { row: RidgeRow; start: Point; end: Point }

export interface Annotations {
  width: number;
  rows: readonly AnnotatedRow[];
  guides: readonly { at: Point; label: string }[];
  selected: number;
  hovered: number;
  /** The hovered instant, drawn across every ridge, and the hovered ridge at that instant. */
  crosshair: { from: Point; to: Point; on: Point | null } | null;
}

/**
 * Which rows get a label when they do not all fit: the picked ones, then what is in trouble, then
 * the busiest. Overlapping labels were the first thing wrong with this view, so none is ever
 * drawn over another.
 */
export function placeLabels(rows: readonly AnnotatedRow[], selected: number, hovered: number): number[] {
  const score = ({ row }: AnnotatedRow, i: number) => (i === hovered ? 4e15 : i === selected ? 2e15 : 0)
    + (row.underReplicated || row.dlqActive || row.heat >= HEAT_WARNING ? 1e15 : 0) + row.rate;
  const placed: number[] = [];
  for (const i of rows.map((_, k) => k).sort((a, b) => score(rows[b], b) - score(rows[a], a) || a - b)) {
    if (placed.every(k => Math.abs(rows[k].start.y - rows[i].start.y) >= LABEL_GAP_PX)) placed.push(i);
  }
  return placed.sort((a, b) => a - b);
}

export function rowName(row: RidgeRow): string {
  return row.aggregated ? row.topic : `${row.topic}:${row.partitionId}`;
}

/** What a row says about itself beyond its rate, in words: colour is never the only carrier. */
export function rowAlerts(row: RidgeRow): string[] {
  const alerts: string[] = [];
  if (row.dlqActive) alerts.push('DLQ');
  if (row.underReplicated) alerts.push('ISR');
  return alerts;
}

/** Cut in the middle: topics of one team share their beginning, and differ by their end. */
export function fitText(text: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(text) <= maxWidth) return text;
  for (let keep = text.length - 1; keep > 2; keep--) {
    const head = Math.ceil(keep / 2);
    const cut = `${text.slice(0, head)}…${text.slice(text.length - (keep - head))}`;
    if (measure(cut) <= maxWidth) return cut;
  }
  return '…';
}

/** Names, figures and time axis, shared by the WebGL scene, its 2D fallback and the PNG export. */
export function drawAnnotations(ctx: CanvasRenderingContext2D, a: Annotations): void {
  const narrow = a.width < 640;
  const text = (s: string, x: number, y: number, color: string, align: CanvasTextAlign) => {
    ctx.textAlign = align;
    // The scene passes under some labels once it is turned: an outline keeps them readable.
    ctx.strokeStyle = 'rgba(5, 8, 16, 0.85)';
    ctx.lineWidth = 3;
    ctx.strokeText(s, x, y);
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  };
  ctx.lineJoin = 'round';
  ctx.textBaseline = 'middle';

  if (a.crosshair) {
    const { from, to, on } = a.crosshair;
    ctx.strokeStyle = 'rgba(232, 234, 240, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    if (on) {
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(on.x, on.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.font = '11px Inter, sans-serif';
  for (const guide of a.guides) {
    ctx.strokeStyle = 'rgba(154, 163, 178, 0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(guide.at.x, guide.at.y + 3);
    ctx.lineTo(guide.at.x, guide.at.y + 8);
    ctx.stroke();
    text(guide.label, Math.min(a.width - 22, Math.max(28, guide.at.x)), guide.at.y + (narrow ? 28 : 17), INK_MUTED, 'center');
  }

  // No room beside the ridges on a phone: the name goes under its own zero line.
  for (const i of placeLabels(a.rows, a.selected, a.hovered)) {
    const { row, start, end } = a.rows[i];
    const picked = i === a.selected || i === a.hovered;
    // Turned past the side, the ridge starts on the right: names stay on the outside.
    const side = start.x <= end.x ? 1 : -1;
    ctx.font = `${picked ? '600 ' : ''}12px "JetBrains Mono", monospace`;
    const name = rowName(row);
    const alerts = rowAlerts(row);
    const alertText = alerts.length > 0 ? ` ${alerts.join(' ')}` : '';
    if (narrow) {
      const room = a.width * 0.6 - ctx.measureText(alertText).width;
      const shown = fitText(name, room, s => ctx.measureText(s).width);
      const x = Math.max(8, Math.min(start.x, end.x));
      text(shown, x, start.y + 9, picked ? INK : INK_MUTED, 'left');
      if (alertText) text(alertText, x + ctx.measureText(shown).width, start.y + 9, ALERT, 'left');
      continue;
    }
    const room = Math.max(60, side > 0 ? start.x - 24 : a.width - start.x - 24);
    text(fitText(name, room, s => ctx.measureText(s).width), start.x - 12 * side, start.y - 2,
      picked ? INK : INK_MUTED, side > 0 ? 'right' : 'left');

    const parts: [string, string][] = [[formatRate(row.rate).replace(' msg', ''), picked ? INK : INK_MUTED]];
    if (row.lagMeasured && row.heat >= HEAT_WARNING) parts.push([`lag ${formatCount(row.lag)}`, heatColorCss(row.heat)]);
    if (alertText) parts.push([alerts.join(' '), ALERT]);
    let x = end.x + 12 * side;
    for (const [s, color] of parts) {
      text(s, x, end.y - 2, color, side > 0 ? 'left' : 'right');
      x += (ctx.measureText(s).width + 9) * side;
    }
  }
}
