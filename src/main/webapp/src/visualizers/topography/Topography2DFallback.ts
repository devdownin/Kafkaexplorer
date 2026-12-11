// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import type {
  CameraMode,
  CompactTopographyTick,
  FlowTelemetryTick,
  FlowTopology,
  HoveredEntity,
  IKafkaVisualizerRenderer,
  SelectedEntity,
  VisualizerOptions,
} from '../types';
import { thermalColorRgb } from '../visualizerLogic';
import { DataTextureRingBuffer, TOPOGRAPHY_MAX_ROWS, TOPOGRAPHY_WIDTH } from './DataTextureRingBuffer';

/**
 * Lightweight 2D Canvas Ridgeline fallback used automatically when WebGL2 is unavailable.
 * Preserves the exact thermal color scale and dark occlusion aesthetic.
 */
export class Topography2DFallback implements IKafkaVisualizerRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private ring = new DataTextureRingBuffer(TOPOGRAPHY_WIDTH, TOPOGRAPHY_MAX_ROWS);
  private lastHistory: CompactTopographyTick[] = [];
  private options: VisualizerOptions = {
    performanceMode: true,
    paused: false,
    cameraMode: 'ISOMETRIC',
    topographySort: 'topic',
    scaleMode: 'log',
    focusRebalance: false,
    maxTopics: 32,
  };
  private selectCb: ((e: SelectedEntity | null) => void) | null = null;
  private hoverCb: ((h: HoveredEntity | null) => void) | null = null;
  private drillDownCb: ((topic: string) => void) | null = null;

  mount(container: HTMLElement): void {
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize(container.clientWidth, container.clientHeight);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('click', this.onClick);
    canvas.addEventListener('dblclick', this.onDoubleClick);
  }

  resize(width: number, height: number): void {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(width * dpr));
    this.canvas.height = Math.max(1, Math.floor(height * dpr));
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  updateTopology(_topology: FlowTopology): void { /* driven by compact ticks */ }

  pushHistory(history: CompactTopographyTick[]): void {
    this.lastHistory = history;
    this.ring.loadHistory(
      history,
      this.options.topographySort,
      this.options.scaleMode,
      this.options.topographyAggregate ?? 'auto',
      this.options.expandedTopic ?? null,
    );
    this.draw();
  }

  pushTelemetryTick(_tick: FlowTelemetryTick, compact?: CompactTopographyTick): void {
    if (!compact || this.options.paused) return;
    this.lastHistory = [...this.lastHistory.slice(-(TOPOGRAPHY_WIDTH - 1)), compact];
    this.ring.pushTick(
      compact,
      this.options.topographySort,
      this.options.scaleMode,
      this.options.topographyAggregate ?? 'auto',
      this.options.expandedTopic ?? null,
    );
    this.draw();
  }

  setCameraMode(_mode: CameraMode): void { /* 2D orthographic */ }

  setOptions(options: Partial<VisualizerOptions>): void {
    const reloadNeeded = (options.topographySort !== undefined && options.topographySort !== this.options.topographySort)
      || (options.scaleMode !== undefined && options.scaleMode !== this.options.scaleMode)
      || (options.topographyAggregate !== undefined && options.topographyAggregate !== this.options.topographyAggregate)
      || (options.expandedTopic !== undefined && options.expandedTopic !== this.options.expandedTopic);
    this.options = { ...this.options, ...options };
    if (reloadNeeded && this.lastHistory.length > 0) {
      this.ring.loadHistory(
        this.lastHistory,
        this.options.topographySort,
        this.options.scaleMode,
        this.options.topographyAggregate ?? 'auto',
        this.options.expandedTopic ?? null,
      );
    }
    this.draw();
  }

  onSelectEntity(callback: (entity: SelectedEntity | null) => void): void { this.selectCb = callback; }
  onHoverEntity(callback: (hover: HoveredEntity | null) => void): void { this.hoverCb = callback; }
  onDrillDownTopic(callback: (topic: string) => void): void { this.drillDownCb = callback; }

  private draw(): void {
    if (!this.canvas || !this.ctx) return;
    const w = this.canvas.clientWidth || 800;
    const h = this.canvas.clientHeight || 500;
    const ctx = this.ctx;
    ctx.fillStyle = '#050810';
    ctx.fillRect(0, 0, w, h);

    const rows = Math.min(this.ring.rowCount, 48);
    if (rows === 0) return;

    const padX = 32;
    const padTop = 70;
    const padBottom = 32;
    const stepY = (h - padTop - padBottom) / Math.max(1, rows);
    const peakH = Math.min(44, stepY * 2.4);

    for (let r = 0; r < rows; r++) {
      const baseY = padTop + (r + 1) * stepY;
      const meta = this.ring.rows[r];
      const latest = this.ring.sampleAt(r, 0.99);
      const [cr, cg, cb] = thermalColorRgb(latest.heat);

      ctx.beginPath();
      ctx.moveTo(padX, baseY);
      const cols = 64;
      for (let c = 0; c <= cols; c++) {
        const frac = c / cols;
        const sample = this.ring.sampleAt(r, frac);
        const x = padX + frac * (w - padX * 2);
        const y = baseY - sample.height * peakH;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w - padX, baseY);
      ctx.closePath();
      ctx.fillStyle = '#050810';
      ctx.fill();

      ctx.strokeStyle = meta?.underReplicated ? '#ff9900' : `rgb(${cr},${cg},${cb})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  private rowFromEvent(e: MouseEvent): SelectedEntity | null {
    if (!this.canvas || this.ring.rowCount === 0) return null;
    const rect = this.canvas.getBoundingClientRect();
    const rows = Math.min(this.ring.rowCount, 48);
    const y = e.clientY - rect.top - 70;
    const stepY = (rect.height - 102) / Math.max(1, rows);
    const idx = Math.floor(y / Math.max(1, stepY));
    const meta = this.ring.rows[idx];
    if (!meta) return null;
    return {
      kind: 'partition',
      topic: meta.topic,
      partitionId: meta.aggregated ? undefined : meta.partitionId,
      aggregated: meta.aggregated,
      producerRateMsgPerSec: meta.latestRate,
      lagOffsets: meta.latestLag,
    };
  }

  private onPointerMove = (e: PointerEvent): void => {
    const entity = this.rowFromEvent(e);
    this.hoverCb?.(entity ? { entity, clientX: e.clientX, clientY: e.clientY } : null);
  };

  private onPointerLeave = (): void => {
    this.hoverCb?.(null);
  };

  private onClick = (e: MouseEvent): void => {
    const entity = this.rowFromEvent(e);
    if (entity) this.selectCb?.(entity);
  };

  private onDoubleClick = (e: MouseEvent): void => {
    const entity = this.rowFromEvent(e);
    if (entity) this.drillDownCb?.(entity.topic);
  };

  dispose(): void {
    if (this.canvas) {
      this.canvas.removeEventListener('pointermove', this.onPointerMove);
      this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
      this.canvas.removeEventListener('click', this.onClick);
      this.canvas.removeEventListener('dblclick', this.onDoubleClick);
      this.canvas.remove();
    }
    this.canvas = null;
    this.ctx = null;
    this.hoverCb = null;
  }
}
