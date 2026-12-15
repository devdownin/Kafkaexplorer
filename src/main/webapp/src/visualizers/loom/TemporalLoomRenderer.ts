// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type {
  CameraMode,
  FlowTelemetryTick,
  FlowTopology,
  HoveredEntity,
  IKafkaVisualizerRenderer,
  SelectedEntity,
  VisualizerOptions,
} from '../types';
import { computeBackpressure, lerp, normalizeThroughput } from '../visualizerLogic';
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
import {
  LOOM_CLOTH_FRAGMENT,
  LOOM_CLOTH_VERTEX,
  LOOM_LENGTH,
  LOOM_MAX_THREADS,
  LOOM_THREAD_FRAGMENT,
  LOOM_THREAD_VERTEX,
} from './loomShaders';

const TOPIC_NEON_PALETTE = [
  '#00F0FF', // Cyan
  '#A855F7', // Violet
  '#FF9900', // Amber
  '#FF3366', // Crimson
  '#22C55E', // Emerald
  '#38BDF8', // Sky
];

interface ThreadMeta {
  index: number;
  topic: string;
  partitionId: number;
  z: number;
  cleanupPolicy: string;
  retentionMs: number | null;
  targetLag: number;
  currentLag: number;
  targetRebalance: number;
  currentRebalance: number;
  targetRate: number;
  currentRate: number;
  targetConsumeRate: number;
  currentConsumeRate: number;
  entity: SelectedEntity;
  consumerEntity: SelectedEntity;
}

/**
 * Temporal Loom (Métier à Tisser Temporel) 3D renderer:
 * - GPU standing-wave vibrating warp threads (Lag -> tension & warm hue)
 * - Transverse shockwaves on consumer group REBALANCING + "Focus Rebalance" filter
 * - Animated Consumer Group Heddle frames & high-speed Ingestion Shuttles
 * - Rotating Compacted Cloth Beam cylinder with procedural cross-hatch weave shader
 */
/** Far enough that the topic labels at the threads' ends stay in frame (28 cut them off). */
const LOOM_CAMERA_DISTANCE = 36;
// The loom's nearest threads sit close to the camera, so the shared width reads oversized there.
const LOOM_LABEL_WIDTH = LABEL_WIDTH * 0.6;

export class TemporalLoomRenderer implements IKafkaVisualizerRenderer {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  private controls: OrbitControls | null = null;
  private bloomRig: BloomRig | null = null;

  private rootGroup = new THREE.Group();
  private threadMaterial: THREE.ShaderMaterial | null = null;
  private clothMaterial: THREE.ShaderMaterial | null = null;
  private clothBeam: THREE.Mesh | null = null;
  private selectionBar: THREE.Mesh | null = null;
  private heddles: THREE.Group[] = [];
  private shuttles: THREE.Mesh[] = [];
  private pickables: THREE.Object3D[] = [];
  private cameraTransition = new CameraTransition();
  private hasInitializedCamera = false;

  private topology: FlowTopology | null = null;
  private threads: ThreadMeta[] = [];
  private options: VisualizerOptions = {
    performanceMode: false,
    paused: false,
    cameraMode: 'ISOMETRIC',
    topographySort: 'topic',
    scaleMode: 'log',
    focusRebalance: false,
    maxTopics: 6,
  };

  private selectCb: ((entity: SelectedEntity | null) => void) | null = null;
  private hoverCb: ((hover: HoveredEntity | null) => void) | null = null;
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

  private readonly uLag = new Float32Array(LOOM_MAX_THREADS);
  private readonly uRebalance = new Float32Array(LOOM_MAX_THREADS);
  private readonly uThreadZ = new Float32Array(LOOM_MAX_THREADS);
  private readonly uDimmed = new Float32Array(LOOM_MAX_THREADS);
  private readonly uCompactionMask = new Float32Array(6);

  mount(container: HTMLElement): void {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.scene.background = new THREE.Color('#070A13');
    this.scene.fog = new THREE.FogExp2('#070A13', 0.015);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    applyCameraPreset(this.camera, this.options.cameraMode, 28);

    const controls = new OrbitControls(this.camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 8;
    controls.maxDistance = 85;
    controls.addEventListener('change', this.markDirty);
    controls.addEventListener('start', this.onControlsStart);
    this.controls = controls;

    this.bloomRig = createBloomRig(renderer, this.scene, this.camera, w, h, {
      threshold: 0.62,
      strength: 0.78,
      radius: 0.38,
    });

    this.scene.add(new THREE.AmbientLight('#9cb8e8', 0.65));
    const keyLight = new THREE.DirectionalLight('#d8ebff', 1.15);
    keyLight.position.set(14, 24, 16);
    this.scene.add(keyLight);

    const grid = new THREE.GridHelper(60, 30, '#16243d', '#0b1322');
    grid.position.y = -2.2;
    this.scene.add(grid);
    this.selectionBar = new THREE.Mesh(
      new THREE.BoxGeometry(LOOM_LENGTH + 0.4, 0.06, 0.24),
      new THREE.MeshBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0.65 }),
    );
    this.selectionBar.visible = false;
    this.scene.add(this.selectionBar);
    this.scene.add(this.rootGroup);

    renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    renderer.domElement.addEventListener('pointerleave', this.onPointerLeave);
    renderer.domElement.addEventListener('click', this.onClick);
    renderer.domElement.addEventListener('webglcontextlost', this.onWebglContextLost);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    if (this.topology) this.rebuildScene(this.topology);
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

  updateTopology(topology: FlowTopology): void {
    this.topology = topology;
    if (this.renderer) this.rebuildScene(topology);
  }

  pushTelemetryTick(tick: FlowTelemetryTick): void {
    const byTopic = new Map(tick.topics.map(t => [t.name, t]));
    for (const th of this.threads) {
      const t = byTopic.get(th.topic);
      const p = t?.partitions.find(pt => pt.id === th.partitionId);
      if (!t || !p) continue;
      const lead = p.consumers[0];
      const maxLag = p.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0);
      const isRebal = p.consumers.some(c => c.status === 'REBALANCING' || c.state.includes('REBALANCE'));

      th.targetLag = computeBackpressure(maxLag);
      th.targetRebalance = isRebal ? 1 : 0;
      th.targetRate = normalizeThroughput(p.producerRateMsgPerSec, this.options.scaleMode);
      th.targetConsumeRate = normalizeThroughput(lead?.consumeRateMsgPerSec ?? 0, 'log');
      th.entity = {
        kind: 'partition',
        topic: th.topic,
        partitionId: th.partitionId,
        leaderBrokerId: p.leaderBrokerId,
        isrCount: p.isrCount,
        replicaCount: p.replicaCount,
        producerRateMsgPerSec: p.producerRateMsgPerSec,
        lagOffsets: maxLag,
        lagDelayMs: lead?.lagDelayMs ?? null,
        consumerState: lead?.state ?? 'STABLE',
        cleanupPolicy: t.cleanupPolicy,
        retentionMs: th.retentionMs,
      };
      th.consumerEntity = {
        kind: 'consumer',
        topic: th.topic,
        partitionId: th.partitionId,
        groupId: lead?.groupId ?? 'no-consumer',
        lagOffsets: maxLag,
        consumeRateMsgPerSec: lead?.consumeRateMsgPerSec ?? 0,
        consumerState: lead?.state ?? 'STABLE',
      };
    }
    // Paused means replaying: nothing interpolates then, so the replayed tick lands at once.
    if (this.options.paused) this.applyTargetsNow();
  }

  private applyTargetsNow(): void {
    for (const th of this.threads) {
      th.currentLag = th.targetLag;
      th.currentRebalance = th.targetRebalance;
      th.currentRate = th.targetRate;
      th.currentConsumeRate = th.targetConsumeRate;
      this.uLag[th.index] = th.currentLag;
      this.uRebalance[th.index] = th.currentRebalance;
      this.uDimmed[th.index] = this.options.focusRebalance && th.currentRebalance < 0.2 ? 1.0 : 0.0;
    }
    this.needsRender = true;
  }

  setCameraMode(mode: CameraMode): void {
    this.options.cameraMode = mode;
    const origin = new THREE.Vector3(0, 0, 0);
    if (!this.hasInitializedCamera) {
      applyCameraPreset(this.camera, mode, LOOM_CAMERA_DISTANCE, origin);
      this.controls?.target.copy(origin);
      this.controls?.update();
      this.hasInitializedCamera = true;
    } else {
      const toPos = computeCameraPresetPosition(mode, LOOM_CAMERA_DISTANCE, origin);
      this.cameraTransition.start(
        this.camera.position,
        this.controls?.target ?? origin,
        toPos,
        origin,
        0.32,
      );
    }
    this.needsRender = true;
  }

  setOptions(options: Partial<VisualizerOptions>): void {
    const prevMax = this.options.maxTopics;
    const prevCameraMode = this.options.cameraMode;
    const selectionChanged = (options.selectedTopic !== undefined && options.selectedTopic !== this.options.selectedTopic)
      || (options.selectedPartitionId !== undefined && options.selectedPartitionId !== this.options.selectedPartitionId);
    this.options = { ...this.options, ...options };
    this.needsRender = true;
    if (options.cameraMode !== undefined && options.cameraMode !== prevCameraMode) {
      this.setCameraMode(options.cameraMode);
    }
    if (options.maxTopics !== undefined && options.maxTopics !== prevMax && this.topology) {
      this.rebuildScene(this.topology);
    } else if (selectionChanged) {
      this.syncSelectionHighlight();
    }
  }

  onSelectEntity(callback: (entity: SelectedEntity | null) => void): void { this.selectCb = callback; }
  onHoverEntity(callback: (hover: HoveredEntity | null) => void): void { this.hoverCb = callback; }
  onFpsSample(callback: (fps: number) => void): void { this.fpsCb = callback; }
  onContextLost(callback: () => void): void { this.contextLostCb = callback; }

  captureDataUrl(): string | null {
    if (!this.renderer) return null;
    if (!this.options.performanceMode && this.bloomRig) {
      this.bloomRig.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    return this.renderer.domElement.toDataURL('image/png');
  }

  private rebuildScene(topology: FlowTopology): void {
    disposeObject3D(this.rootGroup);
    this.rootGroup.clear();
    this.heddles = [];
    this.shuttles = [];
    this.pickables = [];
    this.threads = [];

    const shownTopics = topology.topics.slice(0, Math.min(6, Math.max(1, this.options.maxTopics)));
    const threadColors: THREE.Color[] = [];
    let cursorZ = 0;
    const threadSpacing = 0.42;
    const topicGap = 0.85;

    const topicCenters: { name: string; color: string; zCenter: number }[] = [];
    this.uCompactionMask.fill(0);
    shownTopics.forEach((topic, tIdx) => {
      if (tIdx < 6) {
        this.uCompactionMask[tIdx] = topic.cleanupPolicy.includes('compact') ? 1.0 : 0.0;
      }
      const hex = TOPIC_NEON_PALETTE[tIdx % TOPIC_NEON_PALETTE.length];
      const color = new THREE.Color(hex);
      const cap = Math.min(topic.partitions.length, 8, LOOM_MAX_THREADS - this.threads.length);
      const startZ = cursorZ;
      for (let i = 0; i < cap; i++) {
        const part = topic.partitions[i];
        this.threads.push({
          index: this.threads.length,
          topic: topic.name,
          partitionId: part.id,
          z: cursorZ,
          cleanupPolicy: topic.cleanupPolicy,
          retentionMs: topic.retentionMs,
          targetLag: 0, currentLag: 0,
          targetRebalance: 0, currentRebalance: 0,
          targetRate: 0.2, currentRate: 0.2,
          targetConsumeRate: 0.2, currentConsumeRate: 0.2,
          entity: {
            kind: 'partition', topic: topic.name, partitionId: part.id,
            cleanupPolicy: topic.cleanupPolicy, retentionMs: topic.retentionMs,
          },
          consumerEntity: { kind: 'consumer', topic: topic.name, partitionId: part.id, groupId: 'consumer' },
        });
        threadColors.push(color);
        cursorZ += threadSpacing;
      }
      if (cap > 0) {
        const endZ = cursorZ - threadSpacing;
        topicCenters.push({ name: topic.name, color: hex, zCenter: (startZ + endZ) * 0.5 });
      }
      cursorZ += topicGap;
    });

    const totalDepth = Math.max(4, cursorZ - topicGap);
    const offset = totalDepth / 2;
    for (const th of this.threads) {
      th.z -= offset;
      this.uThreadZ[th.index] = th.z;
    }

    const halfLen = LOOM_LENGTH / 2;

    for (const tc of topicCenters) {
      const label = createTextSprite(tc.name, tc.color, LOOM_LABEL_WIDTH);
      if (label) {
        // Over the threads' near end rather than past it: past it, the default camera cut every
        // label at the right edge of the canvas.
        label.position.set(halfLen - LOOM_LABEL_WIDTH / 2 - 0.5, 1.6, tc.zCenter - offset);
        this.rootGroup.add(label);
      }
    }

    // 1. Compacted Cloth Beam cylinder on the left (-X)
    const beamGeo = new THREE.CylinderGeometry(1.15, 1.15, totalDepth + 1.6, 28, 1);
    beamGeo.rotateX(Math.PI / 2);
    this.clothMaterial = new THREE.ShaderMaterial({
      vertexShader: LOOM_CLOTH_VERTEX,
      fragmentShader: LOOM_CLOTH_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uCompactionMask: { value: this.uCompactionMask },
      },
    });
    this.clothBeam = new THREE.Mesh(beamGeo, this.clothMaterial);
    this.clothBeam.position.set(-halfLen - 1.15, 0, 0);
    this.clothBeam.userData = { pickKind: 'compaction' };
    this.rootGroup.add(this.clothBeam);
    this.pickables.push(this.clothBeam);

    const beamLabel = createTextSprite('COMPACTION BEAM', '#a855f7', LABEL_WIDTH * 0.85);
    if (beamLabel) {
      beamLabel.position.set(-halfLen - 1.15, 1.85, 0);
      this.rootGroup.add(beamLabel);
    }

    // 2. Weft Ingestion Reed bar on the right (+X)
    const reedGeo = new THREE.BoxGeometry(0.45, 1.5, totalDepth + 1.6);
    const reedMat = new THREE.MeshStandardMaterial({
      color: '#1f2e47', metalness: 0.8, roughness: 0.25, emissive: '#0a3358', emissiveIntensity: 0.4,
    });
    const reed = new THREE.Mesh(reedGeo, reedMat);
    reed.position.set(halfLen + 0.25, 0, 0);
    this.rootGroup.add(reed);

    // 3. Consumer Group Heddle frames (3 metallic vertical frames spanning the warp)
    const heddleMat = new THREE.MeshStandardMaterial({
      color: '#3c5378', metalness: 0.75, roughness: 0.25, emissive: '#1e40af', emissiveIntensity: 0.35,
    });
    for (let h = 0; h < 3; h++) {
      const frame = new THREE.Group();
      const x = -3.2 + h * 3.2;
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, totalDepth + 1.4), heddleMat);
      topBar.position.y = 1.45;
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, totalDepth + 1.4), heddleMat);
      botBar.position.y = -1.45;
      const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.0, 0.18), heddleMat);
      leftPost.position.z = -(totalDepth + 1.3) / 2;
      const rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.0, 0.18), heddleMat);
      rightPost.position.z = (totalDepth + 1.3) / 2;
      topBar.userData = { pickKind: 'heddle', heddleIndex: h };
      frame.add(topBar, botBar, leftPost, rightPost);
      frame.position.set(x, 0, 0);
      this.rootGroup.add(frame);
      this.heddles.push(frame);
      this.pickables.push(topBar);
    }

    // 4. Data Shuttles gliding along the ingestion reed
    const shuttleGeo = new THREE.CapsuleGeometry(0.14, 0.55, 6, 10);
    shuttleGeo.rotateX(Math.PI / 2);
    for (let s = 0; s < 4; s++) {
      const shuttle = new THREE.Mesh(
        shuttleGeo,
        new THREE.MeshStandardMaterial({
          color: '#ffffff', emissive: TOPIC_NEON_PALETTE[s % TOPIC_NEON_PALETTE.length], emissiveIntensity: 1.4,
        }),
      );
      shuttle.position.set(halfLen - 0.35, 0.45 + (s % 2) * 0.2, 0);
      this.rootGroup.add(shuttle);
      this.shuttles.push(shuttle);
    }

    // 5. GPU Instanced Warp Threads (32 segments along X)
    if (this.threads.length > 0) {
      const ribbonGeo = new THREE.PlaneGeometry(LOOM_LENGTH, 0.085, 32, 1);
      const threadIndices = new Float32Array(this.threads.length);
      const colorAttr = new Float32Array(this.threads.length * 3);
      for (let i = 0; i < this.threads.length; i++) {
        threadIndices[i] = i;
        colorAttr[i * 3] = threadColors[i].r;
        colorAttr[i * 3 + 1] = threadColors[i].g;
        colorAttr[i * 3 + 2] = threadColors[i].b;
      }
      ribbonGeo.setAttribute('aThreadIndex', new THREE.InstancedBufferAttribute(threadIndices, 1));
      ribbonGeo.setAttribute('aTopicColor', new THREE.InstancedBufferAttribute(colorAttr, 3));

      this.threadMaterial = new THREE.ShaderMaterial({
        vertexShader: LOOM_THREAD_VERTEX,
        fragmentShader: LOOM_THREAD_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uLag: { value: this.uLag },
          uRebalance: { value: this.uRebalance },
          uThreadZ: { value: this.uThreadZ },
          uDimmed: { value: this.uDimmed },
        },
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const mesh = new THREE.InstancedMesh(ribbonGeo, this.threadMaterial, this.threads.length);
      mesh.frustumCulled = false;
      const id = new THREE.Matrix4();
      for (let i = 0; i < this.threads.length; i++) mesh.setMatrixAt(i, id);
      mesh.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(mesh);

      // Invisible pickable hitboxes per thread for hover & click inspection
      const hitGeo = new THREE.BoxGeometry(LOOM_LENGTH, 0.32, threadSpacing * 0.9);
      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      for (const th of this.threads) {
        const hit = new THREE.Mesh(hitGeo, hitMat);
        hit.position.set(0, 0, th.z);
        hit.userData = { pickKind: 'thread', threadIndex: th.index };
        this.rootGroup.add(hit);
        this.pickables.push(hit);
      }
    }
    this.syncSelectionHighlight();
  }

  private syncSelectionHighlight(): void {
    if (!this.selectionBar) return;
    const topic = this.options.selectedTopic;
    if (!topic || this.threads.length === 0) {
      this.selectionBar.visible = false;
      this.needsRender = true;
      return;
    }
    const partId = this.options.selectedPartitionId;
    const th = this.threads.find(t => t.topic === topic && (partId == null || t.partitionId === partId));
    if (!th) {
      this.selectionBar.visible = false;
    } else {
      this.selectionBar.position.set(0, 0, th.z);
      this.selectionBar.visible = true;
    }
    this.needsRender = true;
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
      const alpha = Math.min(1, dt * 4.5);
      let avgConsume = 0;
      let avgRate = 0;

      for (const th of this.threads) {
        th.currentLag = lerp(th.currentLag, th.targetLag, alpha);
        th.currentRebalance = lerp(th.currentRebalance, th.targetRebalance, alpha);
        th.currentRate = lerp(th.currentRate, th.targetRate, alpha);
        th.currentConsumeRate = lerp(th.currentConsumeRate, th.targetConsumeRate, alpha);
        avgConsume += th.currentConsumeRate;
        avgRate += th.currentRate;

        this.uLag[th.index] = th.currentLag;
        this.uRebalance[th.index] = th.currentRebalance;
        this.uDimmed[th.index] = this.options.focusRebalance && th.currentRebalance < 0.2 ? 1.0 : 0.0;
      }

      const n = Math.max(1, this.threads.length);
      avgConsume /= n;
      avgRate /= n;

      if (this.clothBeam) {
        this.clothBeam.rotation.z += dt * (0.25 + avgRate * 0.8);
      }
      this.heddles.forEach((frame, i) => {
        frame.position.y = Math.sin(this.elapsed * (1.8 + avgConsume * 4.5) + i * 2.1) * 0.35;
      });
      const halfDepth = Math.max(3, (this.threads.length * 0.42) / 2);
      this.shuttles.forEach((shuttle, i) => {
        shuttle.position.z = Math.sin(this.elapsed * (2.2 + avgRate * 4.0) + i * 1.6) * halfDepth;
      });

      if (this.threadMaterial) this.threadMaterial.uniforms.uTime.value = this.elapsed;
      if (this.clothMaterial) this.clothMaterial.uniforms.uTime.value = this.elapsed;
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

  private pick(event: PointerEvent | MouseEvent): SelectedEntity | null {
    if (!this.renderer || this.pickables.length === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, false);
    if (hits.length === 0) return null;

    const data = hits[0].object.userData as { pickKind?: string; threadIndex?: number; heddleIndex?: number };
    if (data.pickKind === 'compaction') {
      const first = this.threads[0];
      return first ? {
        kind: 'compaction',
        topic: first.topic,
        cleanupPolicy: first.cleanupPolicy,
        retentionMs: first.retentionMs,
      } : null;
    }
    if (data.pickKind === 'heddle') {
      const th = this.threads[data.heddleIndex ?? 0] ?? this.threads[0];
      return th ? th.consumerEntity : null;
    }
    if (data.pickKind === 'thread' && data.threadIndex !== undefined) {
      return this.threads[data.threadIndex]?.entity ?? null;
    }
    return null;
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.hoverThrottle.shouldSample(e.clientX, e.clientY)) return;
    const entity = this.pick(e);
    if (this.renderer) this.renderer.domElement.style.cursor = entity ? 'pointer' : 'grab';
    this.hoverCb?.(entity ? { entity, clientX: e.clientX, clientY: e.clientY } : null);
  };

  private onPointerLeave = (): void => {
    this.hoverThrottle.reset();
    this.hoverCb?.(null);
  };
  private onClick = (e: MouseEvent): void => {
    const entity = this.pick(e);
    if (entity) this.selectCb?.(entity);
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
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onWebglContextLost);
      this.renderer.domElement.remove();
    }
    this.controls?.dispose();
    this.bloomRig?.dispose();
    disposeObject3D(this.scene);
    this.renderer?.dispose();
    this.renderer = null;
  }
}
