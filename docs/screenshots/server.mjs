// Static server for the built SPA + a stub of the REST API, for the screenshot run.
//
// Screenshots need the real UI, not a mock of it — every component, style and layout here
// is the compiled `src/main/webapp`. What is stubbed is the backend: standing up Kafka,
// Flink and a seeded cluster just to take a picture is neither reproducible nor something
// a documentation build can do. The responses come from fixtures.mjs and are shaped
// against the frontend's own TypeScript contracts.
//
// Any route not listed answers 404 rather than an empty 200: a page that silently renders
// its "nothing here" state would produce a screenshot that quietly lies about the product.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as F from './fixtures.mjs';

const [, , siteDir, portArg] = process.argv;
if (!siteDir) {
  console.error('usage: node server.mjs <built-spa-dir> [port]');
  process.exit(2);
}
const PORT = Number(portArg ?? 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.map': 'application/json',
};

/** Routes are matched in order; the first predicate that answers wins. */
const API = [
  [m => m === '/api/dashboard', () => F.dashboard],
  [m => m === '/api/dashboard/production', () => ({
    offsets: Object.fromEntries(F.dashboard.topics.map(topic => [
      topic, (F.dashboard.topicSizes[topic] ?? 0) + 1000 + Math.floor(Date.now() / 1000),
    ])),
    totalTopics: F.dashboard.topics.length,
    sampledAt: Date.now(),
    available: true,
  })],
  [m => m === '/api/compare/topics', () => F.TOPICS],
  // Reçoit l'URL : la colonne d'activité ne mesure que les topics affichés, donc la réponse
  // dépend de la requête — les autres routes ignorent simplement l'argument.
  [m => m === '/api/dashboard/activity', url => F.topicActivity(url)],
  // `DemoControlController` exists only under `explorer.demo.control.enabled=true`; every other
  // deployment answers 404, which is what the Metrics page then hides its panel on. The
  // screenshots document the product as shipped, not the demo build.
  [m => m === '/api/demo-control', () => ({ [STATUS]: 404 })],
  [m => m === '/api/dashboard/partition-activity', url => F.partitionActivity(url)],
  [m => m === '/api/config', () => F.config],
  [m => m === '/api/cluster', () => F.cluster],
  [m => m === '/api/cluster/configs', () => ({ configs: {} })],
  [m => m === '/api/query/init', () => F.queryInit],
  [m => m === '/api/query/run-sync', () => F.queryResult],
  [m => m === '/api/query/validate', () => ({ valid: true })],
  [m => m.startsWith('/api/query/schema/'), () => F.topicDetail.schema],
  [m => m === '/api/query/ddl-preview', () => F.ddlPreview],
  [m => m === '/api/stream-flow', () => F.streamFlow],
  [m => m === '/api/audit/last', () => F.auditReport],
  [m => m === '/api/audit/history', () => F.auditHistory],
  [m => m.startsWith('/api/topic/') && m.endsWith('/search'), () => F.topicSearch],
  [m => m.startsWith('/api/topic/') && m.endsWith('/consumers'), () => F.topicConsumers],
  [m => m.startsWith('/api/topic/'), () => F.topicDetail],
  // The screenshot server is not a demo-mode deployment: the real controller
  // deliberately answers 404 when the feature is disabled. This explicit stub
  // prevents the Metrics screenshots from being captured with an unstubbed API.
  [m => m === '/api/demo-control', () => ({ [STATUS]: 404 })],
  [m => m === '/api/forecasts', () => F.forecastStatus],
  // Card-driven creation uses this route before the screenshot can show the started state.
  [m => m === '/api/forecasts/series', () => F.forecastApplied],
  [m => m === '/api/forecasts/candidates', () => F.forecastCandidates],
  [m => /^\/api\/forecasts\/candidates\/[^/]+\/history$/.test(m), () => F.forecastHistory],
  [m => /^\/api\/forecasts\/[a-f0-9]{64}\/progress$/.test(m), () => F.forecastProgress],
  [m => /^\/api\/forecasts\/[a-f0-9]{64}\/previous$/.test(m), () => F.forecastPrevious],
  // No shadow model on this deployment: the panel reads a 404 as "not configured" and stops asking.
  [m => /^\/api\/forecasts\/[a-f0-9]{64}\/shadow$/.test(m), () => ({ [STATUS]: 404 })],
  [m => /^\/api\/forecasts\/[a-f0-9]{64}$/.test(m), () => F.forecastSeries],
  [m => m === '/api/assistant/status', () => F.assistantStatus],
  [m => m === '/api/metrics', () => F.metrics],
  [m => m === '/api/metrics/templates', () => F.metricTemplates],
  [m => m === '/api/metrics/refresh-costs', () => F.metricRefreshCosts],
  [m => m === '/api/metrics/metadata', () => ({ demo_orders_1_received: ['id', 'status', 'amount_cents'] })],
  [m => m === '/api/metrics/suggestions', () => F.metricSuggestions],
  [m => m === '/api/metrics/label-preview', url => F.labelPreview(url)],
  [m => m === '/api/data-model', () => F.dataModel],
  [m => m === '/api/data-model/limits', () => F.dataModelLimits],
  [m => m === '/api/lineage', () => F.lineage],
  [m => m === '/api/flow-telemetry/topology', () => F.flowTopology],
  [m => m === '/api/flow-telemetry/history', () => F.flowHistory],
];

/**
 * Les routes que la SPA a demandées et que ce fichier ne sert pas.
 *
 * Elles étaient déjà journalisées, et c'était le problème : le serveur tourne en arrière-plan
 * dans le job CI, donc son avertissement partait dans un flux que personne ne lit. Trois routes
 * ont vécu ainsi — `/api/data-model/limits`, `/api/metrics/label-preview`,
 * `/api/query/ddl-preview` — et ce n'est pas seulement une capture d'écran d'une page amputée :
 * `layout-probe --check` **mesure** ces mêmes pages et fait échouer une PR sur des budgets pris
 * sur du contenu absent. Un gabarit qui mesure une page à qui il manque un panneau ne mesure pas
 * ce qu'il annonce.
 *
 * L'ensemble est donc relevé et exposé, pour que celui qui mesure puisse échouer là-dessus. La
 * règle est celle que la sonde applique déjà à ses états : ce qui n'a pas pu être servi est un
 * échec, jamais un silence.
 */
const unstubbed = new Set();

/** A stub that answers with a status of its own rather than 200: `{ [STATUS]: 404 }`. */
const STATUS = Symbol('status');

const send = (res, status, body, type) => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);

  // The Stream Flow page streams its hops: it reads POST /api/stream-flow/stream with
  // fetch + a ReadableStream and only falls back to the whole-result endpoint when the
  // body is not readable. Emitting one `result` frame is enough to land the finished
  // graph — the progress frames only animate a bar nobody sees in a still image.
  if (pathname === '/api/stream-flow/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(`event: result\ndata: ${JSON.stringify(F.streamFlow)}\n\n`);
    return res.end();
  }

  // Flow Studio SSE stream: emit one deterministic tick frame and close so Playwright reaches
  // `networkidle` cleanly while hydrating particles, ridges, threads, KPIs and hotspots.
  if (pathname === '/api/flow-telemetry/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(`event: tick\ndata: ${JSON.stringify(F.flowTelemetryStreamPayload)}\n\n`);
    return res.end();
  }

  // Hors de `/api/`, donc hors du champ de la SPA : elle ne demande jamais ce chemin, et le
  // préfixe le dit. Avant la branche `/api/` comme avant le repli sur index.html, sinon la
  // coquille répondrait 200 avec du HTML à une question qui attend une liste.
  if (pathname === '/__unstubbed') {
    return send(res, 200, JSON.stringify({ routes: [...unstubbed].sort() }), MIME['.json']);
  }

  // Kafka Strata asks for its activity by POST, the topics in a JSON body (48 long names overflow
  // a request line); the fixture reads a URL, so the body is turned back into one.
  if (req.method === 'POST' && pathname === '/api/dashboard/activity') {
    // Bounded like the real request: 48 names of at most 249 characters fit well inside 64 KB.
    const MAX_BODY = 64 * 1024;
    let raw = '';
    let tooLarge = false;
    req.on('data', chunk => {
      if (tooLarge) return;
      raw += chunk;
      if (raw.length > MAX_BODY) { tooLarge = true; raw = ''; }
    });
    req.on('end', () => {
      if (tooLarge) return send(res, 413, JSON.stringify({ message: 'body too large' }), MIME['.json']);
      let body;
      try { body = JSON.parse(raw || '{}'); } catch { body = {}; }
      if (!Array.isArray(body.topics) || body.topics.length === 0
          || !body.topics.every(name => typeof name === 'string' && name.length > 0 && !name.includes(','))) {
        return send(res, 400, JSON.stringify({ message: 'topics must be a non-empty list of names' }), MIME['.json']);
      }
      const asked = new URL('/api/dashboard/activity', 'http://localhost');
      asked.searchParams.set('topics', body.topics.join(','));
      if (body.windowMs != null) asked.searchParams.set('windowMs', String(body.windowMs));
      if (body.buckets != null) asked.searchParams.set('buckets', String(body.buckets));
      send(res, 200, JSON.stringify(F.topicActivity(asked)), MIME['.json']);
    });
    return;
  }

  if (pathname.startsWith('/api/')) {
    const route = API.find(([match]) => match(pathname));
    if (!route) {
      unstubbed.add(`${req.method} ${pathname}`);
      console.warn(`  ! unstubbed API route: ${req.method} ${pathname}`);
      return send(res, 404, JSON.stringify({ message: `no stub for ${pathname}` }), MIME['.json']);
    }
    const body = route[1](url);
    if (body && body[STATUS]) return send(res, body[STATUS], '', MIME['.json']);
    return send(res, 200, JSON.stringify(body), MIME['.json']);
  }

  // Static asset, else the SPA shell — SpaController does the same thing in production,
  // and without it a deep link like /topic/demo.orders.5.shipped would 404.
  const file = path.join(siteDir, pathname);
  if (pathname !== '/' && fs.existsSync(file) && fs.statSync(file).isFile()) {
    return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] ?? 'application/octet-stream');
  }
  send(res, 200, fs.readFileSync(path.join(siteDir, 'index.html')), MIME['.html']);
});

server.listen(PORT, '127.0.0.1', () => console.log(`stub server on http://127.0.0.1:${PORT}`));
