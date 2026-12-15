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
import {
  AdaptiveFpsGovernor,
  computeBackpressure,
  lerp,
  normalizeThroughput,
} from '../visualizerLogic';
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
  AQUEDUCT_LENGTH,
  buildAqueductLayout,
  LANE_WIDTH,
  MAX_AQUEDUCT_LANES,
  type AqueductSceneLayout,
} from './aqueductLayout';
import {
  AQUEDUCT_GLASS_FRAGMENT,
  AQUEDUCT_GLASS_VERTEX,
  AQUEDUCT_PARTICLE_FRAGMENT,
  AQUEDUCT_PARTICLE_VERTEX,
} from './aqueductShaders';

const MAX_PARTICLES = 24_000;

interface LaneRuntime {
  targetRate: number;
  currentRate: number;
  targetBackpressure: number;
  currentBackpressure: number;
  targetConsumeRate: number;
  currentConsumeRate: number;
  dlqRate: number;
  underReplicated: boolean;
  entity: SelectedEntity;
  consumerEntity: SelectedEntity;
  dlqEntity: SelectedEntity | null;
}

/**
 * Bioluminescent Aqueduct 3D renderer:
 * - Translucent Fresnel glass topic channels & partition lanes
 * - GPU InstancedMesh particle flow with Cyan -> Amber -> Incandescent Orange backpressure
 * - Rotating consumer-group sluice turbines
 * - Crimson lateral DLQ spillways
 * - Phantom ISR replication conduits beneath each lane
 */
export class AqueductRenderer implements IKafkaVisualizerRenderer {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  private controls: OrbitControls | null = null;
  private bloomRig: BloomRig | null = null;

  private rootGroup = new THREE.Group();
  private particleMesh: THREE.InstancedMesh | null = null;
  private particleMaterial: THREE.ShaderMaterial | null = null;
  private turbines: THREE.Object3D[] = [];
  private isrMeshes: THREE.Mesh[] = [];
  private isrHealthyMat: THREE.MeshStandardMaterial | null = null;
  private isrDegradedMat: THREE.MeshStandardMaterial | null = null;
  private troughMeshes = new Map<string, THREE.Mesh>();
  private dlqMeshes: Map<string, THREE.Mesh> = new Map();
  private pickables: THREE.Object3D[] = [];
  private cameraTransition = new CameraTransition();
  private hasInitializedCamera = false;

  private layout: AqueductSceneLayout = { topics: [], lanes: [], totalDepth: 1 };
  private laneRuntimes: LaneRuntime[] = [];
  private topology: FlowTopology | null = null;

  private options: VisualizerOptions = {
    performanceMode: false,
    paused: false,
    cameraMode: 'ISOMETRIC',
    topographySort: 'topic',
    scaleMode: 'log',
    focusRebalance: false,
    maxTopics: 5,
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
  private governor = new AdaptiveFpsGovernor();

  // Pre-allocated per-lane vec4 uniforms: x=laneZ, y=rate, z=backpressure, w=dlqRate
  private readonly uLaneState: THREE.Vector4[] = Array.from(
    { length: MAX_AQUEDUCT_LANES },
    () => new THREE.Vector4(),
  );

  mount(container: HTMLElement): void {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.scene.background = new THREE.Color('#060B14');
    this.scene.fog = new THREE.FogExp2('#060B14', 0.014);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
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
    controls.maxDistance = 80;
    controls.addEventListener('change', this.markDirty);
    controls.addEventListener('start', this.onControlsStart);
    this.controls = controls;

    this.bloomRig = createBloomRig(renderer, this.scene, this.camera, w, h, {
      threshold: 0.6,
      strength: 0.85,
      radius: 0.4,
    });

    this.scene.add(new THREE.AmbientLight('#8fb8ff', 0.6));
    const dirLight = new THREE.DirectionalLight('#cce6ff', 1.1);
    dirLight.position.set(16, 28, 18);
    this.scene.add(dirLight);

    const grid = new THREE.GridHelper(64, 32, '#132844', '#0b182a');
    grid.position.y = -0.75;
    this.scene.add(grid);
    this.scene.add(this.rootGroup);

    renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    renderer.domElement.addEventListener('click', this.onClick);
    renderer.domElement.addEventListener('pointerleave', this.onPointerLeave);
    renderer.domElement.addEventListener('webglcontextlost', this.onWebglContextLost);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    if (this.topology) {
      this.rebuildScene(this.topology);
    }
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
    if (this.renderer) {
      this.rebuildScene(topology);
    }
  }

  pushTelemetryTick(tick: FlowTelemetryTick): void {
    const byTopic = new Map(tick.topics.map(t => [t.name, t]));
    for (let i = 0; i < this.layout.lanes.length; i++) {
      const lane = this.layout.lanes[i];
      const runtime = this.laneRuntimes[i];
      const t = byTopic.get(lane.topic);
      const p = t?.partitions.find(pt => pt.id === lane.partitionId);
      if (!t || !p || !runtime) continue;

      const leadConsumer = p.consumers[0];
      const maxLag = p.consumers.reduce((m, c) => Math.max(m, c.lagOffsets), 0);
      runtime.targetRate = normalizeThroughput(p.producerRateMsgPerSec, this.options.scaleMode);
      runtime.targetBackpressure = computeBackpressure(maxLag);
      runtime.targetConsumeRate = normalizeThroughput(leadConsumer?.consumeRateMsgPerSec ?? 0, 'log');
      runtime.dlqRate = t.dlqRateMsgPerSec;
      runtime.underReplicated = p.isrCount < p.replicaCount;

      runtime.entity = {
        kind: 'partition',
        topic: lane.topic,
        partitionId: lane.partitionId,
        leaderBrokerId: p.leaderBrokerId,
        isrCount: p.isrCount,
        replicaCount: p.replicaCount,
        producerRateMsgPerSec: p.producerRateMsgPerSec,
        lagOffsets: maxLag,
        lagDelayMs: leadConsumer?.lagDelayMs ?? null,
        cleanupPolicy: t.cleanupPolicy,
        dlqTopic: t.dlqTopic ?? undefined,
        dlqRateMsgPerSec: t.dlqRateMsgPerSec,
      };
      runtime.consumerEntity = {
        kind: 'consumer',
        topic: lane.topic,
        partitionId: lane.partitionId,
        groupId: leadConsumer?.groupId ?? 'no-consumer',
        lagOffsets: maxLag,
        lagDelayMs: leadConsumer?.lagDelayMs ?? null,
        consumeRateMsgPerSec: leadConsumer?.consumeRateMsgPerSec ?? 0,
        consumerState: leadConsumer?.state ?? 'EMPTY',
      };
      if (t.dlqTopic) {
        runtime.dlqEntity = {
          kind: 'dlq',
          topic: lane.topic,
          dlqTopic: t.dlqTopic,
          dlqRateMsgPerSec: t.dlqRateMsgPerSec,
        };
      }
    }
    // Paused means replaying: the animation loop interpolates nothing then, so a replayed tick
    // has to land on the scene at once or the scrubber moves the HUD and leaves the 3D behind.
    if (this.options.paused) this.applyTargetsNow();
  }

  private applyTargetsNow(): void {
    for (let i = 0; i < this.laneRuntimes.length; i++) {
      const rt = this.laneRuntimes[i];
      rt.currentRate = rt.targetRate;
      rt.currentBackpressure = rt.targetBackpressure;
      rt.currentConsumeRate = rt.targetConsumeRate;
      const lane = this.uLaneState[i];
      if (lane) lane.set(lane.x, rt.currentRate, rt.currentBackpressure, rt.dlqRate);
      const isr = this.isrMeshes[i];
      if (isr && this.isrHealthyMat && this.isrDegradedMat) {
        isr.material = rt.underReplicated ? this.isrDegradedMat : this.isrHealthyMat;
      }
    }
    this.needsRender = true;
  }

  setCameraMode(mode: CameraMode): void {
    this.options.cameraMode = mode;
    const dist = Math.max(22, this.layout.totalDepth * 1.45 + 10);
    const origin = new THREE.Vector3(0, 0, 0);
    if (!this.hasInitializedCamera) {
      applyCameraPreset(this.camera, mode, dist, origin);
      this.controls?.target.copy(origin);
      this.controls?.update();
      this.hasInitializedCamera = true;
    } else {
      const toPos = computeCameraPresetPosition(mode, dist, origin);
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
    const prevMaxTopics = this.options.maxTopics;
    const prevCameraMode = this.options.cameraMode;
    const prevSelectedTopic = this.options.selectedTopic;
    this.options = { ...this.options, ...options };
    this.needsRender = true;
    if (options.cameraMode !== undefined && options.cameraMode !== prevCameraMode) {
      this.setCameraMode(options.cameraMode);
    }
    if (options.maxTopics !== undefined && options.maxTopics !== prevMaxTopics && this.topology) {
      this.rebuildScene(this.topology);
    } else if (options.selectedTopic !== undefined && options.selectedTopic !== prevSelectedTopic) {
      this.syncSelectionHighlight();
    }
  }

  onSelectEntity(callback: (entity: SelectedEntity | null) => void): void {
    this.selectCb = callback;
  }

  onHoverEntity(callback: (hover: HoveredEntity | null) => void): void {
    this.hoverCb = callback;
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

  private rebuildScene(topology: FlowTopology): void {
    disposeObject3D(this.rootGroup);
    this.rootGroup.clear();
    this.turbines = [];
    this.isrMeshes = [];
    this.troughMeshes.clear();
    this.dlqMeshes.clear();
    this.pickables = [];
    this.particleMesh = null;
    this.particleMaterial = null;

    this.layout = buildAqueductLayout(topology.topics, this.options.maxTopics);
    this.laneRuntimes = this.layout.lanes.map(lane => ({
      targetRate: 0.15,
      currentRate: 0.15,
      targetBackpressure: 0,
      currentBackpressure: 0,
      targetConsumeRate: 0.15,
      currentConsumeRate: 0.15,
      dlqRate: 0,
      underReplicated: false,
      entity: { kind: 'partition', topic: lane.topic, partitionId: lane.partitionId },
      consumerEntity: { kind: 'consumer', topic: lane.topic, partitionId: lane.partitionId, groupId: 'consumer' },
      dlqEntity: lane.dlqTopic ? { kind: 'dlq', topic: lane.topic, dlqTopic: lane.dlqTopic } : null,
    }));

    const glassMat = new THREE.ShaderMaterial({
      vertexShader: AQUEDUCT_GLASS_VERTEX,
      fragmentShader: AQUEDUCT_GLASS_FRAGMENT,
      uniforms: {
        uRimColor: { value: new THREE.Color('#00d8ff') },
        uHighlight: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const halfLen = AQUEDUCT_LENGTH / 2;

    // Topic glass troughs & lateral DLQ spillways (per-topic uniform clone for selection highlight)
    for (const group of this.layout.topics) {
      const troughGeo = new THREE.BoxGeometry(AQUEDUCT_LENGTH, 0.72, group.totalWidth + 0.3);
      const troughMat = glassMat.clone();
      troughMat.uniforms.uHighlight.value = group.topic === this.options.selectedTopic ? 1.0 : 0.0;
      const trough = new THREE.Mesh(troughGeo, troughMat);
      trough.position.set(0, 0.36, group.zCenter);
      trough.renderOrder = 2;
      this.rootGroup.add(trough);
      this.troughMeshes.set(group.topic, trough);

      const topicLabel = createTextSprite(group.topic, '#00f0ff', LABEL_WIDTH);
      if (topicLabel) {
        topicLabel.position.set(-halfLen - 2.3, 1.15, group.zCenter);
        this.rootGroup.add(topicLabel);
      }

      if (group.dlqTopic) {
        const spillwayGeo = new THREE.BoxGeometry(5.5, 0.28, 0.45);
        const spillwayMat = new THREE.MeshStandardMaterial({
          color: '#3a0d1c',
          emissive: '#ff0044',
          emissiveIntensity: 0.15,
          metalness: 0.3,
          roughness: 0.4,
        });
        const spillway = new THREE.Mesh(spillwayGeo, spillwayMat);
        spillway.position.set(2.5, 0.85, group.zCenter + group.totalWidth / 2 + 0.5);
        spillway.userData = { pickKind: 'dlq', topic: group.topic, laneIndex: group.lanes[0]?.index ?? 0 };
        this.rootGroup.add(spillway);
        this.dlqMeshes.set(group.topic, spillway);
        this.pickables.push(spillway);

        const dlqLabel = createTextSprite(`DLQ · ${group.dlqTopic}`, '#ff3366', LABEL_WIDTH * 0.8);
        if (dlqLabel) {
          dlqLabel.position.set(2.5, 1.55, group.zCenter + group.totalWidth / 2 + 0.5);
          this.rootGroup.add(dlqLabel);
        }
      }
    }
    glassMat.dispose();

    // Per-partition lane bed, ISR phantom conduit, and sluice/turbine gate (shared materials)
    const laneFloorGeo = new THREE.BoxGeometry(AQUEDUCT_LENGTH - 0.4, 0.08, LANE_WIDTH * 0.88);
    const laneFloorMat = new THREE.MeshStandardMaterial({ color: '#0b1c30', metalness: 0.4, roughness: 0.5 });
    const isrGeo = new THREE.CylinderGeometry(0.11, 0.11, AQUEDUCT_LENGTH - 0.8, 8);
    isrGeo.rotateZ(Math.PI / 2);
    this.isrHealthyMat = new THREE.MeshStandardMaterial({
      color: '#1b6ca8',
      emissive: '#00aaff',
      emissiveIntensity: 0.3,
      transparent: true,
      opacity: 0.7,
    });
    this.isrDegradedMat = new THREE.MeshStandardMaterial({
      color: '#7a4400',
      emissive: '#ff9900',
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.85,
    });
    const turbineGeo = new THREE.TorusGeometry(0.32, 0.07, 8, 16);
    const turbineMat = new THREE.MeshStandardMaterial({
      color: '#5ec8ff',
      emissive: '#0099ff',
      emissiveIntensity: 0.55,
      metalness: 0.7,
      roughness: 0.25,
    });

    for (const lane of this.layout.lanes) {
      this.uLaneState[lane.index].set(lane.z, 0.25, 0, 0);

      const floor = new THREE.Mesh(laneFloorGeo, laneFloorMat);
      floor.position.set(0, 0.04, lane.z);
      floor.userData = { pickKind: 'partition', laneIndex: lane.index };
      this.rootGroup.add(floor);
      this.pickables.push(floor);

      // Phantom ISR replication conduit underneath the lane
      const isrMesh = new THREE.Mesh(isrGeo, this.isrHealthyMat);
      isrMesh.position.set(0, -0.32, lane.z);
      this.rootGroup.add(isrMesh);
      this.isrMeshes.push(isrMesh);

      // Sluice gate + rotating consumer turbine at the outlet (+X)
      const gateGroup = new THREE.Group();
      gateGroup.position.set(halfLen - 0.35, 0.42, lane.z);
      const turbine = new THREE.Mesh(turbineGeo, turbineMat);
      turbine.rotation.y = Math.PI / 2;
      turbine.userData = { pickKind: 'consumer', laneIndex: lane.index };
      gateGroup.add(turbine);
      this.rootGroup.add(gateGroup);
      this.turbines.push(turbine);
      this.pickables.push(turbine);
    }

    // GPU Instanced particle system (8-triangle octahedron stretched into glowing bioluminescent streaks)
    if (this.layout.lanes.length > 0) {
      const count = this.options.performanceMode ? Math.floor(MAX_PARTICLES * 0.25) : MAX_PARTICLES;
      const baseGeo = new THREE.OctahedronGeometry(0.11, 0);
      const progress = new Float32Array(count);
      const laneIdx = new Float32Array(count);
      const speed = new Float32Array(count);
      const seed = new Float32Array(count);

      for (let i = 0; i < count; i++) {
        progress[i] = (i * 0.61803398875) % 1;
        laneIdx[i] = i % this.layout.lanes.length;
        speed[i] = 0.28 + ((i * 13) % 100) / 180;
        seed[i] = ((i * 9973) % 10000) / 10000;
      }

      baseGeo.setAttribute('aProgress', new THREE.InstancedBufferAttribute(progress, 1));
      baseGeo.setAttribute('aLaneIndex', new THREE.InstancedBufferAttribute(laneIdx, 1));
      baseGeo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(speed, 1));
      baseGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1));

      this.particleMaterial = new THREE.ShaderMaterial({
        vertexShader: AQUEDUCT_PARTICLE_VERTEX,
        fragmentShader: AQUEDUCT_PARTICLE_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uLaneState: { value: this.uLaneState },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      this.particleMesh = new THREE.InstancedMesh(baseGeo, this.particleMaterial, count);
      this.particleMesh.frustumCulled = false;
      this.particleMesh.renderOrder = 5;
      const identity = new THREE.Matrix4();
      for (let i = 0; i < count; i++) this.particleMesh.setMatrixAt(i, identity);
      this.particleMesh.instanceMatrix.needsUpdate = true;
      this.rootGroup.add(this.particleMesh);
    }

    this.setCameraMode(this.options.cameraMode);
  }

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.1, this.clock.getDelta());

    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      const fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsCb?.(fps);
      const scale = this.governor.sample(fps, this.fpsAccum);
      if (this.particleMesh) {
        const base = this.options.performanceMode ? Math.floor(MAX_PARTICLES * 0.25) : MAX_PARTICLES;
        this.particleMesh.count = Math.max(500, Math.floor(base * scale));
      }
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (!this.options.paused) {
      this.elapsed += dt;
      const alpha = Math.min(1, dt * 4.5);

      for (let i = 0; i < this.laneRuntimes.length; i++) {
        const rt = this.laneRuntimes[i];
        rt.currentRate = lerp(rt.currentRate, rt.targetRate, alpha);
        rt.currentBackpressure = lerp(rt.currentBackpressure, rt.targetBackpressure, alpha);
        rt.currentConsumeRate = lerp(rt.currentConsumeRate, rt.targetConsumeRate, alpha);

        this.uLaneState[i].set(this.uLaneState[i].x, rt.currentRate, rt.currentBackpressure, rt.dlqRate);

        const turbine = this.turbines[i];
        if (turbine) {
          turbine.rotation.x += dt * (0.4 + rt.currentConsumeRate * 7.5);
        }
        const isr = this.isrMeshes[i];
        if (isr && this.isrHealthyMat && this.isrDegradedMat) {
          const desired = rt.underReplicated ? this.isrDegradedMat : this.isrHealthyMat;
          if (isr.material !== desired) isr.material = desired;
        }
      }

      if (this.isrDegradedMat) {
        this.isrDegradedMat.emissiveIntensity = 0.5 + 0.5 * Math.sin(this.elapsed * 8.0);
      }

      for (const [topic, mesh] of this.dlqMeshes) {
        const laneRt = this.laneRuntimes.find(r => r.entity.topic === topic);
        const active = (laneRt?.dlqRate ?? 0) > 0;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = active ? 0.8 + 0.6 * Math.sin(this.elapsed * 6.0) : 0.1;
      }

      if (this.particleMaterial) {
        this.particleMaterial.uniforms.uTime.value = this.elapsed;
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

  private syncSelectionHighlight(): void {
    for (const [topic, mesh] of this.troughMeshes) {
      const mat = mesh.material as THREE.ShaderMaterial;
      if (mat.uniforms?.uHighlight) {
        mat.uniforms.uHighlight.value = topic === this.options.selectedTopic ? 1.0 : 0.0;
      }
    }
    this.needsRender = true;
  }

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
    const data = hits[0].object.userData as { pickKind?: string; laneIndex?: number };
    const rt = data.laneIndex !== undefined ? this.laneRuntimes[data.laneIndex] : undefined;
    if (!rt) return null;
    if (data.pickKind === 'consumer') return rt.consumerEntity;
    if (data.pickKind === 'dlq') return rt.dlqEntity ?? rt.entity;
    return rt.entity;
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.hoverThrottle.shouldSample(e.clientX, e.clientY)) return;
    const entity = this.pick(e);
    if (this.renderer) {
      this.renderer.domElement.style.cursor = entity ? 'pointer' : 'grab';
    }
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
      this.renderer.domElement.removeEventListener('click', this.onClick);
      this.renderer.domElement.removeEventListener('pointerleave', this.onPointerLeave);
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onWebglContextLost);
      this.renderer.domElement.remove();
    }
    this.controls?.dispose();
    this.bloomRig?.dispose();
    this.isrHealthyMat?.dispose();
    this.isrDegradedMat?.dispose();
    disposeObject3D(this.scene);
    this.renderer?.dispose();
    this.renderer = null;
  }
}
