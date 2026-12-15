// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import axios from 'axios';
import type { CompactTopographyTick, FlowTelemetryTick, FlowTopology } from './types';
import { compactFromTick } from './visualizerLogic';

/** How often the topology is re-read: the server caches it for 30 s, so faster would read nothing new. */
const TOPOLOGY_REFRESH_MS = 60_000;

export type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'error';

export interface TelemetryStreamCallbacks {
  onStatus: (status: StreamStatus, error?: string) => void;
  onTopology: (topology: FlowTopology) => void;
  onHistory: (history: CompactTopographyTick[]) => void;
  onTick: (tick: FlowTelemetryTick, compact: CompactTopographyTick) => void;
}

/**
 * Manages the Flow Studio SSE connection (`/api/flow-telemetry/stream`) plus initial
 * topology and ring-buffer history fetches with clean teardown and exponential backoff.
 */
export class FlowTelemetryClient {
  private source: EventSource | null = null;
  private reconnectTimer: number | null = null;
  private topologyTimer: number | null = null;
  private abortController: AbortController | null = null;
  private closed = false;
  private attempt = 0;

  private readonly mock: boolean;
  private readonly topics: string[];
  private readonly callbacks: TelemetryStreamCallbacks;

  constructor(
    mock: boolean,
    topics: string[],
    callbacks: TelemetryStreamCallbacks,
  ) {
    this.mock = mock;
    this.topics = topics;
    this.callbacks = callbacks;
  }

  start(): void {
    this.closed = false;
    this.abortController = new AbortController();
    this.callbacks.onStatus('connecting');

    const qs = this.buildParams();
    const signal = this.abortController.signal;

    void Promise.all([
      axios.get<FlowTopology>(`/api/flow-telemetry/topology${qs}`, { signal }),
      axios.get<CompactTopographyTick[]>(`/api/flow-telemetry/history${qs}`, { signal }),
    ])
      .then(([topoRes, histRes]) => {
        if (this.closed) return;
        this.callbacks.onTopology(topoRes.data);
        this.callbacks.onHistory(histRes.data);
      })
      .catch(err => {
        if (this.closed || axios.isCancel(err)) return;
        const msg = err instanceof Error ? err.message : 'Failed to load flow telemetry topology';
        this.callbacks.onStatus('error', msg);
      });

    this.connectSse();
    // The topology was read once per page: a topic or a partition added later never appeared
    // until a reload. Re-read on the server's own cache period; the page rebuilds the scene only
    // when the shape actually changed.
    this.topologyTimer = window.setInterval(() => {
      if (this.closed) return;
      axios.get<FlowTopology>(`/api/flow-telemetry/topology${this.buildParams()}`, { signal: this.abortController?.signal })
        .then(res => { if (!this.closed) this.callbacks.onTopology(res.data); })
        .catch(() => { /* the next refresh, or the stream's own status, will tell */ });
    }, TOPOLOGY_REFRESH_MS);
  }

  private buildParams(): string {
    const params = new URLSearchParams();
    if (this.mock) params.set('mock', 'true');
    if (this.topics.length > 0) params.set('topics', this.topics.join(','));
    const encoded = params.toString();
    return encoded ? `?${encoded}` : '';
  }

  private connectSse(): void {
    if (this.closed || typeof EventSource === 'undefined') return;
    this.source?.close();
    // The compact form is derived here (`compactFromTick`), so the stream sends each tick once.
    const params = this.buildParams();
    const url = `/api/flow-telemetry/stream${params}${params ? '&' : '?'}includeCompact=false`;
    const es = new EventSource(url);
    this.source = es;

    es.onopen = () => {
      if (this.closed) return;
      this.attempt = 0;
      this.callbacks.onStatus('live');
    };

    es.addEventListener('tick', (event: MessageEvent) => {
      if (this.closed) return;
      try {
        const payload = JSON.parse(String(event.data)) as {
          tick: FlowTelemetryTick;
          compact?: CompactTopographyTick;
        };
        if (payload.tick) {
          this.callbacks.onTick(payload.tick, payload.compact ?? compactFromTick(payload.tick));
        }
      } catch {
        // Ignore malformed SSE frames
      }
    });

    es.onerror = () => {
      if (this.closed) return;
      es.close();
      this.source = null;
      this.attempt += 1;
      const delayMs = Math.min(10_000, 1000 * Math.pow(1.6, Math.min(this.attempt, 6)));
      this.callbacks.onStatus('reconnecting');
      this.reconnectTimer = window.setTimeout(() => this.connectSse(), delayMs);
    };
  }

  stop(): void {
    this.closed = true;
    this.abortController?.abort();
    this.abortController = null;
    if (this.topologyTimer !== null) {
      window.clearInterval(this.topologyTimer);
      this.topologyTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.source?.close();
    this.source = null;
  }
}
