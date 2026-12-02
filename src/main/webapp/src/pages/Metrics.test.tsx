// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

/*
 * Le câblage de la page Métriques.
 *
 * `metricSuggestions.test.ts` couvre la logique pure et `SuggestionsPanel.test.tsx` le rendu du
 * panneau. Ce qui restait sans test, c'est la page elle-même : ce qu'elle envoie au serveur, et ce
 * que « Review & add » met réellement dans l'éditeur. Le harnais de captures d'écran a trouvé le
 * défaut que ce fichier aurait dû trouver — une métrique de gabarit a un `sql` à `null`, et la
 * carte appelait `.replace()` dessus, ce qui faisait tomber la page entière. Le cas est pinné ici.
 *
 * Monaco est neutralisé : l'éditeur SQL du modal n'entre dans aucune des assertions et jsdom ne
 * sait pas le disposer. `ResizeObserver`, dont les graphes Recharts des cartes ont besoin, est
 * bouché dans `src/test/setup.ts` — jsdom ne le fournit pas, et sans lui la page tombe dans sa
 * frontière d'erreur avant d'avoir rendu quoi que ce soit d'observable.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import axios from 'axios';
import { TemplateParamsEditor } from '../components/metrics/TemplateParamsEditor';
import type { MetricConfig, MetricSuggestion, MetricSuggestions } from '../api/types';
// La logique pure a quitté la page pour `metricsEditor.ts` ; les cas ci-dessous sont inchangés.
import { defaultReadMode, isSingleTableRead, sameStatement, validateScanParams, validateTemplate } from './metricsEditor';

// Demo Control Center has its own contract suite. These page tests use sequential
// axios fixtures for metric/forecast requests; its independent demo-status probe must
// not consume those fixtures or change the result of an unrelated editor test.
vi.mock('../components/metrics/DemoControlCenter', () => ({
  DemoControlCenter: () => null,
}));

vi.mock('axios');
const mockedAxios = vi.mocked(axios, true);

vi.mock('@monaco-editor/react', () => ({
  __esModule: true,
  default: ({ value }: { value?: string }) => <textarea readOnly aria-label="sql editor" value={value ?? ''} />,
  useMonaco: () => null,
}));
vi.mock('../monaco-setup', () => ({}));

vi.mock('../catalogStore', () => ({
  useCatalog: () => ({ topics: ['demo.orders.1.received'], tables: [] }),
}));

describe('Kafka defaults without Flink tables', () => {
  it('accepts metadata gauges without SQL and rejects missing or invalid measurements', () => {
    for (const measurement of ['TOPIC_COUNT', 'BROKER_COUNT']) {
      expect(validateTemplate('KAFKA_CLUSTER_COUNT', 'GAUGE', { measurement })).toEqual([]);
    }
    expect(validateTemplate('KAFKA_CLUSTER_COUNT', 'GAUGE', {})).toEqual([
      expect.objectContaining({ level: 'error' }),
    ]);
    expect(validateTemplate('KAFKA_CLUSTER_COUNT', 'COUNTER', { measurement: 'TOPIC_COUNT' }))
      .toEqual([expect.objectContaining({ level: 'error' })]);
  });

  it('reads produced offsets from one named topic', () => {
    expect(validateTemplate('KAFKA_CLUSTER_COUNT', 'GAUGE', { measurement: 'PRODUCED_OFFSETS', topic: 'orders' }))
      .toEqual([]);
    expect(validateTemplate('KAFKA_CLUSTER_COUNT', 'GAUGE', { measurement: 'PRODUCED_OFFSETS' }))
      .toEqual([expect.objectContaining({ level: 'error', text: expect.stringContaining('topic') })]);
    render(<TemplateParamsEditor templateType="KAFKA_CLUSTER_COUNT"
      params={{ measurement: 'PRODUCED_OFFSETS', topic: 'orders' }} executionMode="TEMPLATE_BOUNDED_SCAN"
      table="" setParam={vi.fn()} setExecutionMode={vi.fn()} />);
    expect(screen.getByRole('option', { name: 'Offsets produced to a topic' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('orders')).toBeInTheDocument();
  });

  it('edits Kafka counts without showing SQL fields or a Flink managed execution mode', () => {
    render(<TemplateParamsEditor templateType="KAFKA_CLUSTER_COUNT"
      params={{ measurement: 'TOPIC_COUNT' }} executionMode="TEMPLATE_BOUNDED_SCAN"
      table="" setParam={vi.fn()} setExecutionMode={vi.fn()} />);
    expect(screen.getByRole('option', { name: 'Number of topics' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Number of brokers' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Execution Mode').querySelectorAll('option')).toHaveLength(1);
  });
});

/** What a transit-latency metric needs to be saved: both queries, which the fixture above omits. */
const savableTemplateParams = {
  sourceTopic: 'demo.orders.1.received', targetTopic: 'demo.orders.2.validated',
  sourceSql: 'SELECT match_key, event_time FROM demo_orders_1_received',
  targetSql: 'SELECT match_key, event_time FROM demo_orders_2_validated',
};
const templateMetric: MetricConfig = {
  id: 'm-1',
  name: 'gauge_latency_a_to_b',
  type: 'GAUGE',
  // C'est tout l'objet du premier test : une métrique de gabarit n'a pas de SQL.
  sql: null,
  description: 'Average latency between a and b.',
  warningThreshold: 800, criticalThreshold: 1600,
  lastValue: 412, lastUpdateTime: Date.now() - 5_000, errorMessage: null,
  history: [380, 402, 412], lastSummary: null, createTableSql: null,
  templateType: 'TOPIC_TRANSIT_LATENCY',
  templateParams: { sourceTopic: 'demo.orders.1.received', targetTopic: 'demo.orders.2.validated' },
  executionMode: 'TEMPLATE_BOUNDED_SCAN',
  labelTopic: 'demo.orders.1.received', labelFields: [], componentHistory: null,
};

const suggestion: MetricSuggestion = {
  id: 'audit:duplicates:demo.orders.1.received',
  source: 'AUDIT',
  title: 'Duplicate keys in demo.orders.1.received',
  rationale: 'The audit found duplicates here once.',
  evidence: ['The cluster audit found 2 duplicate key(s).'],
  thresholdBasis: 'Warning at the 2 already observed.',
  caveats: ['COUNT(DISTINCT …) needs the Flink planner.'],
  alreadyConfigured: false,
  existingMetricName: null,
  dataState: 'POPULATED',
  metric: {
    id: 'server-side-id',
    name: 'gauge_duplicates_demo_orders_1_received',
    type: 'GAUGE',
    sql: 'SELECT COUNT(*) - COUNT(DISTINCT `id`) AS metric_value\nFROM demo_orders_1_received',
    description: 'Records sharing an id with another record.',
    warningThreshold: 2, criticalThreshold: 4,
    lastValue: null, lastUpdateTime: null, errorMessage: null,
    history: [], lastSummary: null, createTableSql: null,
    templateType: 'RAW_SQL', templateParams: {}, executionMode: 'SQL',
    labelTopic: 'demo.orders.1.received', labelFields: [], componentHistory: null,
  },
};

/*
 * Une proposition de latence, qui est le gabarit à deux requêtes le plus proposé par le panneau.
 * Ouvrir son éditeur est la seule façon de voir la fenêtre de lecture, qui n'était sur aucun
 * formulaire — voir METRICS-TWO-QUERY-AUDIT.md, D3.
 */
const latencySuggestion: MetricSuggestion = {
  ...suggestion,
  id: 'audit:latency:a>b',
  title: 'Latency between a and b',
  metric: {
    ...suggestion.metric,
    id: 'server-side-latency-id',
    name: 'gauge_latency_a_to_b',
    sql: null,
    templateType: 'TOPIC_TRANSIT_LATENCY',
    templateParams: {
      sourceSql: 'SELECT id AS match_key, event_time AS event_time\nFROM a',
      targetSql: 'SELECT id AS match_key, event_time AS event_time\nFROM b',
    },
    executionMode: 'TEMPLATE_BOUNDED_SCAN',
  },
};

const suggestions: MetricSuggestions = {
  suggestions: [suggestion],
  auditAvailable: true, auditId: 'run-1', auditTimestamp: Date.now(),
  auditSource: 'CURRENT_RUN', auditTopics: 12, flowChainsSubmitted: 0, processMeasured: false,
  notes: [],
};

const DISABLED_FORECASTS = { enabled: false, state: 'DISABLED', series: [], shadowEnabled: false, modelAvailable: false };
/** The pilot on and a model configured: creating a forecast is possible, none exists yet. */
const READY_FORECASTS = { enabled: true, state: 'AVAILABLE', series: [], shadowEnabled: false, modelAvailable: true };

function stubApi(metrics: MetricConfig[], proposals: MetricSuggestion[] = [suggestion], forecasts: unknown = DISABLED_FORECASTS) {
  mockedAxios.get.mockImplementation((url: string) => {
    if (url === '/api/forecasts') return Promise.resolve({ data: forecasts });
    if (url === '/api/forecasts/candidates') return Promise.resolve({ data: { metrics: metrics.map(metric => ({ metricId: metric.id, name: metric.name, definitionVersion: 'canonical', unit: 'milliseconds', transformation: 'GAUGE_MEAN', topics: ['demo.orders.1.received', 'demo.orders.2.validated'], groups: [], eligible: true, enrolled: false, blockers: [], suggestedStepMillis: 60000 })), total: metrics.length, truncated: false, applyUnavailable: null, clusterId: 'local', collectorId: 'kafkaexplorer', minimumContextPoints: 128 } });
    if (url === '/api/metrics') return Promise.resolve({ data: metrics });
    if (url === '/api/metrics/metadata') return Promise.resolve({ data: {} });
    if (url === '/api/metrics/templates') return Promise.resolve({ data: [] });
    if (url === '/api/config') return Promise.resolve({ data: { bootstrapServers: 'kafka:9092' } });
    return Promise.resolve({ data: {} });
  });
  mockedAxios.post.mockImplementation((url: string) => {
    if (url === '/api/metrics/suggestions') {
      return Promise.resolve({ data: { ...suggestions, suggestions: proposals } });
    }
    return Promise.resolve({ data: {} });
  });
}

async function renderPage() {
  const { default: Metrics } = await import('./Metrics');
  const { ToastProvider } = await import('../components/Toast');
  const { ConfirmProvider } = await import('../components/ui');
  return render(
    <ToastProvider>
      <ConfirmProvider>
        <RouterProvider router={createMemoryRouter([{ path: '/', element: <Metrics /> }], { initialEntries: ['/'] })} />
      </ConfirmProvider>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('Metrics page', () => {
  /*
   * Every forecast starts from an existing metric, so the card's button creates it outright: no
   * form opens on success, and the toast says when its first forecast follows.
   */
  it('creates the forecast from its card without opening a form', async () => {
    stubApi([templateMetric], [suggestion], READY_FORECASTS);
    const post = mockedAxios.post.getMockImplementation()!;
    mockedAxios.post.mockImplementation((url: string, body?: unknown) =>
      url === '/api/forecasts/series' ? Promise.resolve({ data: { seriesId: 'forecast-1' } }) : post(url, body));
    const user = userEvent.setup(); await renderPage();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Forecast' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Forecast' }));
    expect(await screen.findByText(/Forecast started for gauge_latency_a_to_b\./)).toBeInTheDocument();
    expect(mockedAxios.post).toHaveBeenCalledWith('/api/forecasts/series',
      expect.objectContaining({ metricId: templateMetric.id, confirmed: true }), expect.anything());
    expect(screen.queryByRole('heading', { name: 'Forecast setup' })).toBeNull();
    expect(screen.queryByLabelText('Forecast configuration assistant')).toBeNull();
  });
  it('filters the list to the metrics whose forecast reaches a threshold, and sorts by the soonest', async () => {
    const other = { ...templateMetric, id: 'm-2', name: 'gauge_other', warningThreshold: 5000, criticalThreshold: 9000 };
    const later = { ...templateMetric, id: 'm-3', name: 'gauge_later', warningThreshold: 800, criticalThreshold: 1600 };
    const forecastBase = Date.now();
    const mk = (metricId: string, first: number) => ({ seriesId: metricId.padEnd(64, 'x'), metricId, environment: 'e', stepMillis: 60000,
      minimumContextPoints: 128, withdrawable: true, thresholdConfigured: false,
      activation: { eligible: false, reason: 'not yet', blockPoints: 0, blockPointsRequired: 30, lastBlockPassed: null, failedBlocks: 0, failedBlocksToDegrade: 2 },
      result: { key: metricId, state: 'READY', strategy: 'TIMESFM', visibility: 'SHADOW', reason: 'ok', quality: null,
        context: { status: 'READY', observedPoints: 512, outputUnit: 'ms', profile: { transformation: 'GAUGE_MEAN' }, points: [] },
        forecast: { historyEndAt: forecastBase, points: [1, 2, 3, 4].map(i => ({ at: forecastBase + i * 60000, central: first, q10: first - 5, q50: i >= first / 100 ? 900 : 100, q90: first + 5 })) } } });
    stubApi([templateMetric, other, later], [suggestion],
      { ...READY_FORECASTS, series: [mk('m-1', 400), mk('m-2', 400), mk('m-3', 200)] });
    const user = userEvent.setup(); await renderPage();
    await user.selectOptions(await screen.findByLabelText('Filter by forecast'), 'breach');
    await waitFor(() => expect(screen.getByText(/2 \/ 3 metrics/)).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Sort by'), 'breach');
    expect(screen.getByText(/sorted by next predicted breach/)).toBeInTheDocument();
  });
  it('says, under the "No forecast" filter, why the metrics shown have none', async () => {
    const other = { ...templateMetric, id: 'm-2', name: 'gauge_other' };
    const series = { seriesId: 'm-1'.padEnd(64, 'x'), metricId: 'm-1', environment: 'e', stepMillis: 60000,
      minimumContextPoints: 128, withdrawable: true, thresholdConfigured: false,
      activation: { eligible: false, reason: 'not yet', blockPoints: 0, blockPointsRequired: 30, lastBlockPassed: null, failedBlocks: 0, failedBlocksToDegrade: 2 },
      result: null };
    stubApi([templateMetric, other], [suggestion], { ...READY_FORECASTS, series: [series] });
    const user = userEvent.setup(); await renderPage();
    await user.selectOptions(await screen.findByLabelText('Filter by forecast'), 'none');
    // The catalogue says gauge_other can be forecast: nothing stands between it and a forecast but a click.
    expect(await screen.findByLabelText('Why these metrics have no forecast'))
      .toHaveTextContent('1 × Ready: press Forecast on the card');
  });
  it('shows one line per metric in the compact layout, and remembers the choice in this browser', async () => {
    stubApi([templateMetric], [suggestion], READY_FORECASTS);
    const user = userEvent.setup(); await renderPage();
    await user.click(await screen.findByRole('button', { name: /Compact/ }));
    const list = screen.getByRole('list', { name: 'Metrics' });
    expect(within(list).getByLabelText(/gauge_latency_a_to_b: /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Compact/ })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('metrics.view')).toBe('compact');
    await user.click(within(list).getByRole('button', { name: 'Edit gauge_latency_a_to_b' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
  it('forecasts every eligible metric in one go, once confirmed, and says which were not started and why', async () => {
    const other = { ...templateMetric, id: 'm-2', name: 'gauge_other' };
    stubApi([templateMetric, other], [suggestion], READY_FORECASTS);
    const post = mockedAxios.post.getMockImplementation()!;
    mockedAxios.post.mockImplementation((url: string, body?: unknown) => {
      if (url !== '/api/forecasts/series') return post(url, body);
      return (body as { metricId: string }).metricId === 'm-2'
        ? Promise.reject({ response: { data: { reason: 'All 1 forecast series are in use' } } })
        : Promise.resolve({ data: { seriesId: 'forecast-1' } });
    });
    mockedAxios.isAxiosError.mockReturnValue(true);
    const user = userEvent.setup(); await renderPage();
    await user.click(await screen.findByRole('button', { name: 'Forecast all eligible metrics (2)' }));
    await user.click(await screen.findByRole('button', { name: 'Forecast all' }));
    expect(await screen.findByLabelText('Forecasts not started')).toHaveTextContent('gauge_other — All 1 forecast series are in use');
    expect(mockedAxios.post.mock.calls.filter(([url]) => url === '/api/forecasts/series')).toHaveLength(2);
    mockedAxios.isAxiosError.mockReset();
  });

  it('offers browser notifications only where the browser has them, and remembers the choice', async () => {
    const requestPermission = vi.fn().mockResolvedValue('granted');
    vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission: 'default', requestPermission }));
    try {
      const series = { seriesId: 'm-1'.padEnd(64, 'x'), metricId: 'm-1', environment: 'e', stepMillis: 60000,
        minimumContextPoints: 128, withdrawable: true, thresholdConfigured: false,
        activation: { eligible: false, reason: 'not yet', blockPoints: 0, blockPointsRequired: 30, lastBlockPassed: null, failedBlocks: 0, failedBlocksToDegrade: 2 },
        result: null };
      stubApi([templateMetric], [suggestion], { ...READY_FORECASTS, series: [series] });
      const user = userEvent.setup(); await renderPage();
      await user.click(await screen.findByRole('button', { name: /Notify me/ }));
      expect(requestPermission).toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /Notify me/ })).toHaveAttribute('aria-pressed', 'true');
      expect(localStorage.getItem('metrics.notify')).toBe('on');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('opens the form for that metric, on the reason, only when the one-click creation stops', async () => {
    stubApi([templateMetric], [suggestion], READY_FORECASTS);
    const post = mockedAxios.post.getMockImplementation()!;
    mockedAxios.post.mockImplementation((url: string, body?: unknown) => url === '/api/forecasts/series'
      ? Promise.reject({ response: { data: { reason: 'History not available' } } }) : post(url, body));
    mockedAxios.isAxiosError.mockReturnValueOnce(true);
    const user = userEvent.setup(); await renderPage();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Forecast' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Forecast' }));
    // Opened for that metric, its sources are there at once (METRICS-FORECAST-UX-AUDIT.md U4).
    expect(await screen.findByRole('list', { name: 'All source topics: selected' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Forecast setup' })).toHaveFocus();
    expect(screen.getByLabelText('Forecast configuration assistant')).toHaveTextContent('Automatic creation stopped: History not available.');
    // A template declares its sources: nothing to attest.
    expect(screen.queryByRole('checkbox', { name: /I confirm these are all the topics/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close forecast setup' }));
    expect(screen.queryByLabelText('Forecast configuration assistant')).toBeNull();
  });
  /*
   * Without a forecasting model nothing can calculate a forecast, so no way of creating one is
   * offered: not the card's button, not the assistant, not the panel's "Configure a forecast". The
   * panel stays, and says why.
   */
  it('offers no way to create a forecast when no forecasting model is configured', async () => {
    stubApi([templateMetric], [suggestion], { ...READY_FORECASTS, modelAvailable: false });
    await renderPage();

    expect(await screen.findByText(/No forecasting model is configured/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Forecast' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Configure a forecast' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Forecast setup' })).toBeNull();
  });
  it('offers none either while the pilot itself is off', async () => {
    stubApi([templateMetric]);
    await renderPage();

    expect(await screen.findByText(/Forecast pilot disabled/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Forecast' })).toBeNull();
  });
  it('disables forecast preparation when the backend marks a metric ineligible', async () => {
    stubApi([templateMetric], [suggestion], READY_FORECASTS);
    const get = mockedAxios.get.getMockImplementation()!;
    mockedAxios.get.mockImplementation((url: string) => {
      if (url === '/api/forecasts/candidates') return Promise.resolve({ data: {
        metrics: [{ metricId: templateMetric.id, name: templateMetric.name, definitionVersion: 'v1',
          unit: 'milliseconds', transformation: 'GAUGE_MEAN', topics: ['demo.orders.1.received'],
          groups: [], eligible: false, enrolled: false, blockers: ['Unsupported metric transformation'],
          suggestedStepMillis: 60000 }],
        applyUnavailable: null, clusterId: 'local', collectorId: 'kafkaexplorer',
        minimumContextPoints: 128, total: 1, truncated: false,
      } });
      return get(url);
    });
    await renderPage();
    expect(await screen.findByText('Unsupported metric transformation')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forecast' })).toBeDisabled();
    expect(screen.queryByRole('heading', { name: 'Forecast setup' })).toBeNull();
  });

  it('disables forecast preparation when the backend cannot apply a forecast', async () => {
    stubApi([templateMetric], [suggestion], READY_FORECASTS);
    const get = mockedAxios.get.getMockImplementation()!;
    mockedAxios.get.mockImplementation((url: string) => {
      if (url === '/api/forecasts/candidates') return Promise.resolve({ data: {
        metrics: [{ metricId: templateMetric.id, name: templateMetric.name, definitionVersion: 'v1',
          unit: 'milliseconds', transformation: 'GAUGE_MEAN', topics: ['demo.orders.1.received'],
          groups: [], eligible: true, enrolled: false, blockers: [], suggestedStepMillis: 60000 }],
        applyUnavailable: 'Forecast storage is not configured', clusterId: 'local',
        collectorId: 'kafkaexplorer', minimumContextPoints: 128, total: 1, truncated: false,
      } });
      return get(url);
    });
    await renderPage();
    expect(await screen.findByText('Forecast storage is not configured')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forecast' })).toBeDisabled();
  });

  it('shows where a forecast stands on its card instead of offering to prepare another', async () => {
    stubApi([templateMetric], [suggestion], { enabled: true, state: 'AVAILABLE', series: [{ seriesId: 'a'.repeat(64), metricId: templateMetric.id,
      environment: 'local', stepMillis: 60000, minimumContextPoints: 128, withdrawable: true, thresholdConfigured: false,
      activation: { eligible: false, reason: 'No forecast', blockPoints: 0, blockPointsRequired: 180, lastBlockPassed: null, failedBlocks: 0, failedBlocksToDegrade: 2 },
      result: { state: 'WARMING_UP', strategy: 'UNAVAILABLE', visibility: 'SHADOW', reason: 'Collecting history', forecast: null, quality: null,
        baselineMae: {}, evaluatedPoints: 0, context: { status: 'WARMING_UP', observedPoints: 68, points: [], outputUnit: 'milliseconds' } } }] });
    await renderPage();
    const status = await screen.findByLabelText(`Forecast status of ${templateMetric.name}`);
    expect(status).toHaveTextContent('Collecting');
    expect(status).toHaveTextContent('History 68 / 128 points · first forecast in ~60 min');
    // The status row stands in for the action: no greyed-out duplicate of it.
    expect(screen.queryByRole('button', { name: 'Forecast' })).toBeNull();
  });
  // Every forecast belongs to a card: the card's Details is how the panel is pointed at it.
  it('points the forecast panel at a card\'s series from its Details button', async () => {
    const series = (id: string, metricId: string) => ({ seriesId: id, metricId, environment: 'local', stepMillis: 60000,
      minimumContextPoints: 128, withdrawable: true, thresholdConfigured: false,
      activation: { eligible: false, reason: 'No forecast', blockPoints: 0, blockPointsRequired: 180, lastBlockPassed: null, failedBlocks: 0, failedBlocksToDegrade: 2 },
      result: { state: 'WARMING_UP', strategy: 'UNAVAILABLE', visibility: 'SHADOW', reason: 'Collecting history', forecast: null, quality: null,
        baselineMae: {}, evaluatedPoints: 0, context: { status: 'WARMING_UP', observedPoints: 68, points: [], outputUnit: 'milliseconds' } } });
    const second = { ...templateMetric, id: 'm-2', name: 'gauge_second' };
    stubApi([templateMetric, second], [suggestion], { enabled: true, state: 'AVAILABLE',
      series: [series('a'.repeat(64), templateMetric.id), series('b'.repeat(64), second.id)] });
    const user = userEvent.setup(); await renderPage();
    expect(await screen.findByLabelText('Forecast series')).toHaveTextContent('gauge_latency_a_to_b');
    await user.click(screen.getByRole('button', { name: 'Show the forecast of gauge_second' }));
    await waitFor(() => expect(screen.getByLabelText('Forecast series')).toHaveTextContent('gauge_second'));
  });
  it('extends the selected metric chart with a distinguishable forecast and offers no second one', async () => {
    const historyEndAt = Date.now();
    const forecastSeries = {
      seriesId: 'b'.repeat(64), metricId: templateMetric.id, environment: 'local',
      stepMillis: 60000, minimumContextPoints: 128, withdrawable: true, thresholdConfigured: false,
      activation: { eligible: false, reason: 'Collecting quality evidence', blockPoints: 0,
        blockPointsRequired: 30, lastBlockPassed: null, failedBlocks: 0, failedBlocksToDegrade: 2 },
      result: { state: 'READY', strategy: 'TIMESFM', visibility: 'SHADOW', reason: 'Forecast ready',
        context: { status: 'READY', observedPoints: 128, outputUnit: 'milliseconds',
          profile: { transformation: 'GAUGE_MEAN', stepMillis: 60000, contextPoints: 512 }, points: [] },
        forecast: { historyEndAt, points: [
          { at: historyEndAt + 60000, central: 405, q50: 405, q10: 390, q90: 425 },
          { at: historyEndAt + 120000, central: 415, q50: 415, q10: 400, q90: 435 },
        ] }, quality: null },
    };
    stubApi([templateMetric], [suggestion], { ...READY_FORECASTS, series: [forecastSeries] });
    await renderPage();
    expect(await screen.findByLabelText('Metric chart legend')).toHaveTextContent('Observed');
    expect(screen.getByLabelText('Metric chart legend')).toHaveTextContent('Forecast');
    expect(screen.queryByRole('button', { name: 'Forecast' })).toBeNull();
  });
  /*
   * The card draws the series the model read, on the forecast's time axis: the metric's own
   * sparkline is a handful of untimed values that 30 predicted points squeezed to a fifth of the width.
   */
  it('draws the forecast series history on the card, on the same time axis as the forecast', async () => {
    const historyEndAt = Date.UTC(2026, 10, 20, 12);
    const points = Array.from({ length: 60 }, (_, i) => ({ endAt: historyEndAt - (59 - i) * 60000, value: 400 + i, imputed: false, samples: 1 }));
    const forecastPoints = Array.from({ length: 30 }, (_, i) => ({ at: historyEndAt + (i + 1) * 60000, central: 460, q50: 460, q10: 450, q90: 470 }));
    stubApi([templateMetric], [suggestion], { ...READY_FORECASTS, series: [{
      seriesId: 'c'.repeat(64), metricId: templateMetric.id, environment: 'local',
      stepMillis: 60000, minimumContextPoints: 128, withdrawable: true, thresholdConfigured: false,
      activation: { eligible: false, reason: 'Collecting quality evidence', blockPoints: 0,
        blockPointsRequired: 30, lastBlockPassed: null, failedBlocks: 0, failedBlocksToDegrade: 2 },
      result: { state: 'READY', strategy: 'TIMESFM', visibility: 'SHADOW', reason: 'Forecast ready',
        context: { status: 'READY', observedPoints: 512, outputUnit: 'milliseconds',
          profile: { transformation: 'GAUGE_MEAN', stepMillis: 60000, contextPoints: 512 }, points },
        forecast: { historyEndAt, points: forecastPoints }, quality: null } }] });
    await renderPage();
    await screen.findByLabelText('Metric chart legend');
    // Sixty measured minutes, then thirty predicted ones — not "N pts" of a sparkline.
    expect(screen.getByText('~60 min + ~30 min ahead')).toBeInTheDocument();
    expect(screen.getByText('400')).toBeInTheDocument(); // min of the context, not of the sparkline
  });
  it('renders a template metric, whose SQL is null by construction', async () => {
    stubApi([templateMetric]);
    await renderPage();

    // La page entière tombait ici : `metric.sql.replace(…)` sur un `null` que le serveur
    // renvoie pour toute métrique de gabarit.
    await waitFor(() => expect(screen.getByText('gauge_latency_a_to_b')).toBeInTheDocument());
    // À défaut de requête, le pied de carte dit ce que la métrique compare.
    expect(screen.getByText(/TOPIC_TRANSIT_LATENCY/)).toBeInTheDocument();
    expect(screen.getByText(/demo.orders.1.received → demo.orders.2.validated/)).toBeInTheDocument();
    // Rien à copier quand il n'y a pas de SQL.
    expect(screen.queryByLabelText('Copy the metric SQL')).toBeNull();
  });

  it('asks for suggestions with what this browser holds', async () => {
    stubApi([]);
    await renderPage();

    await waitFor(() => expect(mockedAxios.post).toHaveBeenCalledWith(
      '/api/metrics/suggestions',
      expect.objectContaining({ flowChains: expect.any(Array) }),
    ));
  });

  it('opens the editor pre-filled from a suggestion, and creates nothing', async () => {
    const user = userEvent.setup();
    stubApi([]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('Duplicate keys in demo.orders.1.received')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Review & add/ }));

    const dialog = await screen.findByRole('dialog');
    // Pré-rempli, et sur le formulaire « nouvelle métrique » : l'id du serveur est retiré, sinon
    // le premier enregistrement écraserait la métrique qui le porte.
    expect(within(dialog).getByText('New SQL Metric')).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('gauge_duplicates_demo_orders_1_received')).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('2')).toBeInTheDocument();
    // Rien n'a été créé : ouvrir l'éditeur n'est pas enregistrer.
    expect(mockedAxios.post).not.toHaveBeenCalledWith('/api/metrics', expect.anything());
  });

  /*
   * Le dialogue est la carte, pas le voile plein écran.
   *
   * `role="dialog"` portait sur le conteneur `fixed inset-0` : l'élément annoncé comme
   * dialogue faisait la taille du viewport. Ici il porte aussi un nom accessible, que ce
   * dialogue-là n'avait pas du tout — et il est sur une enveloppe plutôt que sur le
   * <form>, ARIA n'admettant pas `dialog` sur un formulaire.
   */
  it('scopes the editor dialog to the card, names it, and keeps the form inside it', async () => {
    const user = userEvent.setup();
    stubApi([]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('Duplicate keys in demo.orders.1.received')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Review & add/ }));

    const dialog = await screen.findByRole('dialog', { name: 'New SQL Metric' });
    expect(dialog.className).not.toMatch(/\bfixed\b/);
    expect(dialog.className).not.toMatch(/\binset-0\b/);
    expect(dialog.className).toMatch(/max-w-5xl/);
    expect(dialog.parentElement!.className).toMatch(/fixed inset-0/);
    // Le formulaire garde son propre rôle, à l'intérieur du dialogue.
    expect(dialog.querySelector('form')).not.toBeNull();
  });

  /*
   * Les deux gabarits qui lancent deux requêtes — voir METRICS-TWO-QUERY-AUDIT.md.
   *
   * `maxRowsPerSide`, `timeoutMs` et `readMode` décidaient déjà ce que la métrique mesure et
   * n'étaient atteignables que par un POST écrit à la main.
   */
  /*
   * Ce que la mesure a couvert, sur la carte d'une métrique en service — voir D6. Le taux
   * d'appariement était calculé, persisté, et visible seulement dans l'aperçu du modal.
   */
  it('shows on the card what the measurement covered', async () => {
    stubApi([{
      ...templateMetric,
      lastSummary: {
        matchRate: 0.25, matchedCount: 1, unmatchedSourceCount: 3, outOfOrderCount: 2,
        scopeNote: 'Correlated over at most 10000 row(s) per side.',
      },
    }]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('gauge_latency_a_to_b')).toBeInTheDocument());
    // La moyenne ne décrit qu'un quart des événements lus, et la carte le dit à côté d'elle.
    expect(screen.getByText('25% paired')).toBeInTheDocument();
    expect(screen.getByText('2 before source')).toBeInTheDocument();
  });

  it('says nothing about scope when the metric reported none', async () => {
    stubApi([{ ...templateMetric, lastSummary: null }]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('gauge_latency_a_to_b')).toBeInTheDocument());
    expect(screen.queryByText(/paired/)).toBeNull();
  });

  it('puts the scan window of a two-query template on the form', async () => {
    const user = userEvent.setup();
    stubApi([], [latencySuggestion]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('Latency between a and b')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Review & add/ }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Read from/)).toHaveValue('latest-offset');
    expect(within(dialog).getByLabelText(/Max rows \/ side/)).toHaveValue(10000);
    expect(within(dialog).getByLabelText(/Timeout \/ side/)).toHaveValue(30000);
  });

  it('warns on the form when a latency metric is pointed at the oldest records', async () => {
    const user = userEvent.setup();
    stubApi([], [latencySuggestion]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('Latency between a and b')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Review & add/ }));

    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/Read from/), 'earliest-offset');
    expect(await within(dialog).findByText(/stops moving once the topic outgrows the cap/)).toBeInTheDocument();
  });
});

describe('la liste, ses pannes et ses requêtes en vol', () => {
  it('says the list could not be read instead of "No metrics yet"', async () => {
    stubApi([]);
    const answer = mockedAxios.get.getMockImplementation()!;
    mockedAxios.get.mockImplementation((url: string, ...rest: unknown[]) =>
      url === '/api/metrics' ? Promise.reject(new Error('Network Error')) : (answer as (u: string, ...r: unknown[]) => Promise<unknown>)(url, ...rest));
    await renderPage();
    expect(await screen.findByText('Cannot reach the server')).toBeInTheDocument();
    expect(screen.queryByText('No metrics yet')).toBeNull();
  });

  it('shows no SQL for a template whose stale SQL survived a change of mode, and posts none', async () => {
    const user = userEvent.setup();
    stubApi([{ ...templateMetric, templateParams: savableTemplateParams, sql: 'SELECT COUNT(*) AS metric_value FROM stale_table' }]);
    await renderPage();
    await screen.findByText('gauge_latency_a_to_b');
    // The query on the card was one that never runs.
    expect(screen.queryByText(/stale_table/)).toBeNull();
    expect(screen.queryByLabelText('Copy the metric SQL')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Edit this metric' }));
    await user.click(await screen.findByRole('button', { name: 'Save & Activate' }));
    await waitFor(() => expect(mockedAxios.post).toHaveBeenCalledWith('/api/metrics', expect.objectContaining({
      id: 'm-1', templateType: 'TOPIC_TRANSIT_LATENCY', sql: null })));
  });

  it('opens the editor without the refusal of the save that failed on another metric', async () => {
    const user = userEvent.setup();
    stubApi([{ ...templateMetric, templateParams: savableTemplateParams }]);
    const post = mockedAxios.post.getMockImplementation()!;
    mockedAxios.post.mockImplementation((url: string, ...rest: unknown[]) =>
      url === '/api/metrics' ? Promise.reject({ isAxiosError: true, response: { status: 400, data: { error: 'unknown column x' } } })
        : (post as (u: string, ...r: unknown[]) => Promise<unknown>)(url, ...rest));
    await renderPage();
    await user.click(await screen.findByRole('button', { name: 'Edit this metric' }));
    await user.click(await screen.findByRole('button', { name: 'Save & Activate' }));
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Edit this metric' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText(/unknown column x/)).toBeNull();
  });

  // METRICS-CREATION-AUDIT.md, light points: a refusal about the DDL opens the DDL tab.
  it('opens the table DDL tab when the server refuses the definition of the table', async () => {
    const user = userEvent.setup();
    stubApi([{ ...templateMetric, templateParams: savableTemplateParams }]);
    const post = mockedAxios.post.getMockImplementation()!;
    mockedAxios.post.mockImplementation((url: string, ...rest: unknown[]) =>
      url === '/api/metrics' ? Promise.reject({ isAxiosError: true, response: { status: 400,
        data: { error: 'The table definition (CREATE TABLE) failed: Unsupported options found for kafka' } } })
        : (post as (u: string, ...r: unknown[]) => Promise<unknown>)(url, ...rest));
    await renderPage();
    await user.click(await screen.findByRole('button', { name: 'Edit this metric' }));
    await user.click(await screen.findByRole('button', { name: 'Save & Activate' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: /Table DDL/ })).toHaveAttribute('aria-selected', 'true'));
  });

  // METRICS-CREATION-AUDIT.md O1, O2: columns asked for by the editor, a draft written after a pause.
  it('asks for the table columns only once the editor opens, and keeps no value history in the draft', async () => {
    const user = userEvent.setup();
    stubApi([{ ...templateMetric, templateParams: savableTemplateParams, history: [1, 2, 3] }]);
    await renderPage();
    await screen.findByRole('button', { name: 'Edit this metric' });
    expect(mockedAxios.get).not.toHaveBeenCalledWith('/api/metrics/metadata');

    await user.click(screen.getByRole('button', { name: 'Edit this metric' }));
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledWith('/api/metrics/metadata'));
    await waitFor(() => expect(localStorage.getItem('kse:draft:metrics:editor')).not.toBeNull());
    expect(localStorage.getItem('kse:draft:metrics:editor')).not.toContain('"history"');
  });

  // METRICS-CREATION-AUDIT.md U2: say an unpreviewed definition is one, and measure what was saved.
  it('says the definition was never run, and refreshes the metric it saved at once', async () => {
    const user = userEvent.setup();
    const saved = { ...templateMetric, templateParams: savableTemplateParams };
    stubApi([saved]);
    const post = mockedAxios.post.getMockImplementation()!;
    mockedAxios.post.mockImplementation((url: string, ...rest: unknown[]) =>
      url === '/api/metrics' ? Promise.resolve({ data: saved })
        : url === '/api/metrics/m-1/refresh' ? Promise.resolve({ data: { ...saved, lastValue: 42 } })
          : (post as (u: string, ...r: unknown[]) => Promise<unknown>)(url, ...rest));
    await renderPage();

    await user.click(await screen.findByRole('button', { name: 'Edit this metric' }));
    expect(await screen.findByText(/Not previewed/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save & Activate' }));
    await waitFor(() => expect(mockedAxios.post).toHaveBeenCalledWith('/api/metrics/m-1/refresh'));
  });

  // METRICS-CREATION-AUDIT.md U1: Escape, the veil, X and Cancel deleted the work and its draft.
  it('asks before closing an editor the user has written in, and closes an untouched one at once', async () => {
    const user = userEvent.setup();
    stubApi([{ ...templateMetric, templateParams: savableTemplateParams }]);
    await renderPage();

    await user.click(await screen.findByRole('button', { name: 'Edit this metric' }));
    await screen.findByRole('dialog', { name: 'Edit Metric' });
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Edit Metric' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Edit this metric' }));
    const editor = await screen.findByRole('dialog', { name: 'Edit Metric' });
    await user.type(within(editor).getAllByRole('textbox')[0], 'x');
    await user.keyboard('{Escape}');
    expect(await screen.findByText('Discard this metric?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('dialog', { name: 'Edit Metric' })).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem('kse:draft:metrics:editor')).not.toBeNull());

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit Metric' })).toBeNull());
  });
});

describe('la prévisualisation des labels', () => {
  it('waits for the typing to stop before it asks the server to build a consumer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      stubApi([]);
      await renderPage();
      await user.click((await screen.findAllByRole('button', { name: /Add metric/ }))[0]);
      await screen.findByRole('dialog');
      const asked = () => mockedAxios.get.mock.calls.filter(call => String(call[0]).startsWith('/api/metrics/label-preview')).length;
      // Each keystroke in the topic field changed the topic, and each change was a request.
      expect(asked()).toBe(0);
      await vi.advanceTimersByTimeAsync(450);
      expect(asked()).toBe(1);
    } finally { vi.useRealTimers(); }
  });
});

describe('l’éditeur : les labels et le pied du modal', () => {
  const labelled = { ...templateMetric, templateParams: savableTemplateParams, labelFields: ['region'] };
  const previewOf = (topic: string, fields: Record<string, string>, message: string | null = '{}') =>
    ({ data: { topic, timestamp: 1, message, fields } });

  async function openLabelled(user: ReturnType<typeof userEvent.setup>, preview: (topic: string) => unknown) {
    stubApi([labelled]);
    const answer = mockedAxios.get.getMockImplementation()!;
    mockedAxios.get.mockImplementation((url: string, ...rest: unknown[]) =>
      url.startsWith('/api/metrics/label-preview')
        ? Promise.resolve(preview(decodeURIComponent(url.split('topic=')[1])))
        : (answer as (u: string, ...r: unknown[]) => Promise<unknown>)(url, ...rest));
    await renderPage();
    await user.click(await screen.findByRole('button', { name: 'Edit this metric' }));
    return await screen.findByRole('dialog');
  }

  it('keeps the selected labels while the topic is typed, and settles them on the topic finally chosen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const dialog = await openLabelled(user, topic => topic === 'demo.orders.2.validated'
        ? previewOf(topic, { tier: 'gold' })
        : topic === 'demo.orders.1.received' ? previewOf(topic, { region: 'eu' }) : previewOf(topic, {}, null));
      await vi.advanceTimersByTimeAsync(450);
      const region = await within(dialog).findByRole('checkbox', { name: /region/ });
      expect(region).toBeChecked();

      // One character typed, then a partial name that previews nothing: the selection used to be
      // emptied here, with no way back.
      const topic = within(dialog).getByLabelText(/Kafka Topic/);
      await user.type(topic, 'x');
      await vi.advanceTimersByTimeAsync(450);
      // The debounce only starts the preview; its answer lands on later ticks, so wait for it rather
      // than read the DOM on the tick the timer fired (it failed in CI under load, never locally).
      expect(await within(dialog).findByText('No recent message available on this topic.')).toBeInTheDocument();
      await user.type(topic, '{Backspace}');
      await vi.advanceTimersByTimeAsync(450);
      expect(await within(dialog).findByRole('checkbox', { name: /region/ })).toBeChecked();

      // A different topic that really has a message: `region` is not on it.
      await user.clear(topic);
      await user.type(topic, 'demo.orders.2.validated');
      await vi.advanceTimersByTimeAsync(450);
      await within(dialog).findByRole('checkbox', { name: /tier/ });
      expect(within(dialog).getByText('0 selected')).toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('says where the error is when the open tab is not the one that fails, and jumps to it', async () => {
    const user = userEvent.setup();
    stubApi([{ ...templateMetric, templateParams: savableTemplateParams, createTableSql: 'DROP TABLE orders' }]);
    await renderPage();
    await user.click(await screen.findByRole('button', { name: 'Edit this metric' }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByText('Fix errors before saving')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Show the error in the table DDL' }));
    expect(within(dialog).getByRole('tab', { name: /Table DDL/ })).toHaveAttribute('aria-selected', 'true');
    // On the tab that fails there is nothing left to point at.
    expect(within(dialog).queryByRole('button', { name: /Show the error in/ })).toBeNull();
  });
});

describe('the scan window of a two-query template', () => {
  it('reads the recent end for a latency and the whole topic for a count', () => {
    expect(defaultReadMode('TOPIC_TRANSIT_LATENCY')).toBe('latest-offset');
    expect(defaultReadMode('TOPIC_COUNT_DELTA')).toBe('earliest-offset');
  });

  it('refuses what the server would refuse, and says nothing about what it accepts', () => {
    const errors = (params: Record<string, unknown>) =>
      validateScanParams('TOPIC_COUNT_DELTA', params).filter(m => m.level === 'error');

    expect(errors({})).toEqual([]);
    expect(errors({ maxRowsPerSide: '50000', timeoutMs: '5000', readMode: 'latest-offset' })).toEqual([]);
    expect(errors({ maxRowsPerSide: '10k' })).toHaveLength(1);
    expect(errors({ maxRowsPerSide: '0' })).toHaveLength(1);
    expect(errors({ maxRowsPerSide: '2000000' })).toHaveLength(1);
    expect(errors({ timeoutMs: '10' })).toHaveLength(1);
    expect(errors({ readMode: 'group-offsets' })).toHaveLength(1);
  });

  it('refuses an operation the server would refuse, and accepts the four it takes', () => {
    const errors = (operation: string) =>
      validateTemplate('TOPIC_COUNT_DELTA', 'GAUGE',
        { leftSql: 'SELECT 1 AS metric_value FROM a', rightSql: 'SELECT 1 AS metric_value FROM b', operation })
        .filter(m => m.level === 'error');

    for (const ok of ['LEFT_MINUS_RIGHT', 'ABS_DIFF', 'RATIO', 'PERCENT_GAP', 'percent_gap', ''])
      expect(errors(ok)).toEqual([]);
    expect(errors('LEFT_OVER_RIGHT')).toHaveLength(1);
  });

  it('warns rather than refuses a latency read from the earliest offset', () => {
    const msgs = validateScanParams('TOPIC_TRANSIT_LATENCY', { readMode: 'earliest-offset' });
    expect(msgs.filter(m => m.level === 'error')).toEqual([]);
    expect(msgs.some(m => m.level === 'warning')).toBe(true);
    // Le défaut d'un compte est ce même bout du topic, et n'a rien à signaler.
    expect(validateScanParams('TOPIC_COUNT_DELTA', { readMode: 'earliest-offset' })).toEqual([]);
  });
});

describe('le miroir de isSingleTableRead refuse au plus ce que le serveur refuse', () => {
  it('accepte les formes que le lecteur direct sait répondre', () => {
    expect(isSingleTableRead('SELECT COUNT(*) AS metric_value FROM orders')).toBe(true);
    expect(isSingleTableRead('SELECT id AS match_key, ts AS event_time\nFROM demo_orders WHERE status = \'OK\'')).toBe(true);
    // Le serveur accepte le point-virgule final : un miroir plus strict refuserait dans le
    // formulaire une configuration que l'API enregistre sans broncher.
    expect(isSingleTableRead('SELECT COUNT(*) AS metric_value FROM orders;')).toBe(true);
  });

  it('lit un nom de topic à tiret ou entre guillemets comme une seule table', () => {
    for (const table of ['orders-v1', 'demo.orders', '"demo.orders"', '`demo.orders`']) {
      expect(isSingleTableRead(`SELECT COUNT(*) AS metric_value FROM ${table}`)).toBe(true);
    }
    expect(isSingleTableRead('SELECT COUNT(*) AS metric_value FROM orders-v1, b')).toBe(false);
  });

  it('refuse les formes dont le lecteur direct se tromperait en silence', () => {
    expect(isSingleTableRead('SELECT COUNT(*) AS metric_value FROM a JOIN b ON a.id = b.id')).toBe(false);
    expect(isSingleTableRead('SELECT COUNT(*) AS metric_value FROM a, b')).toBe(false);
    expect(isSingleTableRead('SELECT COUNT(*) AS metric_value FROM (SELECT id FROM orders)')).toBe(false);
    expect(isSingleTableRead('WITH recent AS (SELECT * FROM orders) SELECT COUNT(*) AS metric_value FROM recent')).toBe(false);
    expect(isSingleTableRead('SELECT 1 AS metric_value')).toBe(false);
    expect(isSingleTableRead('')).toBe(false);
  });
});

describe('la fenêtre de latence', () => {
  const latency = (params: Record<string, unknown>) => validateScanParams('TOPIC_TRANSIT_LATENCY', params);

  it('refuse une fenêtre sur un côté que le planner répondrait, en nommant lequel', () => {
    const msgs = latency({
      windowMs: '600000',
      sourceSql: 'SELECT id AS match_key, ts AS event_time FROM a',
      targetSql: 'SELECT a.id AS match_key, a.ts AS event_time FROM a JOIN b ON a.id = b.id',
    });
    const error = msgs.find(m => m.level === 'error');
    expect(error?.text).toContain('target');
  });

  it('accepte deux lectures simples et dit ce que la fenêtre coûte au bord', () => {
    const msgs = latency({
      windowMs: '600000',
      sourceSql: 'SELECT id AS match_key, ts AS event_time FROM a',
      targetSql: 'SELECT id AS match_key, ts AS event_time FROM b',
    });
    expect(msgs.some(m => m.level === 'error')).toBe(false);
    expect(msgs.some(m => m.text.includes('trailing edge'))).toBe(true);
  });

  it('ne met plus en garde sur le mode de lecture quand une fenêtre le remplace', () => {
    const base = {
      readMode: 'earliest-offset',
      sourceSql: 'SELECT id AS match_key, ts AS event_time FROM a',
      targetSql: 'SELECT id AS match_key, ts AS event_time FROM b',
    };
    expect(latency(base).some(m => m.level === 'warning')).toBe(true);
    expect(latency({ ...base, windowMs: '600000' }).some(m => m.level === 'warning')).toBe(false);
  });

  it('borne la cadence propre d’une métrique', () => {
    expect(latency({ refreshIntervalMs: '10' }).some(m => m.level === 'error')).toBe(true);
    expect(latency({ refreshIntervalMs: '300000' }).some(m => m.level === 'error')).toBe(false);
    expect(latency({ refreshIntervalMs: '' }).some(m => m.level === 'error')).toBe(false);
  });
});

describe('deux côtés qui ne peuvent pas différer', () => {
  const gap = (params: Record<string, unknown>) =>
    validateTemplate('TOPIC_COUNT_DELTA', 'GAUGE', {
      leftSql: 'SELECT COUNT(*) AS metric_value FROM a',
      rightSql: 'SELECT COUNT(*) AS metric_value FROM b',
      ...params,
    });

  it('reconnaît deux instructions identiques au copier-coller près', () => {
    expect(sameStatement('SELECT COUNT(*)  FROM a', 'select count(*) from a;')).toBe(true);
    expect(sameStatement('SELECT COUNT(*) FROM a', 'SELECT COUNT(*) FROM b')).toBe(false);
    // Deux champs vides ne sont pas « identiques » : leur absence a déjà son propre refus.
    expect(sameStatement('', '')).toBe(false);
  });

  it('refuse un écart entre une chose et elle-même', () => {
    // Zéro pour toujours, et zéro sur cette métrique se lit « aucune perte » — la seule valeur
    // qu'elle ne doit jamais publier par accident.
    const msgs = gap({ rightSql: 'SELECT COUNT(*) AS metric_value FROM a' });
    expect(msgs.some(m => m.level === 'error' && m.text.includes('same statement'))).toBe(true);
  });

  it('refuse aussi le même topic en comptage par offsets, où le SQL n’est pas lu', () => {
    const msgs = gap({ countBy: 'OFFSETS', leftTopic: 'demo.orders', rightTopic: 'demo.orders' });
    expect(msgs.some(m => m.level === 'error' && m.text.includes('same topic'))).toBe(true);
  });

  it('laisse passer deux topics différents', () => {
    const msgs = gap({ countBy: 'OFFSETS', leftTopic: 'demo.a', rightTopic: 'demo.b' });
    expect(msgs.some(m => m.level === 'error')).toBe(false);
  });

  it('refuse une latence corrélée avec elle-même', () => {
    const msgs = validateTemplate('TOPIC_TRANSIT_LATENCY', 'GAUGE', {
      sourceSql: 'SELECT id AS match_key, ts AS event_time FROM a',
      targetSql: 'SELECT id AS match_key, ts AS event_time FROM a',
    });
    expect(msgs.some(m => m.level === 'error' && m.text.includes('correlated with itself'))).toBe(true);
  });
});

describe('la carte porte la mesure et la règle, pas seulement un nombre', () => {
  const gapMetric: MetricConfig = {
    ...templateMetric,
    id: 'm-gap',
    name: 'gauge_gap_a_to_b',
    templateType: 'TOPIC_COUNT_DELTA',
    templateParams: { leftTopic: 'demo.a', rightTopic: 'demo.b', operation: 'LEFT_MINUS_RIGHT' },
    lastValue: 5,
    warningThreshold: 10, criticalThreshold: 50,
    lastSummary: {
      leftValue: 12, rightValue: 7, operation: 'LEFT_MINUS_RIGHT',
      countedBy: 'OFFSETS', readGapMs: 0, sharedScan: false,
      scopeNote: 'Counted from the log’s own offsets.',
    },
  };

  it('affiche les deux côtés, qui sont le diagnostic que « 5 » ne donne pas', async () => {
    stubApi([gapMetric]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('gauge_gap_a_to_b')).toBeInTheDocument());
    expect(screen.getByText('left')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('right')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
  });

  it('offre la règle Prometheus, avec le garde de fraîcheur', async () => {
    stubApi([gapMetric]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('gauge_gap_a_to_b')).toBeInTheDocument());
    expect(screen.getByLabelText('Copy the Prometheus alert rule for this metric')).toBeInTheDocument();
    // La première ligne de la règle est visible sur la carte ; le garde voyage dans ce qui est copié.
    expect(screen.getByText(/explorer_metric_gauge\{metric_id="m-gap"\} >= 50/)).toBeInTheDocument();
  });

  it('dit pourquoi il n’y a pas de règle plutôt que de n’en montrer aucune', async () => {
    stubApi([{ ...gapMetric, warningThreshold: null, criticalThreshold: null }]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('gauge_gap_a_to_b')).toBeInTheDocument());
    expect(screen.getByText('No alert rule from this card')).toBeInTheDocument();
    expect(screen.queryByLabelText('Copy the Prometheus alert rule for this metric')).toBeNull();
  });

  it('suit la direction des seuils dans le signe affiché', async () => {
    // Critique sous l'avertissement : la métrique se lit vers le bas, et « ≥ 0.95 » serait faux.
    stubApi([{ ...gapMetric, lastValue: 0.98, warningThreshold: 0.99, criticalThreshold: 0.95 }]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('gauge_gap_a_to_b')).toBeInTheDocument());
    expect(screen.getByText(/≤ 0.95/)).toBeInTheDocument();
    expect(screen.queryByText(/≥ 0.95/)).toBeNull();
  });
});

describe('les deux côtés dans le temps', () => {
  const withSeries: MetricConfig = {
    ...templateMetric,
    id: 'm-series',
    name: 'gauge_gap_series',
    templateType: 'TOPIC_COUNT_DELTA',
    templateParams: { leftTopic: 'demo.a', rightTopic: 'demo.b' },
    lastValue: 5,
    history: [5, 5, 5],
    componentHistory: { leftValue: [12, 13, 12], rightValue: [7, 8, 7] },
    lastSummary: { leftValue: 12, rightValue: 7, operation: 'LEFT_MINUS_RIGHT' },
  };

  it('trace les composantes dans leur propre boîte, avec une légende', async () => {
    stubApi([withSeries]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('gauge_gap_series')).toBeInTheDocument());
    // La légende nomme les deux séries. « left » et « right » apparaissent aussi à côté du nombre,
    // donc ce qui est vérifié est qu'il y en a deux de chaque : la puce et la légende.
    expect(screen.getAllByText('left')).toHaveLength(2);
    expect(screen.getAllByText('right')).toHaveLength(2);
  });

  it('ne trace rien quand la métrique n’a qu’une valeur', async () => {
    stubApi([{ ...withSeries, componentHistory: null }]);
    await renderPage();

    await waitFor(() => expect(screen.getByText('gauge_gap_series')).toBeInTheDocument());
    // La puce à côté du nombre reste, la légende non : une ligne d'un seul point n'est pas une
    // évolution, et une boîte vide sur chaque carte serait du bruit.
    expect(screen.getAllByText('left')).toHaveLength(1);
  });
});

/*
 * Le fond animé de la page.
 *
 * Ce qui est pinné ici n'est ni le dessin ni la géométrie — jsdom ne dispose rien et n'a pas de
 * canevas — mais la *condition* d'affichage et le contrat de classes, c'est-à-dire les deux
 * seules choses qui se règlent de travers en silence. `metricsHealth.test.ts` pinne la règle au
 * niveau de la règle, ceci la pinne au niveau de la page, et `metricsPulseField.test.ts` couvre
 * la moitié calculatoire du fond.
 */
describe('Metrics pulse backdrop', () => {
  const running = templateMetric;
  const pending = { ...templateMetric, id: 'm-2', name: 'never_ran', lastValue: null, lastUpdateTime: null };
  const failing = { ...templateMetric, id: 'm-3', name: 'broken', errorMessage: 'Table not found' };

  it('is absent while no metric is configured', async () => {
    stubApi([]);
    await renderPage();
    await screen.findByText('No metrics yet');
    expect(screen.queryByTestId('metrics-pulse-backdrop')).toBeNull();
  });

  it('is absent when the only metrics are pending or failing', async () => {
    stubApi([pending, failing]);
    await renderPage();
    await waitFor(() => expect(screen.getByText('broken')).toBeInTheDocument());
    expect(screen.queryByTestId('metrics-pulse-backdrop')).toBeNull();
  });

  /** The background is an opt-in ornament: these cases choose it the way an operator does. */
  const optIn = () => localStorage.setItem('kse:metrics-backdrop', '1');
  afterEach(() => localStorage.removeItem('kse:metrics-backdrop'));

  it('is off by default, even while a metric is running, and the toggle turns it on and off', async () => {
    stubApi([running]);
    await renderPage();
    await screen.findByText(running.name);
    expect(screen.queryByTestId('metrics-pulse-backdrop')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Animated background' }));
    expect(await screen.findByTestId('metrics-pulse-backdrop')).toBeInTheDocument();
    expect(localStorage.getItem('kse:metrics-backdrop')).toBe('1');
    await userEvent.click(screen.getByRole('button', { name: 'Animated background' }));
    expect(screen.queryByTestId('metrics-pulse-backdrop')).toBeNull();
  });

  it('mounts once at least one metric is running, when chosen', async () => {
    optIn();
    stubApi([running]);
    await renderPage();
    await waitFor(() => expect(screen.getByTestId('metrics-pulse-backdrop')).toBeInTheDocument());
  });

  it('stays out of the reading order and takes no pointer', async () => {
    optIn();
    stubApi([running]);
    await renderPage();
    const layer = await screen.findByTestId('metrics-pulse-backdrop');
    expect(layer).toHaveAttribute('aria-hidden', 'true');
    expect(layer.className).toContain('pointer-events-none');

    /*
     * L'ornement est le premier à partir quand l'OS demande moins de mouvement. Le CSS est la
     * moitié visible de cette règle — l'autre est dans le composant, qui ne démarre alors aucune
     * boucle — et c'est celle-ci qui se perdrait en réécrivant une classe.
     */
    expect(layer.className).toContain('motion-reduce:hidden');
  });

  /*
   * Le canevas est bien là, et il ne peint rien ici : jsdom n'a aucune mise en page, donc l'hôte
   * mesure 0×0 et le composant sort *avant* d'appeler `getContext` — que jsdom n'implémente pas
   * et signale bruyamment. Ce cas dit donc deux choses à la fois : la surface de dessin existe,
   * et la suite de tests n'a pas à la faire taire avec un bouchon.
   */
  it('carries a canvas that draws nothing until something has been laid out', async () => {
    optIn();
    stubApi([running]);
    await renderPage();
    const layer = await screen.findByTestId('metrics-pulse-backdrop');
    const canvas = layer.querySelector('canvas');
    expect(canvas).toBeTruthy();
    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
  });

  /*
   * Le calque suit la fenêtre au lieu de défiler avec le contenu.
   *
   * jsdom ne dispose rien, donc ce cas pinne le *contrat de classes* et pas la géométrie ; la
   * mesure, elle, a été prise dans Chromium (page Metrics de la démo, 1440×900 : `absolute
   * inset-0` donnait 844 px de calque pour 2 318 px de contenu et sortait de l'écran au
   * défilement, `sticky top-0 h-0` couvre la zone visible en haut comme en bas). Ce qu'on garde
   * ici, c'est la décision : un retour à `absolute inset-0` la reprendrait en silence.
   */
  it('follows the viewport rather than scrolling away with the content', async () => {
    optIn();
    stubApi([running]);
    await renderPage();
    const layer = await screen.findByTestId('metrics-pulse-backdrop');

    expect(layer.className).toContain('sticky');
    // `h-0` : l'ancre ne prend aucune place dans le flux, sans quoi elle pousserait la page.
    expect(layer.className).toContain('h-0');
    expect(layer.className).not.toContain('absolute');
    expect(layer.className).not.toContain('inset-0');

    // Le débord horizontal annule le `p-6` de la racine, sinon l'ornement serait encadré par la
    // gouttière de la page au lieu d'aller à bord perdu.
    expect(layer.className).toContain('-mx-6');

    const host = layer.firstElementChild as HTMLElement;
    expect(host).toBeTruthy();
    expect(host.className).toContain('absolute');
    expect(host.className).toContain('overflow-hidden');
    expect(host.className).toContain('-top-6');

    /*
     * Et le débord est porté par l'ancre, pas par l'hôte — ce qui a coûté un job CI rouge.
     * Avec `-left-6 -right-6` ici, l'hôte devenait plus large que l'ancre qui le contient, et
     * `layout-probe --check` comptait l'ancre comme rognant son contenu sans moyen d'atteindre
     * le reste : `metrics` passait de 0 à 1 `unreachable` aux deux largeurs. L'hôte doit donc
     * s'en tenir à `inset-x-0`, et rien ne doit dépasser de son parent à aucun niveau.
     */
    expect(host.className).toContain('inset-x-0');
    for (const horizontalBleed of ['-left-6', '-right-6', '-mx-6']) {
      expect(host.className).not.toContain(horizontalBleed);
    }
  });
});
