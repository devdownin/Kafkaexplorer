// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { lazy, Suspense } from 'react';
import type { FC } from 'react';
import { createBrowserRouter, Link, Outlet, RouterProvider } from 'react-router-dom';
import FlowStudioRedirect from './components/FlowStudioRedirect';
import Layout from './components/Layout';
import GlobalErrorReporter from './components/GlobalErrorReporter';
import RouteError from './components/RouteError';
import { ToastProvider } from './components/Toast';
import { ProgressBar, ConfirmProvider } from './components/ui';

/* Code-splitting : chaque page est chargée à la demande (lazy loading), ce qui
   réduit le bundle initial et accélère le premier rendu. */
const Dashboard = lazy(() => import('./pages/Dashboard'));
const QueryWorkbench = lazy(() => import('./pages/QueryWorkbench'));
const TopicExplorer = lazy(() => import('./pages/TopicExplorer'));
const TopicHierarchy = lazy(() => import('./pages/TopicHierarchy'));
const SchemaRegistryExplorer = lazy(() => import('./pages/SchemaRegistryExplorer'));
const Compare = lazy(() => import('./pages/Compare'));
const Lineage = lazy(() => import('./pages/Lineage'));
const Strata3D = lazy(() => import('./pages/Strata3D'));
const Topography = lazy(() => import('./pages/Topography'));
const Metrics = lazy(() => import('./pages/Metrics'));
const Audit = lazy(() => import('./pages/Audit'));
const DeadLetter = lazy(() => import('./pages/DeadLetter'));
const StreamFlow = lazy(() => import('./pages/StreamFlow'));
const Config = lazy(() => import('./pages/Config'));
const Help = lazy(() => import('./pages/Help'));
const MetricsHelp = lazy(() => import('./pages/MetricsHelp'));
const Cluster = lazy(() => import('./pages/Cluster'));
const ProcessMining = lazy(() => import('./pages/ProcessMining'));
const DataModel = lazy(() => import('./pages/DataModel'));
const Mcp = lazy(() => import('./pages/Mcp'));
const McpGuide = lazy(() => import('./pages/McpGuide'));

const PageFallback: FC = () => (
  <div className="flex items-center justify-center h-full min-h-[60vh]">
    <ProgressBar label="Loading" />
  </div>
);

const NotFound: FC = () => (
  <div className="flex flex-col items-center justify-center h-full min-h-[60vh] text-center px-6">
    <p className="text-[64px] font-semibold tracking-tight text-primary/80 tabular-nums leading-none">404</p>
    <h1 className="mt-4 text-lg font-semibold text-on-surface">Page not found</h1>
    <p className="mt-1 text-[13px] text-on-surface-variant max-w-sm">
      The page you're looking for doesn't exist or has moved.
    </p>
    <Link
      to="/"
      className="mt-5 inline-flex items-center gap-2 h-9 px-4 rounded-md bg-primary text-on-primary text-[13px] font-medium hover:bg-primary-dim transition-colors"
    >
      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">arrow_back</span>
      Back to Dashboard
    </Link>
  </div>
);

/** Coquille commune à toutes les routes : le `Layout` et la frontière de chargement. */
const Shell: FC = () => (
  <Layout>
    <Suspense fallback={<PageFallback />}>
      <Outlet />
    </Suspense>
  </Layout>
);

/*
 * Routeur « data » (`createBrowserRouter`) plutôt que `<BrowserRouter>`. Aucun loader n'est
 * utilisé, mais `useBlocker` — le seul moyen d'intercepter une navigation *interne* avant qu'elle
 * n'ait lieu — n'existe que là : sous `<BrowserRouter>` il lève une invariant. C'est ce qui permet
 * à un écran aux réglages non enregistrés de demander confirmation au lieu de les perdre en
 * silence, `beforeunload` ne couvrant que le rechargement et la fermeture d'onglet.
 *
 * Créé au niveau du module : le reconstruire à chaque rendu réinitialiserait l'historique.
 */
const router = createBrowserRouter([
  {
    element: <Shell />,
    /* Sans `errorElement`, react-router affiche le sien : la trace d'erreur, suivie d'un
       « 💿 Hey developer 👋 » adressé à qui a écrit l'application et montré à qui s'en sert.
       Le cas qui arrive vraiment en production est le chunk paresseux disparu après un
       redéploiement — `RouteError` le reconnaît et recharge, au lieu d'exiger de
       l'utilisateur qu'il devine que F5 est la réponse. */
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <Dashboard /> },
      { path: '/query', element: <QueryWorkbench /> },
      { path: '/topic/:name', element: <TopicExplorer /> },
      { path: '/topics/hierarchy', element: <TopicHierarchy /> },
      { path: '/schema-registry', element: <SchemaRegistryExplorer /> },
      { path: '/compare', element: <Compare /> },
      { path: '/lineage', element: <Lineage /> },
      { path: '/strata', element: <Strata3D /> },
      { path: '/topography', element: <Topography /> },
      { path: '/flow-studio', element: <FlowStudioRedirect /> },
      { path: '/metrics', element: <Metrics /> },
      { path: '/metrics/help', element: <MetricsHelp /> },
      { path: '/audit', element: <Audit /> },
      { path: '/dead-letter', element: <DeadLetter /> },
      { path: '/stream-flow', element: <StreamFlow /> },
      { path: '/config', element: <Config /> },
      { path: '/help', element: <Help /> },
      { path: '/cluster', element: <Cluster /> },
      { path: '/process-mining', element: <ProcessMining /> },
      { path: '/data-model', element: <DataModel /> },
      { path: '/mcp', element: <Mcp /> },
      { path: '/mcp/guide', element: <McpGuide /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

const App: FC = () => {
  return (
    <ToastProvider>
      {/* Dans le ToastProvider, parce que c'est la seule place d'où l'on atteint useToast.
          Ne rend rien : il branche les écouteurs `error` / `unhandledrejection`, que rien
          n'écoutait — d'où deux bugs signalés comme « le bouton est inactif » alors qu'une
          exception était levée dans le gestionnaire de clic, en silence. */}
      <GlobalErrorReporter />
      <ConfirmProvider>
        <RouterProvider router={router} />
      </ConfirmProvider>
    </ToastProvider>
  );
};

export default App;
