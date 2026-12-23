// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type {
  CompactTopographyTick,
  HoveredEntity,
  ITopographyRenderer,
  RidgeSummary,
  SelectedEntity,
  TopographyOptions,
} from '../types';
import { DEFAULT_TOPOGRAPHY_OPTIONS } from '../types';
import { HEAT_COLORS, HEAT_WARNING } from '../visualizerLogic';
import { createPointerHoverThrottle, disposeObject3D } from '../webglSupport';
import { RIDGE_COLUMNS, RIDGE_ROWS_MAX, RidgeField } from './RidgeField';
import { drawAnnotations, type Point } from './ridgeAnnotations';
import { entityAt, findRow, sameRidges } from './ridgeEntities';
import {
  RIDGE_DROP,
  RIDGE_SPAN,
  columnX,
  fitCamera,
  layoutRidges,
  rowDepth,
  screenRect,
  timeGuides,
  type RidgeLayout,
} from './ridgeLayout';
import { RIDGE_FRAGMENT, RIDGE_VERTEX } from './ridgeShaders';

export const SCENE_BACKGROUND = '#050810';

/** three.js converts a hex colour to linear light; the shader writes straight to the screen. */
function screenColor(hex: string): THREE.Vector3 {
  const n = Number.parseInt(hex.slice(1), 16);
  return new THREE.Vector3((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * The topography in WebGL: one instanced ribbon per ridge, seen from the front so that time runs
 * left to right and rows read top to bottom like a list. Names, figures and the time axis are
 * drawn on a 2D canvas above it, where text stays sharp and can avoid itself.
 *
 * Nothing moves by itself, so nothing is drawn by itself: a frame is rendered when a tick, an
 * option, the pointer or the camera changed something, and the GPU is idle in between.
 */
export class RidgeRenderer implements ITopographyRenderer {
  private renderer: THREE.WebGLRenderer | null = null;
  private overlay: HTMLCanvasElement | null = null;
  private readonly scene = new THREE.Scene();
  /** A long lens: depth is there to be seen, but a minute stays as wide at the back as in front. */
  private readonly camera = new THREE.PerspectiveCamera(10, 1, 10, 3000);
  private controls: OrbitControls | null = null;
  private readonly field = new RidgeField();
  private readonly texture: THREE.DataTexture;
  private material: THREE.ShaderMaterial | null = null;
  private mesh: THREE.Mesh | null = null;
  private geometry: THREE.InstancedBufferGeometry | null = null;

  private options: TopographyOptions = { ...DEFAULT_TOPOGRAPHY_OPTIONS };
  private size = { width: 1, height: 1 };
  private layout: RidgeLayout = { spacing: 1, height: 1 };
  /** Once the reader has moved the camera it is theirs until they ask for it back. */
  private cameraTouched = false;
  private hover: { row: number; column: number } | null = null;
  private lastPressedTopic: string | null = null;
  private frame: number | null = null;

  private selectCb: ((entity: SelectedEntity | null) => void) | null = null;
  private hoverCb: ((hover: HoveredEntity | null) => void) | null = null;
  private toggleCb: ((topic: string) => void) | null = null;
  private ridgesCb: ((summary: RidgeSummary) => void) | null = null;
  private lastSummary: RidgeSummary | null = null;
  private contextLostCb: (() => void) | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly hoverThrottle = createPointerHoverThrottle(32, 2);

  constructor() {
    this.texture = new THREE.DataTexture(
      this.field.data, RIDGE_COLUMNS, RIDGE_ROWS_MAX, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.needsUpdate = true;
  }

  mount(container: HTMLElement): void {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const canvas = renderer.domElement;
    container.appendChild(canvas);
    this.renderer = renderer;

    const overlay = document.createElement('canvas');
    overlay.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    container.appendChild(overlay);
    this.overlay = overlay;

    this.scene.background = new THREE.Color(SCENE_BACKGROUND);
    this.buildRidges(renderer.getPixelRatio());

    const controls = new OrbitControls(this.camera, canvas);
    controls.enableDamping = false;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.addEventListener('change', this.onCameraChange);
    controls.addEventListener('start', this.onGestureStart);
    controls.addEventListener('end', this.onGestureEnd);
    this.controls = controls;

    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('click', this.onClick);
    canvas.addEventListener('dblclick', this.onDoubleClick);
    canvas.addEventListener('webglcontextlost', this.onWebglContextLost);
    // Canvas text drawn before the web fonts arrived keeps the fallback font until redrawn.
    void document.fonts?.ready.then(() => this.requestRender());

    this.resize(container.clientWidth, container.clientHeight);
  }

  resize(width: number, height: number): void {
    this.size = { width: Math.max(1, width), height: Math.max(1, height) };
    this.renderer?.setSize(this.size.width, this.size.height);
    if (this.overlay && this.renderer) {
      const dpr = this.renderer.getPixelRatio();
      this.overlay.width = Math.round(this.size.width * dpr);
      this.overlay.height = Math.round(this.size.height * dpr);
    }
    this.camera.aspect = this.size.width / this.size.height;
    this.camera.updateProjectionMatrix();
    this.syncScene();
  }

  setHistory(history: CompactTopographyTick[]): void {
    this.field.load(history);
    this.syncScene();
  }

  pushTick(tick: CompactTopographyTick): void {
    this.field.push(tick);
    this.syncScene();
  }

  setOptions(options: Partial<TopographyOptions>): void {
    const previous = this.options;
    this.options = { ...previous, ...options };
    this.field.setOptions(this.options);
    if (this.options.cameraMode !== previous.cameraMode) this.cameraTouched = false;
    this.syncScene();
  }

  resetCamera(): void {
    this.cameraTouched = false;
    this.syncScene();
  }

  onSelectEntity(callback: (entity: SelectedEntity | null) => void): void { this.selectCb = callback; }
  onHoverEntity(callback: (hover: HoveredEntity | null) => void): void { this.hoverCb = callback; }
  onToggleTopic(callback: (topic: string) => void): void { this.toggleCb = callback; }
  onContextLost(callback: () => void): void { this.contextLostCb = callback; }
  onRidges(callback: (summary: RidgeSummary) => void): void {
    this.ridgesCb = callback;
    this.lastSummary = null;
    this.reportRidges();
  }

  captureDataUrl(): string | null {
    if (!this.renderer || !this.overlay) return null;
    // Drawn and read in one go: without preserveDrawingBuffer the pixels are gone next frame.
    this.render();
    const out = document.createElement('canvas');
    out.width = this.overlay.width;
    out.height = this.overlay.height;
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(this.renderer.domElement, 0, 0, out.width, out.height);
    ctx.drawImage(this.overlay, 0, 0);
    return out.toDataURL('image/png');
  }

  private buildRidges(dpr: number): void {
    const plane = new THREE.PlaneGeometry(RIDGE_SPAN, 1, RIDGE_COLUMNS - 1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('uv', plane.getAttribute('uv'));
    geometry.setAttribute('aRow', new THREE.InstancedBufferAttribute(
      Float32Array.from({ length: RIDGE_ROWS_MAX }, (_, i) => i), 1));
    geometry.instanceCount = 0;
    this.geometry = geometry;

    this.material = new THREE.ShaderMaterial({
      vertexShader: RIDGE_VERTEX,
      fragmentShader: RIDGE_FRAGMENT,
      side: THREE.DoubleSide,
      // Ridges are drawn back to front, so what a peak covers still shows through its face.
      transparent: true,
      uniforms: {
        uField: { value: this.texture },
        uFirstColumn: { value: 0 },
        uColumns: { value: RIDGE_COLUMNS },
        uRows: { value: 1 },
        uSpacing: { value: 1 },
        uHeight: { value: 1 },
        uDrop: { value: RIDGE_DROP },
        uCeiling: { value: 1 },
        uLog: { value: false },
        uLinePx: { value: 1.6 * dpr },
        uSelected: { value: -1 },
        uHovered: { value: -1 },
        uHeatWarning: { value: HEAT_WARNING },
        uBackground: { value: screenColor(SCENE_BACKGROUND) },
        uCalm: { value: screenColor(HEAT_COLORS.calm) },
        uWarning: { value: screenColor(HEAT_COLORS.warning) },
        uCritical: { value: screenColor(HEAT_COLORS.critical) },
      },
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  /** Brings the scene in line with the field, the options and the canvas size. */
  private syncScene(): void {
    const { width, height } = this.size;
    const rows = this.field.rows.length;
    const rect = screenRect(width, height, this.options.topInset);
    this.layout = layoutRidges(rows, rect.right - rect.left, rect.bottom - rect.top);
    if (this.hover && this.hover.row >= rows) this.hover = null;
    if (this.geometry) this.geometry.instanceCount = rows;
    if (this.material) {
      const u = this.material.uniforms;
      u.uFirstColumn.value = this.field.firstColumn;
      u.uRows.value = rows;
      u.uSpacing.value = this.layout.spacing;
      u.uHeight.value = this.layout.height;
      u.uCeiling.value = this.field.ceiling;
      u.uLog.value = this.options.scaleMode === 'log';
      this.texture.needsUpdate = true;
    }
    if (!this.cameraTouched && this.controls) {
      const target = fitCamera(this.camera, this.options.cameraMode, this.layout, rows, this.size, rect);
      this.controls.target.copy(target);
      const distance = this.camera.position.distanceTo(target);
      this.controls.minDistance = distance * 0.25;
      this.controls.maxDistance = distance * 2;
      this.controls.update();
    }
    this.reportRidges();
    this.requestRender();
  }

  private reportRidges(): void {
    const summary = this.field.summary;
    if (!this.ridgesCb || sameRidges(this.lastSummary, summary)) return;
    this.lastSummary = summary;
    this.ridgesCb(summary);
  }

  private readonly requestRender = (): void => {
    if (this.frame !== null || !this.renderer) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.render();
    });
  };

  private render(): void {
    if (!this.renderer || !this.material) return;
    this.material.uniforms.uSelected.value = findRow(this.field.rows, this.options);
    this.material.uniforms.uHovered.value = this.hover?.row ?? -1;
    this.renderer.render(this.scene, this.camera);
    this.drawOverlay();
  }

  private project(x: number, y: number, z: number): Point {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.width, y: ((1 - v.y) / 2) * this.size.height };
  }

  private drawOverlay(): void {
    const ctx = this.overlay?.getContext('2d');
    if (!ctx || !this.renderer) return;
    const dpr = this.renderer.getPixelRatio();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.size.width, this.size.height);
    const rows = this.field.rows;
    if (rows.length === 0) return;
    const z = (row: number) => rowDepth(row, rows.length, this.layout.spacing);
    const front = z(rows.length - 1);
    const hover = this.hover;
    const x = hover ? columnX(hover.column) : 0;
    const h = hover ? this.field.heightAt(hover.row, hover.column) : null;
    drawAnnotations(ctx, {
      width: this.size.width,
      rows: rows.map((row, i) => ({
        row,
        start: this.project(-RIDGE_SPAN / 2, 0, z(i)),
        end: this.project(RIDGE_SPAN / 2, 0, z(i)),
      })),
      guides: timeGuides(this.field).map(g => ({
        at: this.project(columnX(g.column), -RIDGE_DROP, front), label: g.label,
      })),
      selected: findRow(rows, this.options),
      hovered: hover?.row ?? -1,
      crosshair: hover ? {
        from: this.project(x, 0, z(0)),
        to: this.project(x, -RIDGE_DROP, front),
        on: h === null ? null : this.project(x, h * this.layout.height, z(hover.row)),
      } : null,
    });
  }

  /**
   * The ridge under the pointer, as it is drawn: the first face the ray meets, else the nearest
   * line. Reading the floor under the pointer, as before, named a row behind the peak pointed at.
   */
  private pick(event: MouseEvent): { row: number; column: number } | null {
    const rows = this.field.rows.length;
    if (!this.renderer || rows === 0) return null;
    const box = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      -((event.clientY - box.top) / box.height) * 2 + 1), this.camera);
    const { origin, direction } = this.raycaster.ray;
    if (Math.abs(direction.z) < 1e-6) return null;
    let hit: { row: number; column: number; t: number } | null = null;
    let near: { row: number; column: number; gap: number } | null = null;
    for (let row = 0; row < rows; row++) {
      const t = (rowDepth(row, rows, this.layout.spacing) - origin.z) / direction.z;
      if (t <= 0) continue;
      const column = Math.round(((origin.x + direction.x * t) / RIDGE_SPAN + 0.5) * (RIDGE_COLUMNS - 1));
      if (column < 0 || column >= RIDGE_COLUMNS) continue;
      const y = origin.y + direction.y * t;
      const top = (this.field.heightAt(row, column) ?? 0) * this.layout.height;
      if (y <= top && y >= -RIDGE_DROP) {
        if (!hit || t < hit.t) hit = { row, column, t };
      } else {
        const gap = y > top ? y - top : -RIDGE_DROP - y;
        if (gap < this.layout.spacing && (!near || gap < near.gap)) near = { row, column, gap };
      }
    }
    const found = hit ?? near;
    return found && { row: found.row, column: found.column };
  }

  private readonly onPointerMove = (e: PointerEvent): void => {
    // A drag turns the scene; a tooltip chasing it would only be in the way.
    if (e.buttons !== 0) { this.clearHover(); return; }
    if (!this.hoverThrottle.shouldSample(e.clientX, e.clientY)) return;
    this.hover = this.pick(e);
    this.requestRender();
    this.hoverCb?.(this.hover && {
      ...entityAt(this.field, this.hover.row, this.hover.column), clientX: e.clientX, clientY: e.clientY,
    });
  };

  private clearHover(): void {
    if (!this.hover) return;
    this.hover = null;
    this.hoverCb?.(null);
    this.requestRender();
  }

  private readonly onPointerLeave = (): void => {
    this.hoverThrottle.reset();
    this.clearHover();
  };

  private pressedAt: Point | null = null;

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.pressedAt = { x: e.clientX, y: e.clientY };
  };

  private readonly onClick = (e: MouseEvent): void => {
    // The end of a drag is a click too, and must not select what it happened to end on.
    const from = this.pressedAt;
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 5) return;
    // The second click of a double-click: selecting opened the inspector and moved the scene.
    if (e.detail > 1) return;
    const hit = this.pick(e);
    this.lastPressedTopic = hit ? this.field.rows[hit.row].topic : null;
    if (hit) this.selectCb?.(entityAt(this.field, hit.row).entity);
  };

  private readonly onDoubleClick = (): void => {
    if (this.lastPressedTopic) this.toggleCb?.(this.lastPressedTopic);
  };

  private gesture = false;
  private readonly onGestureStart = (): void => { this.gesture = true; };
  private readonly onGestureEnd = (): void => { this.gesture = false; };

  private readonly onCameraChange = (): void => {
    // A plain click is a gesture that moves nothing. Taking it for one left the scene unfitted,
    // and running off the page, as soon as a ridge was selected and the inspector took its room.
    if (this.gesture) this.cameraTouched = true;
    this.requestRender();
  };

  private readonly onWebglContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLostCb?.();
  };

  dispose(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.controls?.dispose();
    const canvas = this.renderer?.domElement;
    canvas?.removeEventListener('pointermove', this.onPointerMove);
    canvas?.removeEventListener('pointerleave', this.onPointerLeave);
    canvas?.removeEventListener('pointerdown', this.onPointerDown);
    canvas?.removeEventListener('click', this.onClick);
    canvas?.removeEventListener('dblclick', this.onDoubleClick);
    canvas?.removeEventListener('webglcontextlost', this.onWebglContextLost);
    canvas?.remove();
    this.overlay?.remove();
    this.overlay = null;
    this.texture.dispose();
    disposeObject3D(this.scene);
    this.renderer?.dispose();
    this.renderer = null;
  }
}
