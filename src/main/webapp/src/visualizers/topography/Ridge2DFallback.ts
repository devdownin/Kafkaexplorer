// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import type {
  CompactTopographyTick,
  HoveredEntity,
  ITopographyRenderer,
  RidgeSummary,
  SelectedEntity,
  TopographyOptions,
} from '../types';
import { DEFAULT_TOPOGRAPHY_OPTIONS } from '../types';
import { heatColorCss } from '../visualizerLogic';
import { RIDGE_COLUMNS, RidgeField } from './RidgeField';
import { drawAnnotations } from './ridgeAnnotations';
import { entityAt, findRow, sameRidges } from './ridgeEntities';
import { screenRect, timeGuides } from './ridgeLayout';

/** The same ridges on a plain 2D canvas, used when WebGL2 is unavailable or its context is lost. */
export class Ridge2DFallback implements ITopographyRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private readonly field = new RidgeField();
  private options: TopographyOptions = { ...DEFAULT_TOPOGRAPHY_OPTIONS };
  private size = { width: 1, height: 1 };
  private hover: { row: number; column: number } | null = null;
  private lastPressedTopic: string | null = null;
  private lastSummary: RidgeSummary | null = null;
  private selectCb: ((e: SelectedEntity | null) => void) | null = null;
  private hoverCb: ((h: HoveredEntity | null) => void) | null = null;
  private toggleCb: ((topic: string) => void) | null = null;
  private ridgesCb: ((summary: RidgeSummary) => void) | null = null;

  mount(container: HTMLElement): void {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    container.appendChild(canvas);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('click', this.onClick);
    canvas.addEventListener('dblclick', this.onDoubleClick);
    void document.fonts?.ready.then(() => this.draw());
    this.resize(container.clientWidth, container.clientHeight);
  }

  resize(width: number, height: number): void {
    if (!this.canvas) return;
    this.size = { width: Math.max(1, width), height: Math.max(1, height) };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.size.width * dpr);
    this.canvas.height = Math.round(this.size.height * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  setHistory(history: CompactTopographyTick[]): void {
    this.field.load(history);
    this.draw();
  }

  pushTick(tick: CompactTopographyTick): void {
    this.field.push(tick);
    this.draw();
  }

  setOptions(options: Partial<TopographyOptions>): void {
    this.options = { ...this.options, ...options };
    this.field.setOptions(this.options);
    this.draw();
  }

  resetCamera(): void { /* a flat drawing has none */ }

  onSelectEntity(callback: (entity: SelectedEntity | null) => void): void { this.selectCb = callback; }
  onHoverEntity(callback: (hover: HoveredEntity | null) => void): void { this.hoverCb = callback; }
  onToggleTopic(callback: (topic: string) => void): void { this.toggleCb = callback; }
  onRidges(callback: (summary: RidgeSummary) => void): void {
    this.ridgesCb = callback;
    this.lastSummary = null;
    this.reportRidges();
  }

  captureDataUrl(): string | null {
    return this.canvas ? this.canvas.toDataURL('image/png') : null;
  }

  private reportRidges(): void {
    const summary = this.field.summary;
    if (!this.ridgesCb || sameRidges(this.lastSummary, summary)) return;
    this.lastSummary = summary;
    this.ridgesCb(summary);
  }

  private geometry() {
    const rect = screenRect(this.size.width, this.size.height, this.options.topInset);
    const rows = this.field.rows.length;
    const step = (rect.bottom - rect.top) / Math.max(1, rows + 1);
    return {
      rect,
      peak: Math.min(step * 1.25, (rect.bottom - rect.top) * 0.5),
      baseline: (row: number) => rect.top + (row + 1.6) * step,
      x: (column: number) => rect.left + (column / (RIDGE_COLUMNS - 1)) * (rect.right - rect.left),
    };
  }

  private draw(): void {
    this.reportRidges();
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.fillStyle = '#050810';
    ctx.fillRect(0, 0, this.size.width, this.size.height);
    const rows = this.field.rows;
    if (rows.length === 0) return;
    const g = this.geometry();
    const selected = findRow(rows, this.options);

    ctx.lineJoin = 'round';
    rows.forEach((_, r) => {
      const base = g.baseline(r);
      const picked = r === selected || r === this.hover?.row;
      const tops = Array.from({ length: RIDGE_COLUMNS }, (_unused, c) => {
        const h = this.field.heightAt(r, c);
        return h === null ? null : base - h * g.peak;
      });
      // The face hides the ridges behind it; the line is drawn segment by segment for its colour.
      ctx.fillStyle = 'rgba(11, 17, 29, 0.8)';
      for (let c = 1; c < RIDGE_COLUMNS; c++) {
        const a = tops[c - 1];
        const b = tops[c];
        if (a === null || b === null) continue;
        ctx.beginPath();
        ctx.moveTo(g.x(c - 1), base + 1);
        ctx.lineTo(g.x(c - 1), a);
        ctx.lineTo(g.x(c) + 0.5, b);
        ctx.lineTo(g.x(c) + 0.5, base + 1);
        ctx.fill();
      }
      ctx.lineWidth = picked ? 2.4 : 1.5;
      for (let c = 1; c < RIDGE_COLUMNS; c++) {
        const a = tops[c - 1];
        const b = tops[c];
        if (a === null || b === null) continue;
        ctx.strokeStyle = heatColorCss(this.field.sampleAt(r, c)?.heat ?? 0);
        ctx.beginPath();
        ctx.moveTo(g.x(c - 1), a);
        ctx.lineTo(g.x(c), b);
        ctx.stroke();
      }
    });

    const last = g.baseline(rows.length - 1);
    const hover = this.hover;
    const h = hover ? this.field.heightAt(hover.row, hover.column) : null;
    drawAnnotations(ctx, {
      width: this.size.width,
      rows: rows.map((row, r) => ({
        row, start: { x: g.rect.left, y: g.baseline(r) }, end: { x: g.rect.right, y: g.baseline(r) },
      })),
      guides: timeGuides(this.field).map(t => ({ at: { x: g.x(t.column), y: last }, label: t.label })),
      selected,
      hovered: hover?.row ?? -1,
      crosshair: hover ? {
        from: { x: g.x(hover.column), y: g.rect.top },
        to: { x: g.x(hover.column), y: last },
        on: h === null ? null : { x: g.x(hover.column), y: g.baseline(hover.row) - h * g.peak },
      } : null,
    });
  }

  private pick(e: MouseEvent): { row: number; column: number } | null {
    const rows = this.field.rows.length;
    if (!this.canvas || rows === 0) return null;
    const box = this.canvas.getBoundingClientRect();
    const g = this.geometry();
    const share = (e.clientX - box.left - g.rect.left) / (g.rect.right - g.rect.left);
    const column = Math.round(share * (RIDGE_COLUMNS - 1));
    if (column < 0 || column >= RIDGE_COLUMNS) return null;
    const y = e.clientY - box.top;
    // Front to back: the ridge drawn over the others is the one pointed at.
    for (let row = rows - 1; row >= 0; row--) {
      const top = g.baseline(row) - (this.field.heightAt(row, column) ?? 0) * g.peak;
      if (y >= top - 3 && y <= g.baseline(row) + 3) return { row, column };
    }
    const step = g.baseline(1) - g.baseline(0);
    const row = Math.round((y - g.baseline(0)) / step);
    return row >= 0 && row < rows ? { row, column } : null;
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    this.hover = this.pick(e);
    this.draw();
    this.hoverCb?.(this.hover && {
      ...entityAt(this.field, this.hover.row, this.hover.column), clientX: e.clientX, clientY: e.clientY,
    });
  };

  private readonly onPointerLeave = (): void => {
    this.hover = null;
    this.draw();
    this.hoverCb?.(null);
  };

  private readonly onClick = (e: MouseEvent): void => {
    if (e.detail > 1) return;
    const hit = this.pick(e);
    this.lastPressedTopic = hit ? this.field.rows[hit.row].topic : null;
    if (hit) this.selectCb?.(entityAt(this.field, hit.row).entity);
  };

  private readonly onDoubleClick = (): void => {
    if (this.lastPressedTopic) this.toggleCb?.(this.lastPressedTopic);
  };

  dispose(): void {
    this.canvas?.removeEventListener('pointermove', this.onPointerMove);
    this.canvas?.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas?.removeEventListener('click', this.onClick);
    this.canvas?.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas?.remove();
    this.canvas = null;
    this.ctx = null;
  }
}
