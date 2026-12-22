// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import ErrorBanner from '../components/ErrorBanner';
import {
  PageHeader, TrendLine, Badge, Button, EmptyState, HelpTip,
  Table, TableHead, TableBody, TableRow, Th, Td,
  Input, Select, TableSkeleton,
  Switch, SortButton,
} from '../components/ui';
import Sparkline from '../components/dashboard/Sparkline';
import type { TopicActivityResponse } from '../api/types';
import { describeApiError } from './queryError';
import {
  ACTIVITY_WINDOWS, ACTIVITY_OFF, describeActivityScope, describeScale, detectSilence, readActivityChoice,
  readActivityScale, windowById, writeActivityChoice, writeActivityScale,
  type ActivityChoice, type ActivityScale,
} from './topicActivity';
import { isRetryTopic, isDeadLetterTopic, deadLetterLabel } from './topicKinds';
import { isInternalTopic } from '../internalTopics';
import { copyText } from '../clipboard';
import { useCatalog } from '../catalogStore';
import {
  REFRESH_OPTIONS, REFRESH_OFF, readRefreshChoice, writeRefreshChoice,
  refreshIntervalMs, activityIntervalMs, describeRefreshStatus, describeAge, isDashboardStale,
  type RefreshChoice,
} from './dashboardRefresh';
import {
  PRODUCTION_SAMPLE_MS, appendProductionSnapshot, calculateProductionRate,
  type ProductionSnapshot,
} from './dashboardProduction';
import { topProducers, matchesQuickFilter, type QuickFilter } from './dashboardInsights';

const PAGE_SIZES = [10, 25, 50, 100];
/*
 * Les deux cadences vivaient ici en constantes de module : `DASHBOARD_REFRESH_MS` (5 s) et
 * `ACTIVITY_REFRESH_MS` (30 s, le cache serveur). Elles sont maintenant dérivées du réglage —
 * voir `dashboardRefresh.ts`, qui garde l'arbitrage du plancher de 30 s pour la colonne
 * d'activité : le choix la ralentit, ne l'accélère jamais.
 */
/** axios n'a pas de délai par défaut : sans ça, un serveur muet laisse la colonne en squelette. */
const ACTIVITY_TIMEOUT_MS = 20000;
const TOPIC_COUNT_KEY = 'dashboard.lastTopicCount';
const SAVED_TOPIC_VIEW_KEY = 'dashboard.savedTopicView';
interface SavedTopicView { query: string; hideEmpty: boolean; hideDlt: boolean; hideInternal: boolean; }
const PAGE_SIZE_KEY = 'dashboard.pageSize';
type SortKey = 'name' | 'size' | 'state' | 'lastMessage';
type SortDir = 'asc' | 'desc';

interface DashboardData {
  topics: string[];
  topicSizes: Record<string, number>;
  totalMessages: number;
  /** Topics whose retained-count lookup failed; zero for them would be misleading. */
  unmeasuredTopics?: string[];
  snapshotAvailable?: boolean;
  tables: string[];
  health: boolean;
  topicLastMessages: Record<string, number | null>;
}


/**
 * « il y a 5 min » se calcule depuis un instant de référence *passé en paramètre* : appeler
 * `Date.now()` en plein rendu rend celui-ci impur, et fait dépendre l'affichage du moment où
 * React a choisi de re-rendre plutôt que de la fraîcheur des données.
 */
function formatLastMessage(ts: number | null | undefined, now: number): string {
  if (!ts) return '—';
  const diff = now - ts;
  if (diff < 60_000) return '< 1 min ago';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [data, setData] = useState<DashboardData | null>(null);
  /** Latest-offset samples are distinct from retained-record totals. */
  const [productionSamples, setProductionSamples] = useState<ProductionSnapshot[]>([]);
  const [productionError, setProductionError] = useState(false);
  const productionRequestedAt = useRef(0);
  const [snapshotFailed, setSnapshotFailed] = useState(false);
  const [hasSuccessfulSnapshot, setHasSuccessfulSnapshot] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState(() => params.get('q') ?? '');
  const [page, setPage] = useState(0);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  /** Frozen at click time: silence is only measured for the currently visible page. */
  const [silentSelection, setSilentSelection] = useState<string[]>([]);
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);
  const [copiedTopic, setCopiedTopic] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [pageSize, setPageSize] = useState(() => {
    const stored = Number(localStorage.getItem(PAGE_SIZE_KEY));
    return PAGE_SIZES.includes(stored) ? stored : 25;
  });
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [hideEmpty, setHideEmpty] = useState(() => params.get('empty') === 'true');
  const [hideDlt, setHideDlt] = useState(() => params.get('dlt') === 'true');
  /**
   * Masquer les topics que l'application s'écrit à elle-même (audit, mappings, journaux MCP…) :
   * ils sont des lignes du cluster comme les autres tant qu'on ne les écarte pas, et sur un
   * cluster où l'on cherche ses propres flux ils sont du bruit. Le préfixe vient du catalogue —
   * `explorer.internal-topic-prefix` en a fait un réglage — jamais d'un littéral `internal.`.
   */
  const [hideInternal, setHideInternal] = useState(() => params.get('internal') === 'true');
  const { internalPrefix } = useCatalog();
  const [savedTopicView, setSavedTopicView] = useState<SavedTopicView | null>(() => {
    try {
      const value = localStorage.getItem(SAVED_TOPIC_VIEW_KEY);
      if (!value) return null;
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed !== 'object' || parsed === null) return null;
      const view = parsed as Record<string, unknown>;
      return typeof view.query === 'string' && typeof view.hideEmpty === 'boolean'
        && typeof view.hideDlt === 'boolean' && typeof view.hideInternal === 'boolean'
        ? { query: view.query, hideEmpty: view.hideEmpty, hideDlt: view.hideDlt, hideInternal: view.hideInternal }
        : null;
    } catch { return null; }
  });
  const saveTopicView = () => {
    const view = { query: searchTerm, hideEmpty, hideDlt, hideInternal };
    localStorage.setItem(SAVED_TOPIC_VIEW_KEY, JSON.stringify(view));
    setSavedTopicView(view);
  };
  const restoreTopicView = () => {
    if (!savedTopicView) return;
    setSearchTerm(savedTopicView.query);
    setHideEmpty(savedTopicView.hideEmpty);
    setHideDlt(savedTopicView.hideDlt);
    setHideInternal(savedTopicView.hideInternal);
    setPage(0);
  };

  /** Marquer les topics de reprise — un signalement, pas un filtre : rien n'est retiré. */
  const [markRetry, setMarkRetry] = useState(false);
  /**
   * Compte des topics à la visite précédente, lu une seule fois. C'était une ref écrite dans un
   * effet et lue pendant le rendu — un état à initialisation paresseuse dit la même chose sans
   * lire une ref là où elle n'a pas encore de valeur. (Le relire à chaque rendu écrasait la
   * référence à chaque sondage de 5 s, et la tendance affichait toujours « No change ».)
   */
  const [previousVisitTopicCount] = useState<number | null>(() => {
    const stored = localStorage.getItem(TOPIC_COUNT_KEY);
    return stored !== null ? Number(stored) : null;
  });
  /** Instant de la dernière réponse : c'est lui qui date les « il y a 5 min », pas le rendu. */
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  /**
   * La fenêtre de la colonne d'activité, ou `off`. C'est un choix et pas une constante parce que
   * la colonne coûte des allers-retours au broker : sur un cluster où elle gêne, on l'éteint.
   */
  const [activityChoice, setActivityChoice] = useState<ActivityChoice>(() => readActivityChoice());
  /**
   * L'échelle verticale des courbes. Un choix de *lecture* : elle ne change ni ce qui est demandé
   * au serveur ni ce que l'énoncé accessible affirme (des valeurs brutes), seulement la forme —
   * et l'en-tête de colonne le dit, une échelle non déclarée étant ce qui rend un graphe trompeur.
   */
  const [activityScale, setActivityScale] = useState<ActivityScale>(() => readActivityScale());

  /**
   * La cadence du sondage. Réglable et extinguible depuis l'écran : chaque tour appelle le broker
   * à travers `/api/dashboard`, donc laisser cette page ouverte toute la journée n'a pas le même
   * coût selon qu'on la regarde travailler ou qu'on la garde sur un second écran.
   */
  const [refreshChoice, setRefreshChoice] = useState<RefreshChoice>(() => readRefreshChoice());

  /** La dernière question posée à `/api/dashboard/activity`, pour ne pas la reposer pour rien. */
  const activityAskedFor = useRef<string | null>(null);

  /**
   * L'instant courant, pour que « il y a 3 min » vieillisse au lieu de rester figé sur la valeur
   * qu'il avait au dernier chargement.
   *
   * Le pas est de 10 s et non de 1 s, et c'est suffisant par construction : sous une cadence
   * rapide, c'est `fetchedAt` qui bouge et provoque le rendu, donc l'âge affiché reste de toute
   * façon celui de la dernière lecture ; sous une cadence lente ou éteinte — le seul cas où cette
   * horloge décide vraiment de ce qui est à l'écran — l'âge se lit en minutes, où 10 s ne se
   * voient pas. Elle ne tourne pas quand l'onglet est caché : personne ne lit un texte qui n'est
   * pas affiché, et le rendu serait pur gaspillage.
   */
  const [now, setNow] = useState(() => Date.now());
  /**
   * La réponse *et* la question à laquelle elle répond. Sans la clé, changer de fenêtre ou de page
   * laissait les courbes précédentes sous le nouvel en-tête le temps d'un aller-retour — une série
   * de 24 h présentée comme la dernière heure. Ce qui ne correspond pas à la clé courante n'est pas
   * affiché, ce qui évite du même coup d'avoir à effacer un état depuis un effet.
   */
  const [activityState, setActivityState] = useState<{
    key: string;
    data: TopicActivityResponse | null;
    /** Une colonne qui n'a pas pu être mesurée le dit sous le tableau — pas des courbes plates. */
    error: string | null;
  } | null>(null);

  useEffect(() => {
    if (data) {
      localStorage.setItem(TOPIC_COUNT_KEY, String(data.topics.length));
    }
  }, [data]);

  /**
   * @param showSpinner remet la page en chargement *avant* l'appel — réservé à une relance
   *   manuelle. Le premier chargement ne le fait pas : la page démarre déjà en `loading`, et
   *   poser un état en plein corps d'effet déclenche un rendu en cascade avant la première peinture.
   * @param reportErrors faux pour le sondage de fond : un aller-retour raté en tâche de fond ne
   *   doit pas remplacer l'écran par une bannière d'erreur.
   */
  /** Le chargement lui-même : rien n'y est posé avant le premier `await`. */
  const loadDashboard = async (reportErrors: boolean) => {
    try {
      const response = await axios.get('/api/dashboard');
      const snapshot: DashboardData = response.data;
      if (snapshot.snapshotAvailable ?? snapshot.health) {
        setData(snapshot);
        setSnapshotFailed(false);
        setHasSuccessfulSnapshot(true);
        setFetchedAt(Date.now());
      } else {
        // Keep the last successfully measured values while showing a degraded broker.
        // The server's failure fallback is an empty catalogue, not proof of zero topics.
        setData(prev => prev ? { ...prev, health: false } : snapshot);
        setSnapshotFailed(true);
      }
      // `loadDashboard` ne tourne que depuis un effet ou un gestionnaire, jamais pendant le
      // rendu — ce que la règle, qui raisonne sur la portée du composant, ne peut pas voir.
      //
      // L'exception `react-hooks/purity` qui se trouvait ici a été **retirée parce qu'elle est
      // devenue inutile, pas parce que le motif a disparu** : sortir la carte de job de ce
      // fichier a déplacé le point où l'analyse du compilateur s'arrête, et la règle ne signale
      // plus cette ligne. `--report-unused-disable-directives` impose de l'enlever — c'est le
      // mécanisme qui empêche les exceptions de survivre à leur raison. Si l'analyse reprend un
      // jour, l'erreur revient et le raisonnement est ici pour la remettre.
      if (reportErrors) {
        setError(null);
      }
    } catch {
      setSnapshotFailed(true);
      if (reportErrors) {
        setError('Failed to fetch dashboard data');
      }
    } finally {
      setLoading(false);
    }
  };

  const fetchData = ({ showSpinner = false, reportErrors = true } = {}) => {
    if (showSpinner) {
      setLoading(true);
      setError(null);
    }
    return loadDashboard(reportErrors);
  };

  useEffect(() => {
    /*
     * Charger au montage *est* un effet, et il finit forcément par poser un état : la règle ne
     * peut pas être satisfaite en restructurant, seulement en confiant le chargement à une
     * bibliothèque de données ou à Suspense — une réarchitecture, pas une correction de lint.
     * L'exception est donc posée ici, à l'endroit qu'elle concerne, plutôt qu'éteinte partout.
     */
    // eslint-disable-next-line react-hooks/set-state-in-effect -- chargement initial
    void loadDashboard(true);
  }, []);

  /** Production snapshots have their own 30-second minimum cadence and request budget. */
  const loadProduction = async () => {
    if (document.visibilityState !== 'visible') return;
    const requestedAt = Date.now();
    if (requestedAt - productionRequestedAt.current < PRODUCTION_SAMPLE_MS) return;
    productionRequestedAt.current = requestedAt;
    try {
      const response = await axios.get<ProductionSnapshot>('/api/dashboard/production', { timeout: 20_000 });
      if (!response.data?.available || !response.data.offsets) {
        setProductionError(true);
        setProductionSamples([]);
        return;
      }
      setProductionError(false);
      setProductionSamples(prev => appendProductionSnapshot(prev, response.data));
    } catch {
      // A missing measurement cannot be interpreted as zero production.
      setProductionError(true);
      setProductionSamples([]);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- asynchronous initial sample
    void loadProduction();
  }, []);

  useEffect(() => {
    const sample = () => {
      if (document.visibilityState === 'visible') void loadProduction();
    };
    const chosen = refreshIntervalMs(refreshChoice);
    const period = chosen === null ? null : Math.max(PRODUCTION_SAMPLE_MS, chosen);
    const intervalId = period === null ? null : window.setInterval(sample, period);
    window.addEventListener('focus', sample);
    document.addEventListener('visibilitychange', sample);
    return () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      window.removeEventListener('focus', sample);
      document.removeEventListener('visibilitychange', sample);
    };
  }, [refreshChoice]);

  /*
   * Le sondage est un effet **distinct** du chargement initial, et c'est ce qui rend la cadence
   * réglable sans effet de bord : les deux ne vivaient qu'ensemble, donc dépendre du réglage
   * aurait rejoué le chargement initial — bannière d'erreur comprise — à chaque changement dans
   * le sélecteur. Ici, changer la cadence réarme une minuterie et ne demande rien de plus.
   */
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        void loadDashboard(false);
      }
    };

    /*
     * Revenir sur l'onglet relit, quelle que soit la cadence — et même quand le sondage est
     * éteint : ce que « off » demande, c'est de ne pas interroger le broker en boucle derrière
     * l'opérateur, pas de lui présenter les chiffres d'il y a une heure au moment précis où il
     * revient les regarder. C'est aussi ce qui rend « off » utilisable plutôt que dangereux.
     */
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);

    const period = refreshIntervalMs(refreshChoice);
    const intervalId = period === null ? null : window.setInterval(refresh, period);

    return () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshChoice]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    const intervalId = window.setInterval(tick, 10000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active instanceof HTMLInputElement
        || active instanceof HTMLTextAreaElement
        || active instanceof HTMLSelectElement
        || active?.isContentEditable
        || document.querySelector('[role="dialog"]')
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleCopyTopic = async (topic: string) => {
    const ok = await copyText(topic);
    if (!ok) return;
    setCopiedTopic(topic);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedTopic(prev => (prev === topic ? null : prev));
    }, 1500);
  };

  /*
   * Filtre, tri et pagination sont remontés au-dessus des retours anticipés — les hooks doivent
   * précéder tout `return`, et la colonne d'activité a besoin de savoir quelles lignes sont à
   * l'écran pour ne mesurer que celles-là. Les mémoriser au passage évite de retrier toute la
   * liste des topics à chaque rendu, dont les vingt-cinq que le sondage de 5 s provoque par minute.
   */
  const getState = useCallback((topic: string) =>
    !data || data.unmeasuredTopics?.includes(topic) ? 'unmeasured'
    : data.topicSizes[topic] === 0 ? 'empty'
    : isDeadLetterTopic(topic) ? 'dlt'
    : 'populated', [data]);

  const filteredTopics = useMemo(() => {
    const silentSet = new Set(silentSelection);
    if (!data) return [] as string[];
    return data.topics
      .filter(t => matchesQuickFilter(t, quickFilter, data.topicSizes, data.unmeasuredTopics, silentSet))
      .filter(t => t.toLowerCase().includes(searchTerm.toLowerCase()))
      .filter(t => !hideEmpty || data.unmeasuredTopics?.includes(t) || (data.topicSizes[t] ?? 0) > 0)
      .filter(t => !hideDlt   || !isDeadLetterTopic(t))
      .filter(t => !hideInternal || !isInternalTopic(t, internalPrefix))
      .sort((a, b) => {
        let cmp = 0;
        if (sortKey === 'name') cmp = a.localeCompare(b);
        else if (sortKey === 'size') {
          // Unknown counts are neither small nor zero; always sort them last.
          const missingA = data.unmeasuredTopics?.includes(a) ?? false;
          const missingB = data.unmeasuredTopics?.includes(b) ?? false;
          if (missingA !== missingB) return missingA ? 1 : -1;
          cmp = (data.topicSizes[a] ?? 0) - (data.topicSizes[b] ?? 0);
        }
        else if (sortKey === 'state') cmp = getState(a).localeCompare(getState(b));
        else if (sortKey === 'lastMessage') {
          const ta = data.topicLastMessages?.[a] ?? null;
          const tb = data.topicLastMessages?.[b] ?? null;
          // null values always go to the end regardless of direction
          if (ta === null && tb === null) cmp = 0;
          else if (ta === null) return 1;
          else if (tb === null) return -1;
          else cmp = ta - tb;
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [data, searchTerm, hideEmpty, hideDlt, hideInternal, internalPrefix, sortKey, sortDir, getState, quickFilter, silentSelection]);

  const totalPages = Math.max(1, Math.ceil(filteredTopics.length / pageSize));
  const pagedTopics = useMemo(
    () => filteredTopics.slice(page * pageSize, (page + 1) * pageSize),
    [filteredTopics, page, pageSize],
  );

  /*
   * Combien de topics la marque désigne, sur la liste filtrée entière et pas sur la page. Sans ce
   * compte, activer l'interrupteur depuis une page qui n'en contient aucun ne produit rien à
   * l'écran — indiscernable d'une bascule qui ne marche pas.
   */
  const retryCount = useMemo(
    () => (markRetry ? filteredTopics.filter(isRetryTopic).length : 0),
    [markRetry, filteredTopics],
  );

  const activityWindow = windowById(activityChoice);
  /*
   * Ce qui déclenche une lecture, c'est la liste des topics *affichés* — pas celle du cluster. Une
   * chaîne plutôt que le tableau : `pagedTopics` est un nouvel objet à chaque tri, et une
   * dépendance par identité relancerait la lecture sans que la question ait changé.
   */
  const activityTopics = pagedTopics.join(',');
  const activityKey = `${activityChoice}|${activityTopics}`;
  const shownActivity = activityState?.key === activityKey ? activityState : null;
  const activity = shownActivity?.data ?? null;
  const activityError = shownActivity?.error ?? null;
  /** Rien de connu pour *cette* question : un squelette, jamais une courbe plate en attendant. */
  const activityLoading = Boolean(activityWindow) && activityTopics !== '' && !shownActivity;

  useEffect(() => {
    if (!activityWindow || !activityTopics) return;
    const controller = new AbortController();
    let dropped = false;
    const key = `${activityWindow.id}|${activityTopics}`;

    const read = async () => {
      try {
        const response = await axios.get<TopicActivityResponse>('/api/dashboard/activity', {
          params: { topics: activityTopics, windowMs: activityWindow.windowMs, buckets: activityWindow.buckets },
          signal: controller.signal,
          timeout: ACTIVITY_TIMEOUT_MS,
        });
        if (dropped) return;
        setActivityState({
          key,
          data: response.data,
          // `available: false` veut dire qu'aucun topic n'a pu être mesuré, ce qui est la seule
          // chose que des courbes ne peuvent pas exprimer : une ligne plate est une réponse.
          error: response.data.available
            ? null
            : (response.data.warnings[0] ?? 'The broker did not answer.'),
        });
      } catch (e) {
        if (dropped || axios.isCancel(e)) return;
        // La raison prend la place des courbes : des lignes plates diraient « aucun trafic », qui
        // est une réponse, sur une question à laquelle rien n'a répondu.
        setActivityState({ key, data: null, error: describeApiError(e, 'Activity could not be read').title });
      }
    };

    /*
     * Relire à l'ouverture seulement si la *question* a changé — la fenêtre, ou les topics
     * affichés. Un changement de cadence réarme la minuterie, il ne pose pas une question de plus
     * au broker ; et « off » surtout ne doit pas déclencher une dernière lecture juste après
     * qu'on lui a dit d'arrêter, ce qui est exactement ce que ferait un effet qui relit à chaque
     * exécution en dépendant du réglage.
     */
    if (activityAskedFor.current !== key) {
      activityAskedFor.current = key;
      void read();
    }
    // Le réglage la ralentit mais ne l'accélère pas — son plancher est le cache serveur — et
    // « off » l'éteint avec le reste : un seul interrupteur, sinon la page continuerait de
    // sonder après qu'on lui a dit d'arrêter.
    const period = activityIntervalMs(refreshChoice);
    const intervalId = period === null ? null : window.setInterval(() => {
      if (document.visibilityState === 'visible') void read();
    }, period);

    return () => {
      dropped = true;
      controller.abort();
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [activityTopics, activityWindow, refreshChoice]);

  if (loading) return (
    <div className="kse-page p-3 md:px-6 md:py-4 space-y-3">
      <PageHeader title="Dashboard" className="items-center" />
      <div className="kse-surface h-[68px] skeleton-shimmer" aria-hidden="true" />
      <TableSkeleton rows={10} columns={5} />
    </div>
  );
  if (!data) return <ErrorBanner message={error ?? 'Failed to load dashboard'} onRetry={() => void fetchData({ showSpinner: true })} />;

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
    setPage(0);
  };

  const handleSearch = (term: string) => {
    setSearchTerm(term);
    setPage(0);
  };

  // Page number list (show max 7 buttons)
  const pageNumbers = (() => {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i);
    if (page < 4) return [0, 1, 2, 3, 4, -1, totalPages - 1];
    if (page > totalPages - 5) return [0, -1, totalPages - 5, totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1];
    return [0, -1, page - 1, page, page + 1, -2, totalPages - 1];
  })();

  const prevCount = previousVisitTopicCount ?? data.topics.length;
  const topicDiff = data.topics.length - prevCount;
  const stale = isDashboardStale(refreshChoice, fetchedAt, now, snapshotFailed);
  const latestRate = productionSamples.length >= 2
    ? calculateProductionRate(productionSamples[productionSamples.length - 2],
        productionSamples[productionSamples.length - 1])
    : null;
  const rateSeries = productionSamples.slice(1).map((sample, i) =>
    calculateProductionRate(productionSamples[i], sample)?.messagesPerSecond ?? null)
    .filter((rate): rate is number => rate !== null);

  const topicTrend = topicDiff > 0 ? `+${topicDiff} since last visit`
                   : topicDiff < 0 ? `${topicDiff} since last visit`
                   : 'No change since last visit';

  /** Combien des lignes affichées portent une vraie mesure — le reste est dit, pas dessiné. */
  const measuredActivityCount = activity
    ? pagedTopics.filter(topic => activity.topics[topic]?.available).length
    : 0;
  const silentTopics = activity
    ? pagedTopics.filter(topic => detectSilence(activity.topics[topic]))
    : [];
  const silentCount = silentTopics.length;
  const rankedProducers = productionSamples.length >= 2
    ? topProducers(productionSamples[productionSamples.length - 2],
        productionSamples[productionSamples.length - 1])
    : [];
  const productionWindowSeconds = productionSamples.length >= 2
    ? Math.round((productionSamples[productionSamples.length - 1].sampledAt
      - productionSamples[productionSamples.length - 2].sampledAt) / 1000)
    : null;
  const emptyTopicCount = data.topics.filter(
    t => !data.unmeasuredTopics?.includes(t) && (data.topicSizes[t] ?? 0) === 0,
  ).length;
  const unmeasuredTopicCount = data.unmeasuredTopics?.length ?? 0;
  const dltTopicCount = data.topics.filter(isDeadLetterTopic).length;
  const activeOptionsCount = [hideEmpty, hideDlt, hideInternal, markRetry].filter(Boolean).length;
  const throughputStatusText = latestRate
    ? `${latestRate.measuredTopics}/${latestRate.totalTopics} topics · ${Math.round(latestRate.seconds)} s`
    : productionError ? 'Production rate unavailable'
    : productionSamples.length >= 2 ? 'Rate unavailable · no comparable topics'
    : productionSamples.length === 1 && productionSamples[0].totalTopics === 0 ? 'No topics to measure'
    : 'Measuring produced offsets…';
  const storedMessagesHint = unmeasuredTopicCount > 0 ? 'Partial (unmeasured topics)' : 'Retained across topics';
  const flinkTablesHint = data.tables.length > 0 ? 'Registered in catalog' : 'None registered';

  const activateQuickFilter = (filter: QuickFilter) => {
    if (filter !== 'all' && filter === quickFilter) {
      setSilentSelection([]);
      setQuickFilter('all');
      setPage(0);
      return;
    }
    if (filter === 'silent' && (!activity || !silentCount)) return;
    setSilentSelection(filter === 'silent' ? silentTopics : []);
    setQuickFilter(filter);
    if (filter !== 'all') {
      setSearchTerm('');
      // Do not silently hide requested rows with previously enabled exclusion switches.
      setHideEmpty(false);
      setHideDlt(false);
      setHideInternal(false);
    }
    setPage(0);
    if (filter !== 'all') {
      document.getElementById('topics')?.scrollIntoView?.({ behavior: 'smooth' });
    }
  };

  function formatRate(value: number) {
    if (value >= 1000) return formatCount(value);
    if (value >= 10) return value.toFixed(0);
    return value.toFixed(value >= 1 ? 1 : 2);
  }

  function formatCount(num: number) {
    if (num >= 1000000000) return (num / 1000000000).toFixed(1) + 'B';
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toString();
  }

  /*
   * Le badge de file morte nomme le suffixe que le topic porte réellement — `DLT` ou `DLQ` — au
   * lieu de dire `DLT` à tout le monde : depuis que les deux orthographes sont reconnues, la
   * seconde moitié des cas se verrait étiqueter d'une convention que son producteur n'a pas suivie.
   */
  const stateBadge = (topic: string, state: string) =>
    state === 'unmeasured' ? <Badge tone="warning">Not measured</Badge>
    : state === 'empty' ? <Badge tone="neutral">Empty</Badge>
    : state === 'dlt' ? <Badge tone="warning" dot>{deadLetterLabel(topic) ?? 'DLT'}</Badge>
    // Presence of retained records is not a Kafka topic health verdict.
    : <span className="text-[12px] text-outline">Has records</span>;

  const pagerBtn = 'inline-flex items-center justify-center w-8 h-8 rounded-md border border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high disabled:opacity-30 disabled:cursor-not-allowed transition-colors';

  return (
    <div className="p-3 md:px-6 md:py-4 space-y-3">
      <PageHeader
        title="Dashboard"
        className="items-center"
        actions={
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
            {/*
              * La page dit quand elle a lu, et ce qu'elle fera ensuite. Tant que la cadence était
              * de 5 s pour tout le monde, la question ne se posait pas ; dès qu'on peut la porter
              * à cinq minutes ou l'éteindre, un chiffre que personne ne peut dater est un chiffre
              * sur lequel personne ne devrait agir. Les deux moitiés ensemble : l'âge seul se lit
              * comme une panne, la cadence seule ne dit pas où l'on en est dans l'intervalle.
              */}
            {stale && (
              <span role="status" className="rounded-md border border-warning/40 bg-warning/10 px-2 py-1 text-[11px] text-warning"
                title={snapshotFailed ? 'The latest cluster read failed; previous values are retained where possible' : 'The latest cluster snapshot is older than the refresh allowance'}>
                {hasSuccessfulSnapshot
                  ? `Stale data · last successful update ${describeAge(fetchedAt, now)}`
                  : 'Cluster data unavailable · no successful snapshot yet'}
              </span>
            )}
            <span className="text-[11px] text-on-surface-variant tabular-nums">
              {describeRefreshStatus(refreshChoice, fetchedAt, now)}
            </span>
            {/*
              * « Off » est une valeur du sélecteur, comme pour la colonne d'activité : chaque tour
              * interroge le broker, donc la cadence doit pouvoir se régler et s'éteindre depuis
              * l'écran, pas seulement depuis un fichier de configuration.
              */}
            <div className="flex items-center gap-1.5 text-[12px] text-on-surface-variant">
              <label htmlFor="dashboard-refresh">Auto-refresh</label>
              <Select
                id="dashboard-refresh"
                value={refreshChoice}
                onChange={e => {
                  const choice = e.target.value as RefreshChoice;
                  setRefreshChoice(choice);
                  writeRefreshChoice(choice);
                }}
                className="h-8 w-auto"
              >
                {REFRESH_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                <option value={REFRESH_OFF}>Off</option>
              </Select>
            </div>
            <Button variant="secondary" size="sm" icon="refresh" onClick={() => void fetchData({ showSpinner: true })}>Refresh</Button>
          </div>
        }
      />

      {/* Unified Telemetry Strip: one compact plane above the primary Topics view. */}
      <section aria-label="Cluster overview" className="kse-surface overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-12 divide-y sm:divide-y-0 lg:divide-x divide-outline-variant/40">
          {/* Only the health segment carries a status border accent; counts stay neutral. */}
          <div className={`kse-stat px-3.5 py-2.5 min-w-0 flex flex-col justify-center bg-transparent lg:col-span-2 border-t-2 ${data.health ? 'border-t-success/70' : 'border-t-error/70 bg-error/5'}`}>
            <p className="text-[11px] font-medium text-on-surface-variant">Cluster Health</p>
            <p className="mt-0.5 inline-flex items-center gap-1.5 text-[16px] font-semibold leading-6 text-on-surface">
              <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${data.health ? 'bg-success' : 'bg-error'}`} />
              {data.health ? 'Healthy' : 'Degraded'}
            </p>
            <p className={`text-[11px] ${data.health ? 'text-success' : 'text-error'}`}>
              {data.health ? 'Broker reachable' : 'Broker unreachable'}
            </p>
          </div>

          <div className="kse-stat px-3.5 py-2.5 min-w-0 flex flex-col justify-center bg-transparent col-span-2 sm:col-span-2 lg:col-span-4">
            <div className="flex items-center justify-between gap-1">
              <p className="text-[11px] font-medium text-on-surface-variant">Message throughput</p>
              <HelpTip
                label="About observed message throughput"
                placement="bottom"
                content={latestRate
                  ? `Observed from produced offsets over ${Math.round(latestRate.seconds)} s (${latestRate.measuredTopics}/${latestRate.totalTopics} topics). Distinct from retained stored messages.`
                  : 'Computed from consecutive latest-offset snapshots (30 s minimum interval). Distinct from retained stored messages.'}
              />
            </div>
            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <p className="text-[18px] font-semibold tracking-tight text-on-surface tabular-nums leading-6">
                  {latestRate ? <>{formatRate(latestRate.messagesPerSecond)} <span className="text-[12px] font-medium text-on-surface-variant">msg/s</span></> : '—'}
                </p>
                <p className="text-[11px] text-on-surface-variant truncate" title={throughputStatusText}>
                  {throughputStatusText}
                </p>
              </div>
              {latestRate && rateSeries.length >= 2 && (
                <TrendLine
                  values={rateSeries}
                  width={88}
                  height={26}
                  label={`Observed produced messages per second across ${rateSeries.length} intervals of this visit`}
                />
              )}
            </div>
          </div>

          <div className="kse-stat px-3.5 py-2.5 min-w-0 flex flex-col justify-center bg-transparent lg:col-span-2">
            <p className="text-[11px] font-medium text-on-surface-variant">Stored messages</p>
            <p className="mt-0.5 text-[18px] font-semibold tracking-tight text-on-surface tabular-nums leading-6">
              {formatCount(data.totalMessages)}
            </p>
            <p className="text-[11px] text-on-surface-variant truncate" title={storedMessagesHint}>
              {storedMessagesHint}
            </p>
          </div>

          <div className="kse-stat px-3.5 py-2.5 min-w-0 flex flex-col justify-center bg-transparent lg:col-span-2">
            <p className="text-[11px] font-medium text-on-surface-variant">Total Topics</p>
            <p className="mt-0.5 text-[18px] font-semibold tracking-tight text-on-surface tabular-nums leading-6">
              {data.topics.length.toLocaleString()}
            </p>
            <p className={`text-[11px] truncate ${topicDiff !== 0 ? 'text-primary' : 'text-on-surface-variant'}`} title={topicTrend}>
              {topicTrend}
            </p>
          </div>

          <div className="kse-stat px-3.5 py-2.5 min-w-0 flex flex-col justify-center bg-transparent lg:col-span-2">
            <p className="text-[11px] font-medium text-on-surface-variant">Flink Tables</p>
            <p className="mt-0.5 text-[18px] font-semibold tracking-tight text-on-surface tabular-nums leading-6">
              {data.tables.length.toLocaleString()}
            </p>
            <p className="text-[11px] text-on-surface-variant truncate" title={flinkTablesHint}>
              {flinkTablesHint}
            </p>
          </div>
        </div>

        {/* Top producers ribbon: shown only once two comparable offset samples exist (0 px while warming up). */}
        {latestRate && rankedProducers.length > 0 && (
          <div
            role="region"
            aria-label="Top producing topics"
            className="px-3.5 py-2 border-t border-outline-variant/40 bg-surface-container-low/60 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[12px]"
          >
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-on-surface-variant shrink-0">
              Top msg/s
              <HelpTip
                label="About top producing topics"
                placement="bottom"
                content={`Ranked by observed offset increases over ${productionWindowSeconds ?? Math.round(latestRate.seconds)} s (${latestRate.measuredTopics}/${latestRate.totalTopics} topics compared), including zero-rate topics. Incomplete or reset topics are excluded; this is not a retained-message ranking.`}
              />
            </span>
            <ol className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1" aria-label="Top five topics by observed production rate">
              {rankedProducers.map(({ topic, messagesPerSecond }, index) => (
                <li key={topic} className="min-w-0 max-w-full">
                  <Link
                    to={`/topic/${encodeURIComponent(topic)}`}
                    title={`${topic} — ${formatRate(messagesPerSecond)} msg/s`}
                    className="inline-flex items-center gap-1.5 min-h-6 max-w-[240px] px-2 py-0.5 rounded-md border border-outline-variant/60 bg-surface-container hover:border-primary/50 hover:bg-surface-container-high transition-colors"
                  >
                    <span className="text-[10px] font-medium text-outline tabular-nums shrink-0">#{index + 1}</span>
                    <span className="truncate font-mono text-[12px] text-primary">{topic}</span>
                    <span className="font-semibold text-[11px] text-on-surface tabular-nums shrink-0">{formatRate(messagesPerSecond)} msg/s</span>
                  </Link>
                </li>
              ))}
            </ol>
            <span className="text-[11px] text-on-surface-variant tabular-nums shrink-0">
              {latestRate.measuredTopics}/{latestRate.totalTopics} topics compared{productionWindowSeconds ? ` · ${productionWindowSeconds} s` : ''}
            </span>
          </div>
        )}
      </section>

      {/* Topics */}
      <section id="topics" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="text-[15px] font-semibold text-on-surface flex items-center gap-1.5 shrink-0">
              Topics
              <span className="text-[12px] font-normal text-on-surface-variant tabular-nums">({filteredTopics.length})</span>
              {markRetry && (
                <span className="text-[12px] font-normal text-primary tabular-nums">
                  {retryCount === 0 ? 'no retry topic' : `${retryCount} marked retry`}
                </span>
              )}
            </h2>

            {/* Diagnostic quick filters integrated directly beside the Topics heading. */}
            <div role="group" aria-label="Diagnostic filters" className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={quickFilter === 'all'}
                onClick={() => activateQuickFilter('all')}
                className={`inline-flex items-center gap-1 min-h-7 px-2.5 rounded-full text-[11px] font-medium border transition-colors ${
                  quickFilter === 'all'
                    ? 'border-primary/50 bg-primary/10 text-primary'
                    : 'border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                }`}
              >
                All <span className="tabular-nums opacity-80">{data.topics.length.toLocaleString()}</span>
              </button>

              <button
                type="button"
                aria-label="Show silent topics on this page"
                aria-pressed={quickFilter === 'silent'}
                disabled={!activity || !silentCount}
                onClick={() => activateQuickFilter('silent')}
                title={activity
                  ? `Among the ${measuredActivityCount.toLocaleString()} topic${measuredActivityCount === 1 ? '' : 's'} measured on this page`
                  : activityWindow ? 'Reading activity…' : 'Activity is off: turn it on below to see them.'}
                className={`inline-flex items-center gap-1 min-h-7 px-2.5 rounded-full text-[11px] font-medium border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  quickFilter === 'silent'
                    ? 'border-primary/50 bg-primary/10 text-primary'
                    : activity && silentCount > 0
                      ? 'border-warning/40 bg-warning/10 text-warning hover:bg-warning/15'
                      : 'border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                }`}
              >
                Silent <span className="tabular-nums">{activity ? silentCount.toLocaleString() : '—'}</span>
              </button>

              <button
                type="button"
                aria-label="Show empty topics"
                aria-pressed={quickFilter === 'empty'}
                onClick={() => activateQuickFilter('empty')}
                className={`inline-flex items-center gap-1 min-h-7 px-2.5 rounded-full text-[11px] font-medium border transition-colors ${
                  quickFilter === 'empty'
                    ? 'border-primary/50 bg-primary/10 text-primary'
                    : 'border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                }`}
              >
                Empty <span className="tabular-nums">{emptyTopicCount.toLocaleString()}</span>
              </button>

              {unmeasuredTopicCount > 0 && (
                <span className="inline-flex items-center gap-0.5 min-h-7 pl-2.5 pr-1 rounded-full text-[11px] font-medium border border-warning/40 bg-warning/10 text-warning tabular-nums">
                  Unmeasured {unmeasuredTopicCount.toLocaleString()}
                  <HelpTip
                    label="About unmeasured topics"
                    placement="bottom"
                    content="Counts unknown, not zero. Retained record lookups failed for these topics."
                  />
                </span>
              )}

              <Link
                to="/dead-letter"
                title="Open dead-letter explorer"
                className="inline-flex items-center gap-1 min-h-7 px-2.5 rounded-full text-[11px] font-medium border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary/40 hover:bg-surface-container-high transition-colors tabular-nums"
              >
                DLT {dltTopicCount.toLocaleString()}
                <span aria-hidden="true" className="material-symbols-outlined text-[13px]">open_in_new</span>
              </Link>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-end">
            <button
              type="button"
              onClick={saveTopicView}
              aria-label="Save view"
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-outline-variant text-[11px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
              title="Save the current topic search and filters in this browser"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[15px]">bookmark_add</span>
              <span className="hidden sm:inline">Save view</span>
            </button>
            {savedTopicView && (
              <button
                type="button"
                onClick={restoreTopicView}
                aria-label="Restore view"
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-primary/40 bg-primary/5 text-[11px] font-medium text-primary hover:bg-primary/10 transition-colors"
                title="Restore saved topic search and filters"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[15px]">bookmark</span>
                <span className="hidden sm:inline">Restore</span>
              </button>
            )}

            <div className="relative w-full max-w-xs sm:w-56 md:w-64">
              <span aria-hidden="true" className="material-symbols-outlined text-on-surface-variant text-[17px] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none">search</span>
              <Input
                ref={searchInputRef}
                className="pl-8 pr-8 h-8 text-[13px]"
                placeholder="Filter topics…"
                aria-label="Filter topics"
                value={searchTerm}
                onChange={e => handleSearch(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape' && searchTerm) {
                    e.preventDefault();
                    handleSearch('');
                  }
                }}
              />
              {searchTerm ? (
                <button
                  type="button"
                  onClick={() => handleSearch('')}
                  aria-label="Clear filter"
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-6 min-h-6 flex items-center justify-center text-outline hover:text-on-surface rounded"
                >
                  <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
              ) : (
                <kbd
                  aria-hidden="true"
                  className="hidden sm:inline-flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 h-5 min-w-5 px-1 text-[10px] text-outline border border-outline-variant rounded pointer-events-none"
                >
                  /
                </kbd>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileOptionsOpen(o => !o)}
              aria-expanded={mobileOptionsOpen}
              className="sm:hidden inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-outline-variant text-[11px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[15px]">tune</span>
              Options{activeOptionsCount > 0 ? ` (${activeOptionsCount})` : ''}
            </button>
          </div>
        </div>

        {/* Display options, on a row of their own: collapsed behind Options on < sm, always visible on sm+. */}
        <div className={`${mobileOptionsOpen ? 'flex' : 'hidden'} sm:flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-1.5 border-y border-outline-variant/40`}
          role="group" aria-label="Topic display options">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {/*
                * `filters` distingue les deux natures de bascule qui se ressemblent ici. « Hide … »
                * change la liste, donc la pagination courante décrit un ensemble qui n'existe plus
                * et il faut revenir en page 1 ; « Mark retry » ne retire rien, et renvoyer
                * l'opérateur au début du tableau pour un changement purement visuel serait un saut
                * que rien ne demande.
                */}
              {([
                { label: 'Hide empty',       value: hideEmpty, set: setHideEmpty, filters: true },
                { label: 'Hide dead letter', value: hideDlt, set: setHideDlt, filters: true },
                { label: 'Hide internal',    value: hideInternal, set: setHideInternal, filters: true },
                { label: 'Mark retry',       value: markRetry, set: setMarkRetry, filters: false },
              ] as const).map(sw => (
                <label key={sw.label} className="flex items-center gap-1.5 cursor-pointer select-none group">
                  <span className="text-[11px] font-medium text-on-surface-variant group-hover:text-on-surface transition-colors whitespace-nowrap">
                    {sw.label}
                  </span>
                  <Switch
                    checked={sw.value}
                    aria-label={sw.label}
                    onChange={value => { sw.set(value); if (sw.filters) setPage(0); }}
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
            {/*
              * La fenêtre pilote la colonne, et « Off » en fait partie : la mesure coûte des
              * allers-retours au broker pour chaque ligne affichée, donc elle doit pouvoir
              * s'éteindre depuis l'écran, pas seulement depuis un fichier de configuration.
              */}
            <div className="flex items-center gap-1.5 text-[12px] text-on-surface-variant">
              <label htmlFor="dashboard-activity-window">Activity</label>
              <Select
                id="dashboard-activity-window"
                value={activityChoice}
                onChange={e => {
                  const choice = e.target.value as ActivityChoice;
                  setActivityChoice(choice);
                  writeActivityChoice(choice);
                }}
                className="h-8 w-auto"
              >
                {ACTIVITY_WINDOWS.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
                <option value={ACTIVITY_OFF}>Off</option>
              </Select>
            </div>

            {/*
              * L'échelle logarithmique existe pour une forme précise : une salve cent fois
              * supérieure au régime ordinaire écrase tout le reste sur la ligne de base. Une
              * option, jamais le défaut — elle change ce que l'image affirme.
              */}
            {activityWindow && (
              <div className="flex items-center gap-1.5 text-[12px] text-on-surface-variant">
                <label htmlFor="dashboard-activity-scale">Scale</label>
                <Select
                  id="dashboard-activity-scale"
                  value={activityScale}
                  onChange={e => {
                    const scale = e.target.value as ActivityScale;
                    setActivityScale(scale);
                    writeActivityScale(scale);
                  }}
                  className="h-8 w-auto"
                >
                  <option value="linear">Linear</option>
                  <option value="log">Log</option>
                </Select>
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[12px] text-on-surface-variant">
              <span>Show</span>
              <Select
                aria-label="Rows per page"
                value={pageSize}
                onChange={e => {
                  const size = Number(e.target.value);
                  setPageSize(size);
                  localStorage.setItem(PAGE_SIZE_KEY, String(size));
                  setPage(0);
                }}
                className="h-8 w-auto"
              >
                {PAGE_SIZES.map(s => <option key={s} value={s}>{s}</option>)}
              </Select>
            </div>
            </div>
        </div>

        {quickFilter !== 'all' && (
          <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
            <Badge tone="primary">{quickFilter === 'empty' ? 'Empty topics' : 'Silent topics · sampled page'}</Badge>
            <span>{filteredTopics.length} matching topic{filteredTopics.length === 1 ? '' : 's'}{quickFilter === 'silent' ? ' from the page measured when the filter was applied' : ''}</span>
            <button type="button" onClick={() => activateQuickFilter('all')}
              className="min-h-6 text-primary hover:underline">Clear quick filter</button>
          </div>
        )}
        <Table>
          <TableHead>
            <tr>
              <Th className="w-1/2"><SortButton k="name" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort}>Topic Name</SortButton></Th>
              <Th><SortButton k="size" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort}>Messages</SortButton></Th>
              <Th>
                <span className="inline-flex items-center gap-0.5">
                  <SortButton k="state" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort}>State</SortButton>
                  <HelpTip
                    label="About topic state"
                    placement="bottom"
                    content="State describes retained records and topic category, not broker health. Unreadable counts are marked “Not measured”."
                  />
                </span>
              </Th>
              <Th><SortButton k="lastMessage" sortKey={sortKey} sortDir={sortDir} onToggle={toggleSort}>Last Message</SortButton></Th>
              {/*
                * Pas de tri sur cette colonne, et c'est une contrainte, pas un oubli : elle n'est
                * mesurée que pour les lignes affichées, donc trier le cluster dessus trierait sur
                * ce qu'on n'a pas lu. Le libellé rappelle la fenêtre, faute de quoi une courbe ne
                * dit pas sur quoi elle porte.
                */}
              {activityWindow && (
                <Th>
                  <span className="flex items-center gap-1.5">
                    Activity
                    <span className="font-normal text-outline normal-case">
                      {activityWindow.label.toLowerCase()}
                      {describeScale(activityScale) && ` · ${describeScale(activityScale)}`}
                    </span>
                  </span>
                </Th>
              )}
              <Th className="text-right">Actions</Th>
            </tr>
          </TableHead>
          <TableBody>
            {pagedTopics.map(topic => (
              <TableRow
                key={topic}
                className="group cursor-pointer"
                onDoubleClick={() => navigate(`/topic/${encodeURIComponent(topic)}`)}
              >
                <Td className="font-mono font-medium text-on-surface">
                  <Link
                    to={`/topic/${encodeURIComponent(topic)}`}
                    className="inline-flex items-center min-h-6 text-on-surface hover:text-primary hover:underline underline-offset-2 transition-colors"
                  >
                    {topic}
                  </Link>
                </Td>
                <Td className="text-on-surface-variant tabular-nums" title={data.unmeasuredTopics?.includes(topic) ? 'Message count could not be measured' : undefined}>
                  {data.unmeasuredTopics?.includes(topic) ? '—' : (data.topicSizes[topic] ?? 0).toLocaleString()}
                </Td>
                <Td>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {stateBadge(topic, getState(topic))}
                    {markRetry && isRetryTopic(topic) && <Badge tone="primary">Retry</Badge>}
                  </span>
                </Td>
                <Td className="text-on-surface-variant tabular-nums" title={data.topicLastMessages?.[topic] ? new Date(data.topicLastMessages[topic]!).toLocaleString() : undefined}>
                  {formatLastMessage(data.topicLastMessages?.[topic], fetchedAt)}
                </Td>
                {activityWindow && (
                  <Td className="py-1.5">
                    <Sparkline
                      topic={topic}
                      activity={activity?.topics[topic]}
                      loading={activityLoading}
                      scale={activityScale}
                    />
                  </Td>
                )}
                <Td className="text-right">
                  {/* 24 x 24 par contrôle : WCAG 2.5.8 sur les trois actions rapides de ligne. */}
                  <div className="inline-flex items-center justify-end gap-0.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyTopic(topic)}
                      title={copiedTopic === topic ? 'Copied!' : 'Copy topic name'}
                      aria-label={`Copy ${topic}`}
                      className={`inline-flex items-center justify-center min-w-6 min-h-6 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-opacity duration-150 ${
                        copiedTopic === topic
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`material-symbols-outlined text-[16px] ${copiedTopic === topic ? 'text-success' : ''}`}
                      >
                        {copiedTopic === topic ? 'check' : 'content_copy'}
                      </span>
                    </button>
                    <Link
                      to={`/query?sql=${encodeURIComponent(`SELECT * FROM "${topic}" LIMIT 50`)}`}
                      title="Query in SQL Editor"
                      aria-label={`Query ${topic} in SQL Editor`}
                      className="inline-flex items-center justify-center min-w-6 min-h-6 rounded text-on-surface-variant hover:text-primary hover:bg-surface-container-high opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100 transition-opacity duration-150"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">terminal</span>
                    </Link>
                    <Link
                      to={`/topic/${encodeURIComponent(topic)}`}
                      className="inline-flex items-center justify-center min-w-6 min-h-6 rounded text-on-surface-variant hover:text-primary hover:bg-surface-container-high transition-colors"
                      title="Explore topic"
                      aria-label={`Explore ${topic}`}
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[19px]">visibility</span>
                    </Link>
                  </div>
                </Td>
              </TableRow>
            ))}
            {pagedTopics.length === 0 && (
              <tr>
                <td colSpan={activityWindow ? 6 : 5}>
                  <EmptyState
                    icon="search_off"
                    title={searchTerm ? 'No matching topics' : 'No topics found'}
                    description={quickFilter !== 'all' ? 'No topics match this quick filter and the current table options.' : searchTerm ? `Nothing matches “${searchTerm}”.` : 'This cluster has no topics yet.'}
                  />
                </td>
              </tr>
            )}
          </TableBody>
        </Table>

        {activityWindow && (
          /*
             Ce que la colonne couvre, et ce qu'elle n'a pas couvert. Une sparkline est bornée par
             construction — un budget de lecture, une rétention, une partition muette — et une
             courbe qui ne dit pas sa portée se lit comme la vérité entière.
          */
          <div className="text-[11px] text-on-surface-variant space-y-0.5">
            <p>
              {activityError
                ? `Activity could not be measured: ${activityError}`
                : describeActivityScope(pagedTopics.length, measuredActivityCount, activityWindow)}
            </p>
            {(activity?.warnings ?? [])
              // Celui qui sert déjà de message d'erreur ne se répète pas deux lignes plus bas.
              .filter(warning => warning !== activityError)
              .slice(0, 2)
              .map(warning => (
                <p key={warning} className="text-warning">{warning}</p>
              ))}
          </div>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-[12px] text-on-surface-variant tabular-nums">
            {filteredTopics.length === 0
              ? 'No results'
              : `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, filteredTopics.length)} of ${filteredTopics.length}`}
          </p>
          <div className="flex items-center gap-1">
            <button onClick={() => setPage(0)} disabled={page === 0} className={pagerBtn} title="First page" aria-label="First page">
              <span className="material-symbols-outlined text-[18px]">first_page</span>
            </button>
            <button onClick={() => setPage(p => p - 1)} disabled={page === 0} className={pagerBtn} aria-label="Previous page">
              <span className="material-symbols-outlined text-[18px]">chevron_left</span>
            </button>
            <div className="flex items-center gap-1 mx-1">
              {pageNumbers.map((n, i) =>
                n < 0 ? (
                  <span key={`ellipsis-${i}`} className="w-8 text-center text-outline text-[12px]">…</span>
                ) : (
                  <button
                    key={n}
                    onClick={() => setPage(n)}
                    aria-label={`Page ${n + 1}`}
                    aria-current={n === page ? 'page' : undefined}
                    className={`w-8 h-8 text-[12px] rounded-md transition-colors tabular-nums ${
                      n === page
                        ? 'bg-primary text-on-primary font-semibold'
                        : 'border border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                    }`}
                  >
                    {n + 1}
                  </button>
                )
              )}
            </div>
            <button onClick={() => setPage(p => p + 1)} disabled={page >= totalPages - 1} className={pagerBtn} aria-label="Next page">
              <span className="material-symbols-outlined text-[18px]">chevron_right</span>
            </button>
            <button onClick={() => setPage(totalPages - 1)} disabled={page >= totalPages - 1} className={pagerBtn} title="Last page" aria-label="Last page">
              <span className="material-symbols-outlined text-[18px]">last_page</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};

export default Dashboard;
