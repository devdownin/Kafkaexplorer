// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
import {
  applyCameraPreset,
  CameraTransition,
  computeCameraPresetPosition,
  createBloomRig,
  createPointerHoverThrottle,
  createTextSprite,
  LABEL_WIDTH,
  disposeObject3D,
  type BloomRig,
} from '../webglSupport';
import { DataTextureRingBuffer, TOPOGRAPHY_MAX_ROWS, TOPOGRAPHY_WIDTH } from './DataTextureRingBuffer';
import { TOPOGRAPHY_RIDGE_FRAGMENT, TOPOGRAPHY_RIDGE_VERTEX } from './topographyShaders';

const RIDGE_SPAN_X = 32;
const RIDGE_SEGMENTS_X = 127;
const RIDGE_HEIGHT_SCALE = 5.4;

/**
 * Thermal Topography 3D (Joy Plot / Ridge Map) renderer:
 * - Single-draw-call InstancedMesh driven by a 128x512 RGBA DataTexture
 * - Vertex Displacement (Throughput) + Thermal Neon Fragment LUT (Consumer Lag)
 * - Dark opaque occlusion skirts + 3D temporal crosshair plane + double-click drill-down to Aqueduct
 */
export class ThermalTopographyRenderer implements IKafkaVisualizerRenderer {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 260);
  private controls: OrbitControls | null = null;
  private bloomRig: BloomRig | null = null;

  private ring = new DataTextureRingBuffer(TOPOGRAPHY_WIDTH, TOPOGRAPHY_MAX_ROWS);
  private texture: THREE.DataTexture;
  private ridgeMesh: THREE.InstancedMesh | null = null;
  private ridgeMaterial: THREE.ShaderMaterial | null = null;
  private crosshairPlane: THREE.Mesh | null = null;
  private selectionBar: THREE.Mesh | null = null;
  private hitPlane: THREE.Mesh | null = null;
  private labelsGroup = new THREE.Group();
  private lastLabelSignature = '';
  private cameraTransition = new CameraTransition();
  private hasInitializedCamera = false;

  private lastHistory: CompactTopographyTick[] = [];
  private options: VisualizerOptions = {
    performanceMode: false,
    paused: false,
    cameraMode: 'ISOMETRIC',
    topographySort: 'topic',
    scaleMode: 'log',
    focusRebalance: false,
    maxTopics: 32,
  };

  private selectCb: ((entity: SelectedEntity | null) => void) | null = null;
  private hoverCb: ((hover: HoveredEntity | null) => void) | null = null;
  private drillDownCb: ((topic: string) => void) | null = null;
  private fpsCb: ((fps: number) => void) | null = null;
  private contextLostCb: (() => void) | null = null;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private hoverThrottle = createPointerHoverThrottle(32, 4);
  private rafId: number | null = null;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private needsRender = true;
  private zSpacing = 0.72;

  constructor() {
    this.texture = new THREE.DataTexture(
      this.ring.data,
      TOPOGRAPHY_WIDTH,
      TOPOGRAPHY_MAX_ROWS,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.needsUpdate = true;
  }

  mount(container: HTMLElement): void {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.scene.background = new THREE.Color('#050810');
    this.scene.fog = new THREE.FogExp2('#050810', 0.011);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    applyCameraPreset(this.camera, this.options.cameraMode, 34);

    const controls = new OrbitControls(this.camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 10;
    controls.maxDistance = 120;
    controls.addEventListener('change', this.markDirty);
    controls.addEventListener('start', this.onControlsStart);
    this.controls = controls;

    this.bloomRig = createBloomRig(renderer, this.scene, this.camera, w, h, {
      threshold: 0.7,
      strength: 0.6,
      radius: 0.35,
    });

    const grid = new THREE.GridHelper(64, 32, '#10223d', '#091224');
    grid.position.y = -0.02;
    this.scene.add(grid);

    this.buildRidgeMesh();
    this.buildCrosshairAndHitPlane();
    this.selectionBar = new THREE.Mesh(
      new THREE.BoxGeometry(RIDGE_SPAN_X + 0.6, 0.09, 0.16),
      new THREE.MeshBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0.9 }),
    );
    this.selectionBar.visible = false;
    this.scene.add(this.selectionBar);
    this.scene.add(this.labelsGroup);

    renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    renderer.domElement.addEventListener('pointerleave', this.onPointerLeave);
    renderer.domElement.addEventListener('click', this.onClick);
    renderer.domElement.addEventListener('dblclick', this.onDoubleClick);
    renderer.domElement.addEventListener('webglcontextlost', this.onWebglContextLost);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.clock.start();
    if (!document.hidden) {
      this.animate();
    }
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer?.setSize(w, h);
    this.bloomRig?.resize(w, h);
    this.needsRender = true;
  }

  updateTopology(_topology: FlowTopology): void {
    // Topology rows are driven directly by compact telemetry ticks / history
  }

  pushHistory(history: CompactTopographyTick[]): void {
    this.lastHistory = history;
    this.ring.loadHistory(
      history,
      this.options.topographySort,
      this.options.scaleMode,
      this.options.topographyAggregate ?? 'auto',
      this.options.expandedTopic ?? null,
    );
    this.syncUniforms();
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
    this.syncUniforms();
  }

  setCameraMode(mode: CameraMode): void {
    this.options.cameraMode = mode;
    const depth = Math.max(14, this.ring.rowCount * this.zSpacing);
    const dist = Math.min(75, Math.max(26, depth * 1.15 + 14));
    const target = new THREE.Vector3(0, 1.5, 0);
    if (!this.hasInitializedCamera) {
      applyCameraPreset(this.camera, mode, dist, target);
      this.controls?.target.copy(target);
      this.controls?.update();
      this.hasInitializedCamera = true;
    } else {
      const toPos = computeCameraPresetPosition(mode, dist, target);
      this.cameraTransition.start(
        this.camera.position,
        this.controls?.target ?? target,
        toPos,
        target,
        0.32,
      );
    }
    this.needsRender = true;
  }

  setOptions(options: Partial<VisualizerOptions>): void {
    const prevCameraMode = this.options.cameraMode;
    const reloadNeeded = (options.topographySort !== undefined && options.topographySort !== this.options.topographySort)
      || (options.scaleMode !== undefined && options.scaleMode !== this.options.scaleMode)
      || (options.topographyAggregate !== undefined && options.topographyAggregate !== this.options.topographyAggregate)
      || (options.expandedTopic !== undefined && options.expandedTopic !== this.options.expandedTopic);
    const selectionChanged = (options.selectedTopic !== undefined && options.selectedTopic !== this.options.selectedTopic)
      || (options.selectedPartitionId !== undefined && options.selectedPartitionId !== this.options.selectedPartitionId);
    this.options = { ...this.options, ...options };
    this.needsRender = true;
    if (options.cameraMode !== undefined && options.cameraMode !== prevCameraMode) {
      this.setCameraMode(options.cameraMode);
    }
    if (reloadNeeded && this.lastHistory.length > 0) {
      this.ring.loadHistory(
        this.lastHistory,
        this.options.topographySort,
        this.options.scaleMode,
        this.options.topographyAggregate ?? 'auto',
        this.options.expandedTopic ?? null,
      );
      this.syncUniforms();
    } else if (selectionChanged) {
      this.syncSelectionHighlight();
    }
  }

  onSelectEntity(callback: (entity: SelectedEntity | null) => void): void {
    this.selectCb = callback;
  }

  onHoverEntity(callback: (hover: HoveredEntity | null) => void): void {
    this.hoverCb = callback;
  }

  onDrillDownTopic(callback: (topic: string) => void): void {
    this.drillDownCb = callback;
  }

  onFpsSample(callback: (fps: number) => void): void {
    this.fpsCb = callback;
  }

  onContextLost(callback: () => void): void {
    this.contextLostCb = callback;
  }

  captureDataUrl(): string | null {
    if (!this.renderer) return null;
    if (!this.options.performanceMode && this.bloomRig) {
      this.bloomRig.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    return this.renderer.domElement.toDataURL('image/png');
  }

  private buildRidgeMesh(): void {
    // 1 vertical strip ribbon (128 columns x 1 height segment) instanced up to 512 rows
    const geo = new THREE.PlaneGeometry(RIDGE_SPAN_X, 1, RIDGE_SEGMENTS_X, 1);
    const rowIndices = new Float32Array(TOPOGRAPHY_MAX_ROWS);
    for (let i = 0; i < TOPOGRAPHY_MAX_ROWS; i++) rowIndices[i] = i;
    geo.setAttribute('aRowIndex', new THREE.InstancedBufferAttribute(rowIndices, 1));

    this.ridgeMaterial = new THREE.ShaderMaterial({
      vertexShader: TOPOGRAPHY_RIDGE_VERTEX,
      fragmentShader: TOPOGRAPHY_RIDGE_FRAGMENT,
      uniforms: {
        uHeightHeatTex: { value: this.texture },
        uTimeOffset: { value: 0 },
        uMaxRows: { value: TOPOGRAPHY_MAX_ROWS },
        uRowCount: { value: Math.max(1, this.ring.rowCount) },
        uHeightScale: { value: RIDGE_HEIGHT_SCALE },
        uZSpacing: { value: this.zSpacing },
        uTime: { value: 0 },
      },
      side: THREE.DoubleSide,
      depthWrite: true,
    });

    this.ridgeMesh = new THREE.InstancedMesh(geo, this.ridgeMaterial, TOPOGRAPHY_MAX_ROWS);
    this.ridgeMesh.count = Math.max(0, this.ring.rowCount);
    this.ridgeMesh.frustumCulled = false;
    const identity = new THREE.Matrix4();
    for (let i = 0; i < TOPOGRAPHY_MAX_ROWS; i++) this.ridgeMesh.setMatrixAt(i, identity);
    this.ridgeMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.ridgeMesh);
  }

  private buildCrosshairAndHitPlane(): void {
    const crossGeo = new THREE.PlaneGeometry(0.08, RIDGE_HEIGHT_SCALE + 1.5);
    crossGeo.rotateY(Math.PI / 2);
    const crossMat = new THREE.MeshBasicMaterial({
      color: '#00f0ff',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.crosshairPlane = new THREE.Mesh(crossGeo, crossMat);
    this.crosshairPlane.visible = false;
    this.scene.add(this.crosshairPlane);

    const hitGeo = new THREE.PlaneGeometry(RIDGE_SPAN_X, 80);
    hitGeo.rotateX(-Math.PI / 2);
    this.hitPlane = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
    this.scene.add(this.hitPlane);
  }

  private syncUniforms(): void {
    this.texture.needsUpdate = true;
    const count = this.ring.rowCount;
    this.zSpacing = count > 80 ? 0.32 : count > 36 ? 0.5 : 0.72;
    if (this.ridgeMesh) {
      this.ridgeMesh.count = count;
    }
    if (this.ridgeMaterial) {
      this.ridgeMaterial.uniforms.uTimeOffset.value = this.ring.timeOffset;
      this.ridgeMaterial.uniforms.uRowCount.value = Math.max(1, count);
      this.ridgeMaterial.uniforms.uZSpacing.value = this.zSpacing;
    }
    if (this.crosshairPlane) {
      const depth = Math.max(6, count * this.zSpacing);
      this.crosshairPlane.scale.set(1, 1, depth / 0.08);
    }
    this.syncTopicLabels();
    this.syncSelectionHighlight();
    this.needsRender = true;
  }

  private syncSelectionHighlight(): void {
    if (!this.selectionBar) return;
    const topic = this.options.selectedTopic;
    if (!topic || this.ring.rowCount === 0) {
      this.selectionBar.visible = false;
      this.needsRender = true;
      return;
    }
    const rows = this.ring.rows;
    const partId = this.options.selectedPartitionId;
    const idx = rows.findIndex(r => r.topic === topic && (partId == null || r.aggregated || r.partitionId === partId));
    if (idx < 0) {
      this.selectionBar.visible = false;
    } else {
      const z = (idx - (rows.length - 1) * 0.5) * this.zSpacing;
      this.selectionBar.position.set(0, 0.08, z);
      this.selectionBar.visible = true;
    }
    this.needsRender = true;
  }

  private syncTopicLabels(): void {
    const rows = this.ring.rows;
    const seen = new Map<string, { firstRow: number; aggregated: boolean }>();
    for (let i = 0; i < rows.length; i++) {
      if (!seen.has(rows[i].topic)) {
        seen.set(rows[i].topic, { firstRow: i, aggregated: rows[i].aggregated });
      }
    }
    const entries = [...seen.entries()].slice(0, 12);
    const sig = `${rows.length}|${this.zSpacing}|${entries.map(([t, v]) => `${t}:${v.firstRow}:${v.aggregated ? 1 : 0}`).join(',')}`;
    if (sig === this.lastLabelSignature) return;
    this.lastLabelSignature = sig;

    disposeObject3D(this.labelsGroup);
    this.labelsGroup.clear();
    const halfRows = (rows.length - 1) * 0.5;
    for (const [topic, info] of entries) {
      const text = info.aggregated ? `${topic} (all)` : topic;
      const sprite = createTextSprite(text, info.aggregated ? '#ff9900' : '#00f0ff', LABEL_WIDTH);
      if (!sprite) continue;
      const z = (info.firstRow - halfRows) * this.zSpacing;
      sprite.position.set(-RIDGE_SPAN_X / 2 - 2.4, 0.85, z);
      this.labelsGroup.add(sprite);
    }
  }

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.1, this.clock.getDelta());
    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      this.fpsCb?.(Math.round(this.fpsFrames / this.fpsAccum));
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
    if (!this.options.paused) {
      this.elapsed += dt;
      if (this.ridgeMaterial) {
        this.ridgeMaterial.uniforms.uTime.value = this.elapsed;
      }
      this.needsRender = true;
    }
    if (this.cameraTransition.step(dt, this.camera, this.controls?.target)) {
      this.needsRender = true;
    }
    this.controls?.update();
    if (this.renderer && this.needsRender) {
      this.needsRender = false;
      if (!this.options.performanceMode && this.bloomRig) {
        this.bloomRig.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }
  };

  private onControlsStart = (): void => {
    this.cameraTransition.cancel();
  };

  private markDirty = (): void => {
    this.needsRender = true;
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else if (this.renderer && this.rafId === null) {
      this.clock.getDelta();
      this.needsRender = true;
      this.animate();
    }
  };

  private pickPoint(event: PointerEvent | MouseEvent): { entity: SelectedEntity; x: number; ts: number } | null {
    if (!this.renderer || !this.hitPlane || this.ring.rowCount === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.hitPlane, false);
    if (hits.length === 0) return null;

    const pt = hits[0].point;
    const fracX = (pt.x + RIDGE_SPAN_X / 2) / RIDGE_SPAN_X;
    if (fracX < 0 || fracX > 1) return null;
    const rowFloat = pt.z / this.zSpacing + (this.ring.rowCount - 1) * 0.5;
    const row = Math.round(rowFloat);
    if (row < 0 || row >= this.ring.rowCount) return null;

    const meta = this.ring.rows[row];
    if (!meta) return null;
    const ts = this.ring.timestampAtFraction(fracX);
    return {
      x: pt.x,
      ts,
      entity: {
        kind: 'partition',
        topic: meta.topic,
        partitionId: meta.aggregated ? undefined : meta.partitionId,
        aggregated: meta.aggregated,
        producerRateMsgPerSec: meta.latestRate,
        lagOffsets: meta.latestLag,
        isrCount: meta.underReplicated ? 1 : 3,
        replicaCount: 3,
      },
    };
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.hoverThrottle.shouldSample(e.clientX, e.clientY)) return;
    const hit = this.pickPoint(e);
    if (this.crosshairPlane) {
      this.crosshairPlane.visible = Boolean(hit);
      if (hit) this.crosshairPlane.position.set(hit.x, (RIDGE_HEIGHT_SCALE + 1.5) * 0.5, 0);
      this.needsRender = true;
    }
    this.hoverCb?.(hit ? { entity: hit.entity, clientX: e.clientX, clientY: e.clientY, timestampMs: hit.ts } : null);
  };

  private onPointerLeave = (): void => {
    this.hoverThrottle.reset();
    if (this.crosshairPlane) {
      this.crosshairPlane.visible = false;
      this.needsRender = true;
    }
    this.hoverCb?.(null);
  };

  private onClick = (e: MouseEvent): void => {
    const hit = this.pickPoint(e);
    if (hit) this.selectCb?.(hit.entity);
  };

  private onDoubleClick = (e: MouseEvent): void => {
    const hit = this.pickPoint(e);
    if (hit) this.drillDownCb?.(hit.entity.topic);
  };

  private onWebglContextLost = (e: Event): void => {
    e.preventDefault();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.contextLostCb?.();
  };

  dispose(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.controls?.removeEventListener('change', this.markDirty);
    this.controls?.removeEventListener('start', this.onControlsStart);
    if (this.renderer) {
      this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
      this.renderer.domElement.removeEventListener('pointerleave', this.onPointerLeave);
      this.renderer.domElement.removeEventListener('click', this.onClick);
      this.renderer.domElement.removeEventListener('dblclick', this.onDoubleClick);
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onWebglContextLost);
      this.renderer.domElement.remove();
    }
    this.controls?.dispose();
    this.bloomRig?.dispose();
    this.texture.dispose();
    disposeObject3D(this.scene);
    this.renderer?.dispose();
    this.renderer = null;
  }
}
