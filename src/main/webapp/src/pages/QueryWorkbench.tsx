// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMonaco } from '@monaco-editor/react';
import Editor from '../components/ThemedEditor';
import type { editor } from 'monaco-editor';
import '../monaco-setup';
import axios from 'axios';
import { useToast } from '../components/Toast';
import {
  Button, Badge, Input, Select, EmptyState, Tooltip, Segmented, useConfirm, cn,
  useVirtualRows,
} from '../components/ui';
import {
  describeQueryError, describeApiError, offsetLocation,
  type QueryErrorInfo, type QueryErrorLocation,
} from './queryError';
import { resolveScope, resolveScopeAsTables, toTableName } from './sqlScope';
import { toCsv, toJson } from './resultExport';
import {
  sortRows, nextActiveTabId, isResultStale,
  writeStored, readStored, removeStored,
  readLayout, clamp, LAYOUT_STORAGE_KEY, DEFAULT_LAYOUT,
  SPLIT_MIN, SPLIT_MAX, SIDEBAR_MIN, SIDEBAR_MAX, type WorkbenchLayout,
  starterQueries, pushHistory, describeHistoryEntry, formatDuration, type HistoryEntry,
  runShortcutLabel, errorHeadline,
  READ_SCOPES, READ_SCOPE_HELP, readRequestFor, readOptionsOf, readScopeOf, readScopeFromSearch,
  type ReadScope,
  splitStatements, statementIndexAt, offsetAt, resolveOrigin,
  planRun, detectStatementType, previewStatement, isJobModeStatement,
  forgetOldestResults, summariseBatch, describeStatementRun, MAX_RETAINED_BATCH_ROWS,
  buildCompletionEntries, type CompletionEntry,
  type PlannedStatement, type StatementRun,
  readSqlParam, buildQueryLink,
  sidebarSqlFor, sidebarActionLabel,
  describeChangelog, exportColumns, exportRows, explainPlan,
} from './queryWorkbenchLogic';
import { ResultsGrid } from '../components/query/ResultsGrid';
import { ExplainPlanPanel } from '../components/query/ExplainPlanPanel';
import { WindowAssistant } from '../components/query/WindowAssistant';
import { SchemaBrowser, type SchemaInfo, type SavedQuery } from '../components/query/SchemaBrowser';
import { DdlPreviewModal } from '../components/query/DdlPreviewModal';
import { NarrowWindowNotice } from '../components/query/NarrowWindowNotice';
import { RowDetail } from '../components/query/RowDetail';
import { AskBar } from '../components/assistant/AskBar';
import { FixSuggestion } from '../components/assistant/FixSuggestion';
import { useAssistantStatus } from '../components/assistant/useAssistantStatus';
import { assistantAvailability, isFixableError, proposalTabName, proposalTabSql } from './sqlAssistant';
import { randomId } from '../randomId';
import { useStableCallback } from '../useStableCallback';
import { copyText } from '../clipboard';
import { useCatalog } from '../catalogStore';
import type {
  QueryResult,
  DdlPreviewResponse,
  SqlValidationResponse,
  QueryCancelResponse,
  AssistantSqlResponse,
} from '../api/types';

interface Tab { id: string; name: string; sql: string; }


/**
 * Ce qu'une instruction a donné. `executeStatement` le rend, la boucle d'un lot le range dans son
 * entrée : un booléen suffisait pour « faut-il continuer », pas pour « qu'a fait celle-ci ».
 */
interface StatementOutcome {
  status: 'ok' | 'failed' | 'cancelled';
  ms: number;
  rows?: number;
  engine?: string;
  /** Plafond de lignes sous lequel elle a tourné, pour juger sa troncature plus tard. */
  limit?: number;
  result: QueryResult | null;
  error: QueryErrorInfo | null;
}

/** Une entrée de lot. */
type Run = StatementRun;

/** L'icône de chaque issue d'instruction dans la liste d'un lot. */
const STATEMENT_ICON: Record<string, string> = {
  pending: 'schedule',
  running: 'sync',
  ok: 'check_circle',
  failed: 'error',
  cancelled: 'stop_circle',
  skipped: 'remove',
};

/**
 * Isolates the 4 Hz elapsed-time tick during query execution so the 2,500-line workbench does not
 * re-render four times a second while a query is running.
 */
const ElapsedDuration: React.FC<{ since: number | null }> = ({ since }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [since]);
  return <>{formatDuration(since !== null ? Math.max(0, now - since) : 0)}</>;
};

/** Choix de plafond de lignes. La valeur part au backend en `maxRows` — voir runQuery. */
const ROW_LIMITS = [50, 100, 500, 1000, 5000] as const;
const DEFAULT_LIMIT = 50;
/** Les raccourcis tels qu'on les tape sur cette machine — voir `runShortcutLabel`. */
const PLATFORM = typeof navigator === 'undefined' ? '' : (navigator.platform || navigator.userAgent || '');
const RUN_KEY = runShortcutLabel(PLATFORM);
const RUN_ALL_KEY = runShortcutLabel(PLATFORM, true);

/** Ce que le panneau de résultats montre pour un onglet — voir `tabViews`. */
interface TabView {
  results: QueryResult | null;
  panelError: QueryErrorInfo | null;
  ranSql: string | null;
  ranOffsetMode: 'EARLIEST' | 'LATEST' | null;
  ranReadScope: ReadScope | null;
  executionMs: number | null;
  resultLimit: number;
  sortCol: string | null;
  sortDir: 'asc' | 'desc';
  batch: Run[] | null;
  selectedRun: number | null;
}

const EMPTY_TAB_VIEW: TabView = {
  results: null, panelError: null, ranSql: null, ranOffsetMode: null, ranReadScope: null, executionMs: null,
  resultLimit: DEFAULT_LIMIT, sortCol: null, sortDir: 'asc', batch: null, selectedRun: null,
};
/** Profondeur du retour arrière sur les onglets fermés — un filet, pas un historique. */
const CLOSED_TAB_CAP = 5;
const TABS_STORAGE_KEY = 'kse:tabs';
const HISTORY_STORAGE_KEY = 'kse:query-history';
const SAVED_STORAGE_KEY = 'kse:saved-queries';
/**
 * Délai d'écriture des onglets. Ils étaient sérialisés à *chaque frappe* : un `JSON.stringify` de
 * tous les onglets suivi d'une écriture `localStorage` synchrone sur le thread principal, à chaque
 * caractère. Un demi-mégaoctet de requêtes sauvegardées, et la frappe se met à traîner. Ce délai
 * ne change rien à ce qui est conservé — la dernière frappe est écrite, comme avant.
 */
const TABS_PERSIST_DEBOUNCE_MS = 400;
/**
 * L'onglet initial part **vide**.
 *
 * Il était semé d'une requête écrite en dur qui ne pouvait pas s'exécuter : `WINDOW TUMBLING
 * (SIZE 5 MINUTES) … EMIT CHANGES` est de la syntaxe ksqlDB, pas du Flink SQL, et `orders_stream`
 * n'existe dans aucun jeu de données de ce dépôt. Le premier geste évident — ouvrir l'éditeur,
 * appuyer sur Run — échouait donc, sur une erreur de parser depuis que les erreurs utilisateur ne
 * retombent plus sur le lecteur direct. Les propositions de départ sont désormais bâties sur le
 * catalogue réellement chargé (`starterQueries`) et affichées dans le panneau de résultats, où le
 * regard va déjà : elles ne peuvent pas citer une table absente, et il n'y en a aucune quand le
 * catalogue est vide.
 */
const DEFAULT_SQL = '';
// Au-delà de ce nombre de lignes, la grille passe en rendu virtualisé (seules
// les lignes visibles sont montées). En-deçà, on garde le rendu classique —
// aucun changement d'apparence ni de comportement pour le cas courant.
const VIRTUALIZE_THRESHOLD = 200;

/**
 * Plafond client d'une exécution, sans lequel le bouton Run tourne indéfiniment.
 *
 * `axios` n'a pas de timeout par défaut : si le serveur ne répond jamais — runtime Flink bloqué,
 * backend mort, connexion coupée sans FIN — la promesse ne se résout pas, `executing` reste vrai,
 * et l'écran affiche « Running… » pour toujours, sans résultat ni erreur. Volontairement bien
 * au-dessus du budget serveur (le temps de requête plus les attentes d'entrée dans le runtime) :
 * il n'est pas là pour arbitrer une requête lente, seulement pour qu'une requête qui ne reviendra
 * jamais se termine en disant pourquoi.
 */
const REQUEST_TIMEOUT_MS = 120_000;
/*
 * Cadence de relecture du job soumis, et sa borne.
 *
 * Trois secondes parce que ce qu'on guette est une mort précoce — elle arrive dans les premières
 * secondes — et non le déroulé d'un job continu, qui se suit au tableau de bord. Vingt tours, soit
 * une minute : au-delà, un job qui tient est un job qui tourne, et cette page n'est pas un
 * moniteur.
 */
// Hauteur d'une ligne virtualisée (px-4 py-2.5 text-[12px], forcée sur une
// seule ligne) — mesurée sur la première ligne montée, cette valeur sert de
// point de départ.
const EST_ROW_HEIGHT = 37;
let tabCounter = 1;
const newTab = (sql = ''): Tab => ({ id: String(++tabCounter), name: `Query ${tabCounter}`, sql });

/**
 * Restaure les onglets du dernier passage. Les requêtes sauvegardées et l'historique
 * survivaient déjà à un rechargement, pas les onglets : le travail en cours était perdu,
 * et un garde-fou `beforeunload` se contentait d'en avertir. On les persiste, ce qui rend
 * cet avertissement inutile.
 *
 * Un `?sql=` dans l'URL ouvre un onglet supplémentaire au lieu d'écraser le premier —
 * arriver depuis TopicExplorer ne doit pas effacer ce qui était en cours. Le paramètre est ensuite
 * retiré de l'URL par l'appelant (`consumedUrlSql`) : les onglets étant persistés, le laisser en
 * place faisait rouvrir un onglet identique **à chaque rechargement**, indéfiniment.
 *
 * Le SQL arrive **déjà décodé** (`readSqlParam`). Il était redécodé une seconde fois ici, ce qui
 * levait `URIError` sur tout `%` — donc sur n'importe quel `LIKE '%foo%'` — et faisait échouer le
 * montage de la page, l'appel ayant lieu dans un initialiseur `useState`.
 */
function restoreTabs(urlSql: string | null): { tabs: Tab[]; activeTabId: string; consumedUrlSql: boolean } {
  let tabs: Tab[] = [];
  let activeTabId = '';
  const parsed = readStored<{ tabs?: unknown; activeTabId?: unknown } | null>(TABS_STORAGE_KEY, null);
  if (Array.isArray(parsed?.tabs)) {
    tabs = parsed.tabs.filter((t): t is Tab =>
      !!t && typeof t.id === 'string' && typeof t.name === 'string' && typeof t.sql === 'string');
    activeTabId = typeof parsed.activeTabId === 'string' ? parsed.activeTabId : '';
  }

  if (!tabs.length) {
    tabs = [{ id: '1', name: 'Query 1', sql: urlSql ?? DEFAULT_SQL }];
    return { tabs, activeTabId: '1', consumedUrlSql: !!urlSql };
  }

  // Les ids restaurés viennent d'un compteur d'une session précédente : on le repositionne
  // au-dessus, sinon le prochain « + » recréerait un id déjà pris.
  tabCounter = Math.max(tabCounter, ...tabs.map(t => Number(t.id) || 0));

  if (urlSql) {
    const incoming = urlSql;
    // Le même SQL déjà ouvert ne mérite pas un onglet de plus : on active celui qui l'a.
    const existing = tabs.find(t => t.sql.trim() === incoming.trim());
    if (existing) return { tabs, activeTabId: existing.id, consumedUrlSql: true };
    const fromUrl = newTab(incoming);
    return { tabs: [...tabs, fromUrl], activeTabId: fromUrl.id, consumedUrlSql: true };
  }
  return {
    tabs,
    activeTabId: tabs.some(t => t.id === activeTabId) ? activeTabId : tabs[0].id,
    consumedUrlSql: false,
  };
}


const QueryWorkbench: React.FC = () => {
  const { toast } = useToast();
  const confirm = useConfirm();
  const location = useLocation();
  const navigate = useNavigate();

  // ── Schema state ──────────────────────────────────────────────────────────────
  const [schema, setSchema] = useState<SchemaInfo | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});
  const [tableSchemas, setTableSchemas] = useState<Record<string, Record<string, string>>>({});
  const schemaRef = useRef<SchemaInfo | null>(null);
  const tableSchemasRef = useRef<Record<string, Record<string, string>>>({});
  useEffect(() => { schemaRef.current = schema; }, [schema]);
  useEffect(() => { tableSchemasRef.current = tableSchemas; }, [tableSchemas]);

  /*
   * Le préfixe des topics internes vient du catalogue partagé, que `Layout` alimente depuis son
   * sondage de `/api/dashboard` — donc aucune requête de plus, et la même valeur que celle dont
   * le modèle de données se sert. Le catalogue de cette page vient de `/api/query/init`, qui ne
   * le porte pas : deux réponses porteraient deux copies d'un même réglage, ce qui finit par
   * diverger.
   */
  const { internalPrefix } = useCatalog();

  // ── Tabs ──────────────────────────────────────────────────────────────────────
  // Une seule restauration, au premier rendu : relire le stockage à chaque rendu
  // ressusciterait les onglets fermés.
  const [restored] = useState(() => restoreTabs(readSqlParam(location.search)));
  const [tabs, setTabs] = useState<Tab[]>(restored.tabs);
  const [activeTabId, setActiveTabId] = useState(restored.activeTabId);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renamingName, setRenamingName] = useState('');

  // Écriture différée : voir TABS_PERSIST_DEBOUNCE_MS. Un `localStorage` saturé n'invalide pas
  // l'édition en cours, mais il faut le dire une fois — sinon la reprise est perdue en silence.
  const storageWarned = useRef(false);
  useEffect(() => {
    const handle = setTimeout(() => {
      if (writeStored(TABS_STORAGE_KEY, { tabs, activeTabId }) || storageWarned.current) return;
      storageWarned.current = true;
      toast('Browser storage is full — open tabs will not be restored next time.', 'error');
    }, TABS_PERSIST_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [tabs, activeTabId, toast]);

  // Le `?sql=` est consommé une fois, puis retiré de l'URL : les onglets étant persistés, le
  // laisser en place rouvrait le même onglet à chaque F5.
  useEffect(() => {
    if (!restored.consumedUrlSql) return;
    navigate(`${location.pathname}${location.hash}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, au montage
  }, []);

  const activeTab = tabs.find(t => t.id === activeTabId) ?? tabs[0];
  const sql = activeTab.sql;
  const setSql = useCallback((newSql: string) => {
    setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, sql: newSql } : t));
  }, [activeTabId]);

  const addTab = useCallback((sqlText = '', name?: string) => {
    const t = newTab(sqlText);
    if (name) t.name = name;
    setTabs(prev => [...prev, t]);
    setActiveTabId(t.id);
    return t;
  }, []);

  // L'assistant (EMBEDDED-LLM-SCOPE.md) : absent tant que le serveur ne dit pas qu'il peut
  // répondre. Une proposition ouvre un nouvel onglet — jamais l'onglet en cours, jamais un Run.
  const assistantStatus = useAssistantStatus();
  const assistantReady = assistantAvailability(assistantStatus).available;
  const openProposal = useCallback((response: AssistantSqlResponse, question: string | null, mode: 'GENERATE' | 'FIX') => {
    const text = proposalTabSql(response, question);
    if (text) addTab(text, proposalTabName(mode));
  }, [addTab]);

  /**
   * Ferme un onglet. Le SQL qu'il portait n'est plus nulle part — d'où la confirmation dès qu'il
   * y a quelque chose à perdre, comme partout ailleurs dans l'application (`useConfirm`). Le
   * calcul de l'onglet suivant est sorti de l'updater : celui-ci doit être pur.
   */
  /**
   * Les derniers onglets fermés, le plus récent en tête.
   *
   * Fermer un onglet demandait confirmation quand il portait du SQL — la moitié bon marché du
   * problème — mais restait sans retour possible, et ce texte n'existe nulle part ailleurs. Le
   * `Toast` partagé ne porte qu'un message et un ton, pas d'action : offrir l'annulation par là
   * aurait été une modification du système de composants pour un seul écran. La barre d'onglets,
   * elle, est exactement l'endroit où l'on cherche un onglet disparu.
   *
   * En mémoire seulement, et borné : c'est un filet pour le geste qu'on vient de faire, pas un
   * historique. Un rechargement de page le vide, ce que la persistance des onglets rend acceptable
   * — ce qui est perdu là est ce qu'on a explicitement confirmé vouloir fermer.
   */
  const [closedTabs, setClosedTabs] = useState<Tab[]>([]);
  const tabsRef = useRef(tabs);
  const evictTabViewRef = useRef<(id: string) => void>(() => {});
  useEffect(() => { tabsRef.current = tabs; }, [tabs]);

  const closeTab = useCallback(async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const tab = tabsRef.current.find(t => t.id === id);
    if (tabsRef.current.length === 1 || !tab) return;
    if (tab.sql.trim()) {
      const ok = await confirm({
        title: 'Close this tab?',
        description: <>“{tab.name}” holds SQL that is not saved anywhere else. Save it first if you want to keep it.</>,
        confirmLabel: 'Close',
        tone: 'danger',
      });
      if (!ok) return;
    }
    const latest = tabsRef.current;
    if (latest.length === 1) return;
    setActiveTabId(prev => nextActiveTabId(latest, id, prev));
    setTabs(prev => prev.filter(t => t.id !== id));
    setClosedTabs(prev => [tab, ...prev].slice(0, CLOSED_TAB_CAP));
    evictTabViewRef.current(id);
  }, [confirm]);

  /** Rouvre le dernier onglet fermé, tel qu'il était, et l'active. */
  const reopenClosedTab = useCallback(() => {
    setClosedTabs(prev => {
      const [restored, ...rest] = prev;
      if (!restored) return prev;
      setTabs(current => (current.some(t => t.id === restored.id) ? current : [...current, restored]));
      setActiveTabId(restored.id);
      return rest;
    });
  }, []);

  const startRename = (tab: Tab, e: React.MouseEvent) => {
    e.stopPropagation();
    setRenamingTabId(tab.id);
    setRenamingName(tab.name);
  };

  const commitRename = () => {
    if (renamingTabId && renamingName.trim()) {
      setTabs(prev => prev.map(t => t.id === renamingTabId ? { ...t, name: renamingName.trim() } : t));
    }
    setRenamingTabId(null);
  };

  // ── Named saved queries ───────────────────────────────────────────────────────
  const [savedQueries, setSavedQueries] = useState<SavedQuery[]>(
    () => readStored<SavedQuery[]>(SAVED_STORAGE_KEY, []),
  );
  const [saveInputVisible, setSaveInputVisible] = useState(false);
  const [saveInputName, setSaveInputName] = useState('');

  // Retourne ce que l'écriture a donné : une sauvegarde qui n'a pas été écrite ne doit pas
  // s'annoncer « Saved » — elle disparaîtra au rechargement.
  const persistSaved = (next: SavedQuery[]): boolean => {
    setSavedQueries(next);
    return writeStored(SAVED_STORAGE_KEY, next);
  };

  const saveQuery = async () => {
    const name = saveInputName.trim() || activeTab.name;
    if (!sql.trim()) { toast('Nothing to save — the tab is empty', 'info'); return; }
    // Enregistrer deux fois sous le même nom laissait deux entrées indiscernables dans la liste.
    const existing = savedQueries.find(q => q.name === name);
    if (existing && existing.sql !== sql) {
      const ok = await confirm({
        title: `Replace “${name}”?`,
        description: <>A saved query already goes by that name. Its SQL will be overwritten.</>,
        confirmLabel: 'Replace',
      });
      if (!ok) return;
    }
    const entry: SavedQuery = { id: existing?.id ?? randomId(), name, sql, savedAt: Date.now() };
    const written = persistSaved([entry, ...savedQueries.filter(q => q.id !== entry.id)]);
    setSaveInputVisible(false);
    setSaveInputName('');
    toast(
      written ? `Saved "${name}"` : `"${name}" is listed but could not be stored — browser storage is full`,
      written ? 'success' : 'error',
    );
  };

  const deleteSavedQuery = async (id: string) => {
    const q = savedQueries.find(s => s.id === id);
    const ok = await confirm({
      title: 'Delete saved query?',
      description: q ? <>“{q.name}” will be removed from your saved queries.</> : undefined,
      confirmLabel: 'Delete',
      tone: 'danger',
      icon: 'delete',
    });
    if (ok) persistSaved(savedQueries.filter(s => s.id !== id));
  };

  const loadSavedQuery = (q: SavedQuery) => {
    addTab(q.sql, q.name);
    toast(`Loaded "${q.name}" in new tab`, 'success');
  };

  // ── Monaco: editor ref + keybindings + providers ──────────────────────────────
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const monaco = useMonaco();
  const runQueryRef = useRef<() => void>(() => {});
  const runAllRef = useRef<() => void>(() => {});

  /**
   * Le raccourci ⌘↵ était enregistré dans un effet dépendant du seul `monaco`, qui abandonnait si
   * `editorRef.current` était encore nul. Monaco étant désormais empaqueté localement
   * (`monaco-setup`), `useMonaco()` résout très tôt — souvent avant que `<Editor>` ait monté — et
   * l'effet ne se rejouait jamais ensuite : le raccourci documenté sur la barre d'outils ne
   * s'installait pas. On l'enregistre au montage de l'éditeur, seul instant où l'instance existe
   * à coup sûr.
   */
  const registerEditorCommands = useCallback((ed: editor.IStandaloneCodeEditor, m: typeof monaco) => {
    if (!m) return;
    ed.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.Enter, () => runQueryRef.current());
    // Le pendant clavier de « Run all ». Le bouton n'apparaît qu'au-delà d'une instruction ; le
    // raccourci se contente d'exécuter ce qu'il y a, quel qu'en soit le nombre.
    ed.addCommand(m.KeyMod.CtrlCmd | m.KeyMod.Shift | m.KeyCode.Enter, () => runAllRef.current());
    ed.addCommand(m.KeyMod.CtrlCmd | m.KeyMod.Shift | m.KeyCode.KeyF, () => {
      void ed.getAction('editor.action.formatDocument')?.run();
    });
  }, []);

  // Le fournisseur de formatage SQL vit dans `monaco-setup` : il est global à l'instance Monaco,
  // et l'enregistrer depuis cette page le retirait des trois autres éditeurs SQL de l'application.

  /** Portée mémoïsée de l'autocomplétion — inclut l'URI du modèle Monaco (un modèle par onglet). */
  const scopeCacheRef = useRef<{ uri: string; version: number; catalogKey: string; scope: string[] }>(
    { uri: '', version: -1, catalogKey: '', scope: [] },
  );

  /**
   * Propositions mémoïsées, clefées sur les identités du catalogue, des schémas chargés et de la
   * portée : reconstruire quelques centaines d'objets par caractère tapé pour un résultat
   * identique était le coût principal de la complétion.
   */
  const completionCacheRef = useRef<{
    catalogue: SchemaInfo | null;
    loaded: Record<string, Record<string, string>> | null;
    scope: readonly string[] | null;
    entries: CompletionEntry[];
  }>({ catalogue: null, loaded: null, scope: null, entries: [] });

  // Auto-completion provider
  useEffect(() => {
    if (!monaco) return;
    const KINDS = {
      table: monaco.languages.CompletionItemKind.Class,
      column: monaco.languages.CompletionItemKind.Field,
      keyword: monaco.languages.CompletionItemKind.Keyword,
    } as const;
    const disp = monaco.languages.registerCompletionItemProvider('sql', {
      triggerCharacters: [' ', '\n', '.'],
      provideCompletionItems: (_model, position) => {
        const word = _model.getWordUntilPosition(position);
        const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn };
        const catalogue = schemaRef.current;
        const loaded = tableSchemasRef.current;
        /*
         * `resolveScope` fait deux passes de regex sur tout le document, et il était rappelé à
         * chaque frappe : le provider est invoqué sur chaque caractère (`quickSuggestions`). La
         * portée ne peut changer qu'avec le texte ou avec le catalogue chargé, donc on la garde
         * jusqu'à ce que l'un des deux bouge. `getVersionId()` s'incrémente à chaque édition du
         * modèle, ce qui en fait exactement la clé voulue.
         */
        const version = _model.getVersionId();
        const uri = _model.uri.toString();
        const catalogKey = Object.keys(loaded).join('|');
        const cache = scopeCacheRef.current;
        if (cache.uri !== uri || cache.version !== version || cache.catalogKey !== catalogKey) {
          cache.uri = uri;
          cache.version = version;
          cache.catalogKey = catalogKey;
          cache.scope = resolveScope(_model.getValue(), Object.keys(loaded));
        }

        /*
         * Les propositions elles-mêmes ne dépendent que du catalogue, des schémas chargés et de la
         * portée : elles étaient pourtant refabriquées à chaque caractère — un objet par table, un
         * `toTableName()` et un `sortText` interpolé par topic, un `Object.entries` par table. La
         * clé de ce cache est faite d'**identités d'objets**, pas de chaînes : `cache.scope` n'est
         * remplacé que quand la portée est recalculée ci-dessus, si bien qu'entre deux frappes la
         * comparaison est celle de trois références.
         */
        const entryCache = completionCacheRef.current;
        if (entryCache.catalogue !== catalogue || entryCache.loaded !== loaded || entryCache.scope !== cache.scope) {
          entryCache.catalogue = catalogue;
          entryCache.loaded = loaded;
          entryCache.scope = cache.scope;
          entryCache.entries = buildCompletionEntries(catalogue, loaded, cache.scope);
        }

        // Seule la plage change d'un appel à l'autre : elle suit le mot sous le curseur.
        return {
          suggestions: entryCache.entries.map(entry => ({
            label: entry.label,
            kind: KINDS[entry.kind],
            insertText: entry.insertText,
            detail: entry.detail,
            documentation: entry.documentation,
            sortText: entry.sortText,
            range,
          })),
        };
      },
    });
    return () => disp.dispose();
  }, [monaco]);

  // Hover provider: schema tooltip on table names
  useEffect(() => {
    if (!monaco) return;
    const disp = monaco.languages.registerHoverProvider('sql', {
      provideHover: (_model, position) => {
        const word = _model.getWordAtPosition(position);
        if (!word) return null;
        // Le survol ne reconnaissait que les tables Flink, comme la complétion : survoler un nom
        // écrit par la barre latérale elle-même n'affichait rien.
        const catalogue = schemaRef.current;
        const isTable = (catalogue?.tables ?? []).includes(word.word);
        const topic = (catalogue?.topics ?? []).find(t => toTableName(t) === word.word);
        if (!isTable && !topic) return null;
        const cols = tableSchemasRef.current[word.word];
        const heading = isTable
          ? `**Flink Table** \`${word.word}\``
          : `**Kafka topic** \`${topic}\`\n\n_Registered as \`${word.word}\` on first use_`;
        const hasCols = cols && Object.keys(cols).length > 0;
        const body = hasCols
          ? `${heading}\n\n| Column | Type |\n|--------|------|\n${Object.entries(cols).map(([c, t]) => `| \`${c}\` | \`${t}\` |`).join('\n')}`
          : `${heading}\n\n_Expand in sidebar to load schema_`;
        return {
          range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
          contents: [{ value: body }],
        };
      },
    });
    return () => disp.dispose();
  }, [monaco]);

  // ── Query state ───────────────────────────────────────────────────────────────
  const [results, setResults] = useState<QueryResult | null>(null);
  const [executing, setExecuting] = useState(false);
  // Miroir synchrone de `executing` : un état React n'est pas encore à jour quand deux ⌘↵ se
  // suivent dans le même tick, et c'est précisément ce qu'il faut refuser.
  const executingRef = useRef(false);
  const [executionMs, setExecutionMs] = useState<number | null>(null);
  /*
   * Le temps qui passe pendant une exécution (SQL-EDITOR-AUDIT.md, X4). Rien ne comptait les
   * secondes, et le panneau affichait « No results yet » à côté de « Execution … ».
   */
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  /** SQL de la requête qui a produit `results` — sert à marquer l'affichage périmé. */
  const [ranSql, setRanSql] = useState<string | null>(null);
  /**
   * Le mode d'offset réellement envoyé avec `results`, et non celui que le sélecteur affiche à
   * l'instant : c'est lui qui dit pourquoi le lecteur direct a répondu, et le sélecteur peut avoir
   * bougé depuis. Le backend ne le dit plus dans `warnings` — un aiguillage voulu n'est pas un
   * repli, et une réserve présente à chaque requête cesse d'être lue —, donc la pastille du moteur
   * porte la raison.
   */
  const [ranOffsetMode, setRanOffsetMode] = useState<'EARLIEST' | 'LATEST' | null>(null);
  /** Le réglage de lecture et le plafond du résultat affiché — voir `staleResults` (X7). */
  const [ranReadScope, setRanReadScope] = useState<ReadScope | null>(null);
  /**
   * Le lot en cours ou terminé, une entrée par instruction, ou `null` quand la dernière exécution
   * n'en portait qu'une. C'est lui qui garde ce que chaque instruction a donné — voir `runBatch`.
   */
  const [batch, setBatch] = useState<Run[] | null>(null);
  /** L'entrée du lot que la grille affiche. */
  const [selectedRun, setSelectedRun] = useState<number | null>(null);
  /**
   * Un lot est en cours. Distinct de `executingRef`, qui retombe entre deux instructions : c'est
   * dans cet intervalle qu'un ⌘↵ lançait une requête concurrente de la boucle.
   */
  const batchRef = useRef(false);
  /** L'onglet d'une exécution en cours, lot compris, ou `null` — voir `tabViews`. */
  const [runTabId, setRunTabId] = useState<string | null>(null);
  /** Stop a été demandé pendant un lot — relu par la boucle, qui s'arrête à l'instruction suivante. */
  const batchCancelRef = useRef(false);
  /** Dernier SQL que le validateur backend a accepté, pour ne pas le lui redemander à l'identique. */
  const validatedSqlRef = useRef<string | null>(null);
  // Plafond de lignes réellement envoyé au backend. Il était figé à 50 côté serveur
  // (`explorer.default-max-rows`) et deviné côté UI par une constante du même nom.
  const [maxRows, setMaxRows] = useState<number>(DEFAULT_LIMIT);
  // Le plafond de la requête qui a produit `results` — c'est lui qui dit si le résultat
  // est tronqué, pas la valeur courante du sélecteur (que l'utilisateur a pu changer depuis).
  const [resultLimit, setResultLimit] = useState<number>(DEFAULT_LIMIT);
  // Annulation : le run en cours et son AbortController. L'id est généré par le client,
  // sinon on ne le connaîtrait qu'une fois la requête terminée — trop tard pour l'annuler.
  const abortRef = useRef<AbortController | null>(null);
  const runningQueryIdRef = useRef<string | null>(null);
  /*
   * L'origine du fragment exécuté est **dérivée du texte courant** (`resolveOrigin`), non retenue
   * au moment du run. Figée, elle devenait fausse dès la première édition : ajouter une ligne
   * au-dessus décalait le « Jump to line » d'autant, et `updateSql` la remettait à `null` — ce qui
   * ramenait la position d'une instruction quelconque au haut du document, puisque `results.error`,
   * lui, survit à l'édition. Dérivée, elle suit le texte, et vaut `null` quand ce qui a été exécuté
   * n'y est plus : la position est alors retirée plutôt que devinée.
   */
  // Reflète la présence d'une sélection non vide, pour libeller le bouton en conséquence.
  const [hasSelection, setHasSelection] = useState(false);
  /**
   * Décalage du curseur dans le document, pour désigner l'instruction à exécuter. Écrit à chaque
   * mouvement du curseur : React abandonne le rendu quand la valeur ne change pas, et ce qui en
   * dépend (l'index d'instruction) ne change qu'en franchissant un `;`.
   */
  const [cursorOffset, setCursorOffset] = useState(0);
  const statements = useMemo(() => splitStatements(sql), [sql]);
  const cursorStatement = useMemo(
    () => statementIndexAt(statements, cursorOffset),
    [statements, cursorOffset],
  );
  /**
   * Un seul réglage de lecture (SQL-EDITOR-AUDIT.md, X3) : « quels enregistrements ? ». Les trois
   * champs d'avant en sont dérivés, pour les liens partagés et l'historique, qui les gardent.
   */
  const [readScope, setReadScope] = useState<ReadScope>(() => readScopeFromSearch(location.search));
  const { engineMode, offsetMode, boundedSnapshot } = readOptionsOf(readScope);
  const [panelError, setPanelError] = useState<QueryErrorInfo | null>(null);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  /**
   * Ligne ouverte dans le panneau de détail, par index dans `sortedRows`. Un index, et non la
   * ligne elle-même : deux lignes identiques existent, et c'est la position affichée qui doit
   * répondre aux flèches. Il est remis à zéro dès que le tri ou le résultat change, l'index
   * n'ayant plus le même sens.
   */
  const [detailIndex, setDetailIndex] = useState<number | null>(null);
  const [detailColumn, setDetailColumn] = useState<string | null>(null);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  // Une nouvelle erreur (ou un nouveau résultat) referme le détail : ajusté pendant le rendu,
  // le motif documenté pour un état dérivé, plutôt qu'un effet qui laissait le détail de
  // l'erreur précédente ouvert le temps d'un rendu.
  const [errorSource, setErrorSource] = useState<unknown>(null);
  if (errorSource !== (panelError ?? results)) {
    setErrorSource(panelError ?? results);
    setShowErrorDetails(false);
  }

  const sortedRows = useMemo(
    () => (results?.rows ? sortRows(results.rows, sortCol, sortDir) : []),
    [results, sortCol, sortDir],
  );

  const runOrigin = useMemo(() => resolveOrigin(sql, ranSql), [sql, ranSql]);

  // Erreur classée (titre lisible + piste + position) — voir queryError.ts.
  // Une requête rejetée avant exécution (mode, validateur backend) passe par le même
  // panneau que l'échec d'exécution : même titre lisible, même piste, même marqueur
  // Monaco. Un rejet pré-vol l'emporte, puisqu'il n'y a alors aucun résultat.
  const queryError = useMemo(() => {
    const info = panelError ?? (results?.error ? describeQueryError(results.error) : null);
    if (!info) return null;
    // Ramène la position dans le repère du document quand seule la sélection a été exécutée.
    // Plus d'origine résoluble : le texte mesuré a disparu de l'onglet, et pointer une ligne
    // quand même désignerait autre chose que ce dont le moteur parle. Le message brut garde sa
    // ligne et sa colonne, relatives à ce qui avait été envoyé.
    if (!runOrigin) return { ...info, location: undefined };
    return { ...info, location: offsetLocation(info.location, runOrigin) };
  }, [panelError, results, runOrigin]);

  // Le résultat bute sur son propre plafond → il est probablement incomplet.
  const truncated = !!results && !results.error && results.rows.length >= resultLimit;

  /**
   * Le résultat est-il un changelog, et que faut-il en dire.
   *
   * Ce que le serveur en dit voyage déjà dans `warnings`, qui sont rendus au-dessus de la grille
   * — c'est la seule forme qu'un export, une capture d'écran ou un appel direct à l'API emporte.
   * Ce qui s'ajoute ici est ce que seule l'interface peut faire : marquer chaque ligne, et changer
   * ce que « limit reached » veut dire.
   */
  const changelog = useMemo(
    () => describeChangelog(results && !results.error ? results.changelog : null),
    [results],
  );

  /** Le plan d'un EXPLAIN, à rendre comme du texte plutôt que comme une cellule de grille. */
  const plan = useMemo(
    () => explainPlan(ranSql, results && !results.error ? results : null),
    [ranSql, results],
  );

  /** L'instruction du lot en cours d'exécution, ou -1. Dérivé : deux sources se contrediraient. */
  const runningStatement = useMemo(
    () => (batch ? batch.findIndex(r => r.status === 'running') : -1),
    [batch],
  );
  /*
   * Le résultat appartient à son onglet (SQL-EDITOR-AUDIT.md, X1).
   *
   * Lignes, erreur, durée, tri et lot étaient des états de la page, le SQL un état de l'onglet : un
   * onglet vide montrait les lignes du précédent, et l'échec d'une requête dans l'onglet 2 s'affichait
   * au-dessus du SQL valide de l'onglet 1, dont les lignes étaient perdues. Au changement d'onglet,
   * l'affichage de l'onglet quitté est rangé sous son id et celui de l'onglet rejoint est restauré.
   *
   * **Pas pendant une exécution** : ses réponses s'écrivent dans ces mêmes états, et changer
   * d'affichage en vol les attribuerait à l'onglet rejoint. L'échange attend la fin — `runTabId`
   * couvre aussi l'intervalle entre deux instructions d'un lot, où rien n'est en vol. Ajusté pendant
   * le rendu, comme `errorSource` : un effet laisserait l'autre onglet visible le temps d'un rendu.
   */
  const [viewTabId, setViewTabId] = useState(activeTabId);
  const [tabViews, setTabViews] = useState<Record<string, TabView>>({});
  if (viewTabId !== activeTabId && !executing && runTabId === null) {
    const leaving: TabView = { results, panelError, ranSql, ranOffsetMode, ranReadScope, executionMs, resultLimit,
      sortCol, sortDir, batch, selectedRun };
    const next = tabViews[activeTabId] ?? EMPTY_TAB_VIEW;
    setTabViews(prev => ({ ...prev, [viewTabId]: leaving }));
    setViewTabId(activeTabId);
    setResults(next.results); setPanelError(next.panelError); setRanSql(next.ranSql);
    setRanOffsetMode(next.ranOffsetMode); setRanReadScope(next.ranReadScope); setExecutionMs(next.executionMs);
    setResultLimit(next.resultLimit); setSortCol(next.sortCol); setSortDir(next.sortDir);
    setBatch(next.batch); setSelectedRun(next.selectedRun); setDetailIndex(null);
  }

  /** L'entrée du lot que la grille montre — c'est elle qui dit si ses lignes existent encore. */
  const shownRun = batch && selectedRun !== null ? batch[selectedRun] ?? null : null;

  /**
   * Les lignes affichées ne répondent plus au SQL en cours d'édition. La grille gardait le
   * résultat précédent sans rien dire pendant qu'on écrivait la requête suivante — on lit alors
   * un tableau en croyant qu'il répond au texte sous les yeux. Stream Flow marque son graphe
   * exactement de la même façon.
   *
   * Les instructions du document entrent dans ce jugement : sans elles, un résultat issu d'un
   * onglet multi-instructions est *toujours* périmé, le texte exécuté n'étant jamais égal au
   * contenu de l'onglet — et un avertissement permanent ne prévient plus de rien.
   */
  /*
   * Les options de lecture comptent aussi (X7) : passer de « From the beginning » à « Latest
   * records », ou changer le plafond, laissait la grille affirmer « Complete » sans rien signaler,
   * alors que Run rendrait maintenant d'autres enregistrements.
   */
  const readOptionsChanged = !!results && !results.error
    && ((ranReadScope !== null && ranReadScope !== readScope) || resultLimit !== maxRows);
  const staleResults = !executing && !!results
    && (isResultStale(ranSql, sql, statements) || readOptionsChanged);

  // Place le curseur sur la position fautive et la révèle dans l'éditeur.
  const jumpToError = useCallback((loc: QueryErrorLocation) => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.focus();
    ed.setPosition({ lineNumber: loc.line, column: loc.column });
    ed.revealPositionInCenter({ lineNumber: loc.line, column: loc.column });
  }, []);

  // Souligne la position fautive dans Monaco (marqueur d'erreur natif) quand le
  // moteur a renvoyé une ligne/colonne. Effacé dès qu'il n'y a plus d'erreur.
  useEffect(() => {
    if (!monaco || !editorRef.current) return;
    const model = editorRef.current.getModel();
    if (!model) return;
    const loc = queryError?.location;
    monaco.editor.setModelMarkers(model, 'kse-sql-error', loc ? [{
      severity: monaco.MarkerSeverity.Error,
      message: queryError?.hint ? `${queryError.title}\n${queryError.hint}` : (queryError?.title ?? 'SQL error'),
      startLineNumber: loc.line,
      startColumn: loc.column,
      endLineNumber: loc.line,
      endColumn: loc.column + 1,
    }] : []);
  }, [monaco, queryError]);

  /**
   * Toute modification du SQL passe par ici. Le marqueur d'erreur et le rejet pré-vol désignent
   * une position et une requête qui n'existent déjà plus à la première frappe : ils s'effacent
   * donc *avec* l'édition, au lieu d'être rattrapés par un effet au rendu suivant.
   */
  const updateSql = useCallback((next: string) => {
    setSql(next);
    setPanelError(null);
    const model = editorRef.current?.getModel();
    if (monaco && model) monaco.editor.setModelMarkers(model, 'kse-sql-error', []);
  }, [monaco, setSql]);

  // ── Virtualisation de la grille de résultats ────────────────────────────────
  const resultsScrollRef = useRef<HTMLDivElement>(null);
  const [rowHeight, setRowHeight] = useState(EST_ROW_HEIGHT);
  const virtualized = sortedRows.length > VIRTUALIZE_THRESHOLD;
  const vwin = useVirtualRows(resultsScrollRef, virtualized ? sortedRows.length : 0, rowHeight);
  // Mesure la hauteur réelle de la première ligne montée (métriques de police
  // variables selon la plateforme) et réaligne la virtualisation dessus.
  const measureRow = useCallback((tr: HTMLTableRowElement | null) => {
    if (!tr) return;
    const h = tr.getBoundingClientRect().height;
    if (h > 0) setRowHeight(prev => (Math.abs(prev - h) > 0.5 ? h : prev));
  }, []);
  // Mémoïsés sur leurs valeurs primitives : `useVirtualRows` rend un objet neuf à chaque rendu et
  // `slice` un tableau neuf, ce qui ferait tomber le `React.memo` de la grille à chaque frappe.
  const visibleRows = useMemo(
    () => (virtualized ? sortedRows.slice(vwin.start, vwin.end) : sortedRows),
    [virtualized, sortedRows, vwin.start, vwin.end],
  );
  const gridWindow = useMemo(
    () => ({ start: vwin.start, padTop: vwin.padTop, padBottom: vwin.padBottom }),
    [vwin.start, vwin.padTop, vwin.padBottom],
  );

  // ── DDL preview ───────────────────────────────────────────────────────────────
  const [ddlPreviewTopic, setDdlPreviewTopic] = useState<string | null>(null);
  const [ddlPreview, setDdlPreview] = useState<string | null>(null);
  const [ddlPreviewError, setDdlPreviewError] = useState<QueryErrorInfo | null>(null);
  const [ddlPreviewLoading, setDdlPreviewLoading] = useState(false);

  /**
   * Le modal DDL était une boîte maison sans échappement, sans rendu du focus et sans piège à
   * focus : ouvert au clavier, il laissait le focus derrière lui dans la page, et `Escape` — le
   * geste réflexe pour fermer une boîte — ne faisait rien. Le reste de l'application ferme sur
   * `Escape` (`ConfirmDialog`, le modal de Metrics, la palette de commandes).
   */
  const ddlOpenerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!ddlPreviewTopic) return;
    // `Escape` est géré par le modal lui-même ; le retour du focus reste ici, la page étant la
    // seule à savoir quel élément l'avait ouvert.
    return () => {
      ddlOpenerRef.current?.focus();
      ddlOpenerRef.current = null;
    };
  }, [ddlPreviewTopic]);

  const ddlAbortRef = useRef<AbortController | null>(null);
  const ddlReqSeqRef = useRef(0);

  const closeDdlPreview = useCallback(() => {
    ddlAbortRef.current?.abort();
    ddlReqSeqRef.current += 1;
    setDdlPreviewTopic(null);
  }, []);

  const fetchDdlPreview = async (topicName: string) => {
    ddlAbortRef.current?.abort();
    const controller = new AbortController();
    ddlAbortRef.current = controller;
    const seq = ++ddlReqSeqRef.current;

    ddlOpenerRef.current = document.activeElement as HTMLElement | null;
    setDdlPreviewTopic(topicName);
    setDdlPreview(null);
    setDdlPreviewError(null);
    setDdlPreviewLoading(true);
    try {
      const res = await axios.get<DdlPreviewResponse>(
        `/api/query/ddl-preview?topic=${encodeURIComponent(topicName)}`,
        { signal: controller.signal, timeout: 30_000 },
      );
      if (seq !== ddlReqSeqRef.current) return;
      setDdlPreview(res.data.ddl ?? null);
      // Le motif s'affiche *dans* la boîte, pas dans un toast qui s'efface derrière elle en trois
      // secondes en emportant la seule chose utile — pourquoi l'inférence n'a rien donné.
      if (res.data.error) setDdlPreviewError(describeQueryError(res.data.error));
    } catch (e) {
      if (axios.isCancel(e) || seq !== ddlReqSeqRef.current) return;
      setDdlPreviewError(describeApiError(e, 'Failed to generate DDL preview'));
    } finally {
      if (seq === ddlReqSeqRef.current) setDdlPreviewLoading(false);
    }
  };

  // ── History ───────────────────────────────────────────────────────────────────
  const [showHistory, setShowHistory] = useState(false);
  /** Recherche dans l'historique (X10) : une requête qui vaut d'être retrouvée tient rarement sur une ligne. */
  const [historyQuery, setHistoryQuery] = useState('');
  const historyRef = useRef<HTMLDivElement>(null);
  const [history, setHistory] = useState<HistoryEntry[]>(
    () => readStored<HistoryEntry[]>(HISTORY_STORAGE_KEY, []),
  );
  const shownHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return q ? history.filter(h => h.sql.toLowerCase().includes(q)) : history;
  }, [history, historyQuery]);
  /**
   * Une entrée porte maintenant ce que la requête a donné — durée, lignes, moteur, succès. Elle ne
   * portait que le SQL et l'heure, et **les échecs n'y entraient pas** : retrouver « celle qui
   * avait marché » demandait de relire vingt requêtes, et celle qu'on voulait rouvrir pour la
   * corriger n'y était même pas.
   */
  const saveToHistory = (entry: HistoryEntry) => {
    setHistory(prev => {
      const next = pushHistory(prev, entry);
      writeStored(HISTORY_STORAGE_KEY, next);
      return next;
    });
  };

  /**
   * Un menu déroulant se ferme au clic à côté et à l'échappement — il restait ouvert par-dessus la
   * grille de résultats jusqu'à ce qu'on repense à recliquer son bouton.
   */
  useEffect(() => {
    if (!showHistory) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!historyRef.current?.contains(e.target as Node)) setShowHistory(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowHistory(false); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showHistory]);

  // ── Window assistant ──────────────────────────────────────────────────────────
  // L'état du formulaire de fenêtrage vit dans `WindowAssistant` : rien d'autre ne le lit.

  // ── Resize: split pane (vertical) + sidebar (horizontal) ─────────────────────
  /**
   * Trois défauts corrigés d'un coup ici.
   *
   * 1. **La largeur de la sidebar était lue en coordonnées écran** : `setSidebarWidth(e.clientX)`
   *    suppose que ce panneau commence au bord gauche de la fenêtre. Il n'y a jamais commencé — la
   *    navigation globale de `Layout` occupe 68 px repliée, 256 px dépliée — donc saisir la
   *    poignée faisait sauter la largeur de cet écart, dans un sens ou dans l'autre selon l'état
   *    de la navigation. On mesure désormais depuis le bord réel du panneau.
   * 2. **`mousedown`/`mousemove` n'existent pas au doigt** : sur une tablette, aucune des deux
   *    poignées ne bougeait. Les événements *pointer* couvrent souris, stylet et doigt — c'est ce
   *    que Stream Flow et Lineage utilisent déjà, pour la même raison.
   * 3. **Ni clavier, ni sémantique** : ce sont des séparateurs, donc des `role="separator"`
   *    focusables que les flèches déplacent, comme le split de Stream Flow.
   */
  const containerRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const dragging = useRef<'split' | 'sidebar' | null>(null);
  const [layout, setLayout] = useState<WorkbenchLayout>(readLayout);
  const { splitPercent, sidebarWidth, assistantOpen } = layout;
  const toggleAssistant = useCallback(
    () => setLayout(prev => ({ ...prev, assistantOpen: !prev.assistantOpen })),
    [],
  );

  const setSplitPercent = useCallback((next: number | ((p: number) => number)) => {
    setLayout(prev => ({
      ...prev,
      splitPercent: clamp(typeof next === 'function' ? next(prev.splitPercent) : next, SPLIT_MIN, SPLIT_MAX),
    }));
  }, []);
  const setSidebarWidth = useCallback((next: number | ((p: number) => number)) => {
    setLayout(prev => ({
      ...prev,
      sidebarWidth: clamp(typeof next === 'function' ? next(prev.sidebarWidth) : next, SIDEBAR_MIN, SIDEBAR_MAX),
    }));
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => writeStored(LAYOUT_STORAGE_KEY, layout), 300);
    return () => clearTimeout(handle);
  }, [layout]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (dragging.current === 'split' && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setSplitPercent(((e.clientY - rect.top) / rect.height) * 100);
      }
      if (dragging.current === 'sidebar' && asideRef.current) {
        setSidebarWidth(e.clientX - asideRef.current.getBoundingClientRect().left);
      }
    };
    const onPointerUp = () => {
      dragging.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerUp);
    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerUp);
    };
  }, [setSplitPercent, setSidebarWidth]);

  const startDrag = useCallback((which: 'split' | 'sidebar', cursor: string, e: React.PointerEvent) => {
    dragging.current = which;
    document.body.style.cursor = cursor;
    // Sans cela, le glissement sélectionne le texte des deux panneaux qu'il traverse.
    document.body.style.userSelect = 'none';
    e.preventDefault();
  }, []);

  // Plus de garde-fou `beforeunload` : les onglets sont persistés à chaque frappe, donc
  // un rechargement ne perd rien et la boîte « quitter le site ? » n'avait plus de raison
  // d'être.

  // ── Actions ───────────────────────────────────────────────────────────────────
  const fetchSchema = async () => {
    setSchemaLoading(true);
    try {
      const r = await axios.get<SchemaInfo>('/api/query/init');
      setSchema(r.data);
      // Le catalogue a changé (CREATE TABLE, auto-enregistrement, rafraîchissement manuel) :
      // on vide le cache de colonnes pour recharger les tables créées ou modifiées.
      schemaFetchAttempted.current.clear();
      setTableSchemas({});
    }
    catch (e) {
      // L'endpoint ne tombe plus sur un échec de Kafka ou de Flink — il les rapporte. S'il tombe
      // quand même, c'est le transport, et le motif vaut mieux qu'un « Failed to load schema »
      // qui n'apprend rien : on le range là où l'écran regarde déjà.
      const info = describeApiError(e, 'Failed to load the catalogue');
      setSchema(prev => ({
        topics: prev?.topics ?? [],
        tables: prev?.tables ?? [],
        health: false,
        kafkaError: info.title,
        flinkError: null,
      }));
    }
    finally { setSchemaLoading(false); }
  };

  /**
   * Charge le catalogue à l'arrivée sur la page.
   *
   * Il ne l'était nulle part : `fetchSchema` n'était appelé que par le bouton de
   * rafraîchissement de la sidebar et après un `CREATE TABLE`. Ouvrir l'éditeur affichait donc
   * « Engine offline · 0 tables · 0 topics » — et une sidebar vide — sur un moteur parfaitement
   * sain, jusqu'à ce que l'on pense à cliquer une icône qui ne s'annonce pas comme le seul
   * moyen de peupler l'écran. L'autocomplétion des colonnes en dépend aussi : elle ne demande
   * le schéma que des tables que le catalogue connaît.
   */
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- chargement initial du catalogue
    void fetchSchema();
    // Au montage seulement : `fetchSchema` est recréé à chaque rendu, le mettre en dépendance
    // relancerait la requête en boucle.
  }, []);

  /**
   * Charge le schéma des tables citées par la requête en cours, pour que l'autocomplétion
   * connaisse leurs colonnes sans que l'utilisateur ait à déplier la sidebar.
   *
   * Borné volontairement : une tentative au plus par nom et par visite (jusqu'au prochain
   * rafraîchissement du catalogue), et seulement pour un nom que le catalogue connaît — sinon
   * chaque frappe dans le FROM déclencherait une requête sur un nom incomplet.
   */
  const schemaFetchAttempted = useRef<Set<string>>(new Set());
  useEffect(() => {
    const handle = setTimeout(() => {
      const catalog = schemaRef.current;
      if (!catalog) return;
      const known = [...catalog.tables, ...catalog.topics];
      for (const cited of resolveScope(sql, known)) {
        const table = toTableName(cited);
        if (tableSchemasRef.current[table] && Object.keys(tableSchemasRef.current[table]).length > 0) continue;
        if (schemaFetchAttempted.current.has(table)) continue;
        if (!known.some(k => toTableName(k) === table)) continue;
        schemaFetchAttempted.current.add(table);
        axios.get(`/api/query/schema/${encodeURIComponent(table)}`)
          .then(r => {
            // Un topic non encore enregistré renvoie HTTP 200 `{}` : ne pas empoisonner le cache,
            // sinon l'autocomplétion et l'ouverture dans la sidebar ne rechargent jamais après auto-reg.
            if (r.data && Object.keys(r.data).length > 0) {
              setTableSchemas(prev => ({ ...prev, [table]: r.data }));
            }
          })
          .catch(() => { /* pas encore enregistrée côté Flink — l'autocomplétion s'en passe */ });
      }
    }, 500);
    return () => clearTimeout(handle);
  }, [sql, schema]);

  const toggleTable = async (tableName: string) => {
    const isExpanded = !!expandedTables[tableName];
    setExpandedTables(prev => ({ ...prev, [tableName]: !isExpanded }));
    const cached = tableSchemas[tableName];
    if (!isExpanded && (!cached || Object.keys(cached).length === 0)) {
      // `encodeURIComponent`, comme l'autre appel au même endpoint : un nom de table qui n'est pas
      // sûr dans un chemin d'URL partait tel quel depuis ici seulement.
      try { const r = await axios.get(`/api/query/schema/${encodeURIComponent(tableName)}`); setTableSchemas(prev => ({ ...prev, [tableName]: r.data })); }
      catch { toast(`Failed to load schema for ${tableName}`, 'error'); }
    }
  };

  /**
   * Supprime une table du catalogue Flink, et cesse de la conserver.
   *
   * Les `CREATE TABLE` écrits ici sont rejoués au démarrage : redémarrer n'est donc plus le moyen
   * de vider le catalogue, et il faut rendre cette issue autrement. On demande confirmation — la
   * définition n'existe nulle part ailleurs après ça — et on dit ce que le serveur répond plutôt
   * que d'annoncer une suppression sur la foi d'un 200 : « il n'y avait rien de ce nom » est une
   * réponse possible à une requête parfaitement formée.
   */
  const dropTable = async (tableName: string) => {
    const ok = await confirm({
      title: `Drop ${tableName}?`,
      description:
        'The table is removed from Flink and will not be restored at startup. A table that was '
        + 'auto-registered from a Kafka topic comes back on the next query that names it; a '
        + 'definition written here does not — the statement exists nowhere else.',
      confirmLabel: 'Drop table',
      tone: 'danger',
      icon: 'warning',
    });
    if (!ok) return;
    try {
      const res = await axios.delete<{ dropped: boolean; message: string }>(
        `/api/query/table/${encodeURIComponent(tableName)}`);
      toast(res.data.message, res.data.dropped ? 'success' : 'info');
      setTableSchemas(prev => {
        const next = { ...prev };
        delete next[tableName];
        return next;
      });
      void fetchSchema();
    } catch (err) {
      toast(describeApiError(err).title, 'error');
    }
  };

  /**
   * Ce qu'un geste d'exécution va envoyer, décidé par `planRun`.
   *
   * La sélection n'est consultée que pour la portée `cursor` : « Run all » dit « toutes les
   * instructions de cet onglet », et le raccourci doit faire ce que le bouton annonce.
   */
  const planFor = (scope: 'cursor' | 'all'): PlannedStatement[] => {
    const ed = editorRef.current;
    const selection = scope === 'cursor' ? ed?.getSelection() : undefined;
    const selected = selection && !selection.isEmpty()
      ? ed?.getModel()?.getValueInRange(selection) ?? ''
      : '';
    const range = selection && selected.trim()
      ? { start: offsetAt(sql, selection.startLineNumber, selection.startColumn), text: selected }
      : null;
    return planRun(sql, cursorOffset, range, scope);
  };

  /**
   * Exécute ce que le curseur ou la sélection désigne.
   *
   * Que faut-il exécuter ?
   *
   * 1. La sélection quand il y en a une — habitude universelle des éditeurs SQL, et le moyen de
   *    forcer n'importe quel fragment. Quand elle enjambe plusieurs instructions, elle en produit
   *    plusieurs : sélectionner deux requêtes et les lancer est un geste ordinaire, et cela partait
   *    auparavant en une seule requête que le planner rejetait sur le `;`.
   * 2. Sinon **l'instruction sous le curseur**. Un onglet peut en contenir plusieurs, séparées par
   *    `;` : le formateur les met en forme et l'éditeur les accepte, mais Run envoyait le texte
   *    entier et le backend classait sur le premier mot.
   * 3. Sur un document d'une seule instruction — le cas courant — les deux reviennent au même.
   *
   * L'onglet garde son contenu entier dans tous les cas ; seule la portion envoyée change, et
   * `runOrigin` reporte les positions d'erreur du moteur dans le repère du document.
   */
  const runQuery = () => runBatch(planFor('cursor'));

  /**
   * Exécute **une** instruction : gardes de mode, pré-vol, envoi, résultat.
   *
   * Sortie de `runQuery` pour que « Run all » la réutilise telle quelle — un exécuteur séquentiel
   * qui recopierait ces gardes finirait par en diverger, et c'est précisément sur elles que se joue
   * ce qui part au moteur. Elle rend ce que l'instruction a donné, et non un booléen : un lot doit
   * pouvoir distinguer un échec d'un arrêt demandé, et garder de chaque instruction autre chose que
   * le fait qu'elle a abouti.
   */
  const executeStatement = async (sqlToRun: string): Promise<StatementOutcome> => {
    const statementType = detectStatementType(sqlToRun);

    /**
     * Refus avant exécution : rien n'est parti au moteur, et le panneau porte la raison.
     *
     * Il **dit ce qu'il a refusé** (`setRanSql`), et c'est la correction d'un défaut : les
     * positions d'erreur sont ramenées dans le repère du document par `resolveOrigin`, qui cherche
     * dans le texte courant le SQL qui a tourné. Un refus n'en désignait aucun, donc `runOrigin`
     * valait `null` et `queryError` **retirait la position** — sur la seule erreur qui en porte
     * toujours une, la faute de syntaxe trouvée au pré-vol : ni marqueur Monaco, ni « Jump to
     * line ». Pire après une exécution réussie : `ranSql` portait encore l'instruction
     * *précédente*, et la position du refus était calée sur elle — donc soulignée au mauvais
     * endroit, dans une autre instruction de l'onglet.
     *
     * `executionMs` suit la même règle : un refus qui laisse la durée de la requête d'avant fait
     * lire un temps d'exécution pour une exécution qui n'a pas eu lieu.
     */
    const refuse = (error: QueryErrorInfo, ms = 0): StatementOutcome => {
      setResults(null); setPanelError(error);
      setRanSql(sqlToRun);
      setExecutionMs(ms || null);
      return { status: 'failed', ms, result: null, error };
    };

    /*
     * L'éditeur lit : il rend des lignes. Un INSERT est donc refusé ici, **avec sa cause**, plutôt
     * que d'être envoyé au moteur pour se voir répondre par la whitelist — « Only SELECT, EXPLAIN,
     * SHOW, DESCRIBE and CREATE TABLE statements are allowed » se lit comme une restriction de
     * sécurité, là où ce qui est en jeu est la forme de cet écran. Il y avait ici deux gardes qui
     * aiguillaient entre lecture et mode Job ; ce mode a été retiré (il ne fonctionnait pas), et
     * elles ont survécu à ce qu'elles arbitraient, en référençant un `executionMode` qui n'existe
     * plus. Même règle que partout sur cette page : un refus qui nomme la cause vaut mieux qu'un
     * refus qui nomme une règle.
     */
    if (isJobModeStatement(statementType)) {
      return refuse({
        title: 'INSERT INTO is not run by the SQL editor',
        hint: 'This editor executes reads and returns rows. Run the pipeline as a Flink job of your own; the editor reads what it produces.',
        raw: `The SQL editor does not submit ${statementType} statements.`,
      });
    }

    // L'identifiant et le contrôleur sont créés *avant* de passer l'écran en « exécution ».
    // Dans l'autre ordre, une exception ici laissait `executing` à true sans jamais
    // atteindre le `finally` : la requête n'aboutissait pas et Stop n'avait ni contrôleur
    // ni id à utiliser. C'est exactement ce que faisait `crypto.randomUUID()` sur une
    // origine non sécurisée (http://hôte), où la méthode n'existe pas.
    const start = Date.now();
    const queryId = randomId();
    const controller = new AbortController();
    runningQueryIdRef.current = queryId;
    abortRef.current = controller;
    /*
     * L'écran passe en « exécution » **avant le pré-vol**, et c'est la réparation d'un trou dans
     * la garde contre deux exécutions simultanées.
     *
     * `executingRef` existe parce que ⌘↵ appelle `runBatch` directement et que l'état React n'est
     * pas encore à jour quand deux frappes tombent dans le même tick. Mais il n'était levé
     * qu'après le pré-vol — un aller-retour HTTP dont le serveur fait une passe complète du
     * planner Flink sous le verrou de lecture du runtime, donc une fenêtre qui se compte en
     * centaines de millisecondes et non en ticks. Pendant tout ce temps le bouton Run restait
     * actif et annonçait « Run query », aucun Stop n'était rendu, et un second Run partait : les
     * deux requêtes écrasaient tour à tour `abortRef` et `runningQueryIdRef`, si bien que Stop
     * n'annulait plus la première et que le `finally` de celle-ci repassait l'écran en
     * « Complete » alors que l'autre était toujours en vol. C'est exactement le défaut que
     * `executingRef` avait été introduit pour fermer, rouvert par le pré-vol ajouté au-dessus.
     *
     * Le contrôleur est partagé avec le pré-vol : Stop pressé pendant celui-ci abandonne la bonne
     * requête, au lieu de trouver un écran « en exécution » sans rien à arrêter.
     */
    executingRef.current = true;
    // Les lignes précédentes restent, estompées, jusqu'à la réponse (X4) : les effacer au clic
    // laissait un écran vide là où il y avait une réponse, et c'était tout ce qu'une relance
    // lente ou en échec laissait voir.
    setExecuting(true); setRunStartedAt(start); setSortCol(null); setDetailIndex(null);
    // Ce qui a réellement été exécuté — c'est lui, et non le contenu courant de l'onglet, qui dit
    // si les lignes affichées répondent encore au texte sous les yeux.
    setRanSql(sqlToRun);
    setRanOffsetMode(offsetMode);
    setRanReadScope(readScope);
    try {
      /*
       * Pré-vol : `/api/query/validate` refuse une faute de syntaxe avant que la requête n'ouvre
       * le moindre consommateur Kafka. Ce contrôle n'est pas gratuit — il exécute `explainSql`,
       * donc une passe complète du planner Flink sous le verrou de lecture du runtime, avant
       * l'exécution qui en fera une seconde. On ne le repaie donc pas pour un SQL déjà validé tel
       * quel : relancer la même requête après avoir changé le plafond de lignes ou l'offset est le
       * geste le plus courant de cet écran, et il n'a aucune syntaxe nouvelle à vérifier.
       */
      if (validatedSqlRef.current !== sqlToRun) {
        try {
          const vRes = await axios.post<SqlValidationResponse>('/api/query/validate',
            { sql: sqlToRun }, { signal: controller.signal, timeout: REQUEST_TIMEOUT_MS });
          if (!vRes.data.valid) {
            // Rejet avant exécution : le backend renvoie déjà le texte du parser (avec sa
            // ligne/colonne quand il en a une), on le classe comme n'importe quelle erreur.
            validatedSqlRef.current = null;
            return refuse(describeQueryError(vRes.data.error ?? 'SQL validation failed'),
              Date.now() - start);
          }
          validatedSqlRef.current = sqlToRun;
        } catch (e) {
          // Un abandon demandé pendant le pré-vol arrête la requête pour de bon : le laisser
          // tomber dans « let execution handle it » lancerait au moteur celle qu'on vient
          // d'arrêter, ce qui est le contraire de ce que Stop annonce.
          if (axios.isCancel(e)) {
            setResults(null);
            return { status: 'cancelled', ms: Date.now() - start, result: null, error: null };
          }
          /* let execution handle it */
        }
      }
      const limit = maxRows;
      const response = await axios.post<QueryResult>('/api/query/run-sync',
        { sql: sqlToRun, maxRows: limit, queryId, ...readRequestFor(readScope) },
        { signal: controller.signal, timeout: REQUEST_TIMEOUT_MS });
      const ms = Date.now() - start;
      setExecutionMs(ms);
      setResultLimit(limit);
      setResults(response.data);
      // Une requête qui a échoué entre aussi dans l'historique : c'est très souvent celle-là
      // que l'on veut rouvrir pour la corriger, et elle n'y était pas.
      saveToHistory({
        sql: sqlToRun,
        engineMode, offsetMode, boundedSnapshot: engineMode === 'FLINK' && boundedSnapshot,
        ts: Date.now(),
        ms,
        ok: !response.data.error,
        rows: response.data.error ? undefined : response.data.rows.length,
        // `?? undefined` : le serveur peut renvoyer `engine: null` (chemins d'erreur), ce que
        // l'interface locale — qui déclarait `engine?: string` — ne disait pas. Une entrée
        // d'historique portant `null` s'afficherait « null » au lieu de ne rien afficher.
        engine: response.data.error ? undefined : (response.data.engine ?? undefined),
      });
      const failed = !!response.data.error;
      if (!failed) {
        // Refresh the schema browser when:
        // 1. The user explicitly ran a CREATE TABLE statement.
        // 2. The backend auto-registered a Flink table during query execution.
        const strippedForCheck = sqlToRun.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, '').trim();
        if (strippedForCheck.toUpperCase().startsWith('CREATE TABLE') || response.data.tableRegistered) {
          fetchSchema();
        }
      }
      return {
        status: failed ? 'failed' : 'ok',
        ms,
        // Pas de compte de lignes sur un échec : « 0 ligne » se lit comme une réponse.
        rows: failed ? undefined : response.data.rows.length,
        engine: failed ? undefined : (response.data.engine ?? undefined),
        limit,
        result: response.data,
        error: failed ? describeQueryError(response.data.error ?? 'Query failed') : null,
      };
    } catch (error) {
      const ms = Date.now() - start;
      setExecutionMs(ms);
      // Une annulation demandée par l'utilisateur n'est pas un échec : pas de panneau rouge, et
      // rien dans l'historique — on n'a appris rien de la requête, seulement qu'on l'a arrêtée.
      if (axios.isCancel(error)) {
        setResults(null);
        return { status: 'cancelled', ms, result: null, error: null };
      }
      saveToHistory({ sql: sqlToRun, ts: Date.now(), ms, ok: false, engineMode, offsetMode,
        boundedSnapshot: engineMode === 'FLINK' && boundedSnapshot });
      // describeApiError couvre aussi ce que le corps de réponse ne dit pas : backend
      // injoignable, requête interrompue. Sans lui, une panne de transport s'affichait
      // « Query execution failed », qui n'apprend rien.
      const info = describeApiError(error, 'Query execution failed');
      setResults(null);
      setPanelError(info);
      toast(info.title, 'error');
      return { status: 'failed', ms, result: null, error: info };
    } finally {
      setExecuting(false);
      executingRef.current = false;
      abortRef.current = null;
      runningQueryIdRef.current = null;
    }
  };

  /**
   * Exécute une suite d'instructions, dans l'ordre, en s'arrêtant à la première qui échoue.
   *
   * Depuis que Run vise l'instruction sous le curseur, un onglet qui contient `CREATE TABLE …;`
   * puis `SELECT …;` doit être lancé morceau par morceau. Avant, Run envoyait tout le texte — mais
   * le backend classait sur le premier mot, donc le cas n'a jamais été servi non plus. Or créer une
   * table puis la lire est exactement ce que le flux d'auto-enregistrement encourage.
   *
   * L'arrêt à la première erreur est délibéré : les instructions d'un même onglet se suivent
   * généralement parce que la suivante dépend de la précédente, et enchaîner sur une table qui n'a
   * pas été créée produirait une seconde erreur qui masquerait la première. Les instructions jamais
   * atteintes sont marquées comme telles — `skipped`, et non « réussi sans lignes ».
   *
   * Chaque instruction garde ce qu'elle a donné : le lot n'affichait que le résultat de la
   * **dernière**, si bien que lancer cinq requêtes laissait une grille et aucune trace des quatre
   * autres — ni lignes, ni durée, ni moteur, ni la preuve qu'elles avaient tourné.
   */
  const runBatch = async (plan: PlannedStatement[]) => {
    if (executingRef.current || batchRef.current) {
      toast('A query is already running — stop it first', 'info');
      return;
    }
    setRunTabId(activeTabId);
    try {
      await runPlan(plan);
    } finally {
      setRunTabId(null);
    }
  };

  const runPlan = async (plan: PlannedStatement[]) => {
    /*
     * Le bouton Run se désactive pendant l'exécution, mais ⌘↵ appelle cette fonction *directement*
     * : deux frappes rapides lançaient deux requêtes. La seconde écrasait `abortRef` et
     * `runningQueryIdRef`, si bien que Stop n'annulait plus la première, dont le `finally`
     * repassait ensuite l'écran en « Complete » alors qu'une requête était toujours en vol.
     *
     * `batchRef` couvre le même trou pendant un lot : entre deux instructions, aucune requête n'est
     * en vol, donc `executingRef` est faux — une frappe tombant dans cet intervalle lançait une
     * requête *concurrente* de la boucle, les deux écrivant le même résultat affiché.
     */
    if (executingRef.current || batchRef.current) {
      toast('A query is already running — stop it first', 'info');
      return;
    }
    setPanelError(null);
    if (!plan.length) {
      // Envoyer une chaîne vide pour que le moteur dise lui-même qu'elle est vide, c'est faire
      // dire à une erreur de planner ce qu'on savait avant de partir.
      setPanelError({
        title: 'Nothing to run',
        hint: 'This tab holds no statement — only blank space or comments.',
        raw: 'No statement to execute.',
      });
      return;
    }
    // Une instruction n'est pas un lot : pas de liste au-dessus de la grille pour un résultat
    // unique, et celle d'une exécution précédente s'en va avec lui.
    if (plan.length === 1) {
      setBatch(null);
      setSelectedRun(null);
      await executeStatement(plan[0].text);
      return;
    }
    batchRef.current = true;
    batchCancelRef.current = false;
    let runs: Run[] = plan.map((p, i) => ({
      index: i + 1,
      sql: p.text,
      kind: detectStatementType(p.text),
      status: 'pending',
    }));
    // Le lot est posé *avant* de commencer : on voit ce qui va tourner, pas seulement ce qui a
    // tourné, et la barre de progression a de quoi se remplir.
    setBatch(runs);
    setSelectedRun(0);
    try {
      for (let i = 0; i < runs.length; i += 1) {
        runs = runs.map((r, j) => (j === i ? { ...r, status: 'running' as const } : r));
        setBatch(runs);
        setSelectedRun(i);
        const outcome = await executeStatement(runs[i].sql);
        runs = forgetOldestResults(runs.map((r, j) => (j === i ? { ...r, ...outcome } : r)));
        setBatch(runs);

        // Stop pressé *entre* deux instructions n'annulait rien : la requête en vol était déjà
        // terminée, et la boucle enchaînait sur la suivante. L'arrêt est donc un drapeau que la
        // boucle relit, et pas seulement un `abort()` sur une requête HTTP.
        const stopped = outcome.status === 'cancelled' || batchCancelRef.current;
        if (stopped || outcome.status !== 'ok') {
          const remaining = runs.length - i - 1;
          runs = runs.map((r, j) => (j > i && r.status === 'pending' ? { ...r, status: 'skipped' as const } : r));
          setBatch(runs);
          const tail = remaining ? ` — ${remaining} never run` : '';
          // Un arrêt demandé n'est pas un échec : il était annoncé en rouge comme une erreur.
          toast(stopped
            ? `Stopped after statement ${i + 1} of ${runs.length}${tail}`
            : `Failed at statement ${i + 1} of ${runs.length}${tail}`, stopped ? 'info' : 'error');
          return;
        }
      }
      toast(`Ran ${runs.length} statements`, 'success');
    } finally {
      batchRef.current = false;
      batchCancelRef.current = false;
    }
  };

  /** Exécute toutes les instructions de l'onglet. */
  const runAllStatements = () => runBatch(planFor('all'));

  /**
   * Réaffiche ce qu'une instruction du lot a donné. Le résultat lui-même est ce qui a été conservé
   * — y compris son plafond de lignes, sans quoi le badge « limit reached » jugerait un résultat
   * ancien à l'aune du sélecteur tel qu'il est réglé maintenant.
   */
  const selectRun = useCallback((index: number) => {
    const run = batch?.[index];
    if (!run) return;
    setSelectedRun(index);
    setSortCol(null);
    setDetailIndex(null);
    setResults(run.result ?? null);
    setPanelError(run.error ?? null);
    setExecutionMs(run.ms ?? null);
    setRanSql(run.sql);
    if (typeof run.limit === 'number') setResultLimit(run.limit);
  }, [batch]);

  /** Relance une instruction du lot, à sa place — la puce reprend ce qu'elle vient de donner. */
  const rerunStatement = async (index: number) => {
    const run = batch?.[index];
    if (!run) return;
    if (executingRef.current || batchRef.current) {
      toast('A query is already running — stop it first', 'info');
      return;
    }
    setRunTabId(activeTabId);
    setPanelError(null);
    setSelectedRun(index);
    setBatch(prev => prev && prev.map((r, j) => (j === index ? { ...r, status: 'running' as const } : r)));
    try {
      const outcome = await executeStatement(run.sql);
      setBatch(prev => prev && forgetOldestResults(
        prev.map((r, j) => (j === index ? { ...r, ...outcome, forgotten: false } : r)),
        undefined,
        index,
      ));
    } finally {
      setRunTabId(null);
    }
  };

  // Libère les requêtes en cours et annule toute boucle de lot au démontage de la page.
  useEffect(() => () => {
    batchCancelRef.current = true;
    abortRef.current?.abort();
    ddlAbortRef.current?.abort();
  }, []);

  // Évite de retenir en mémoire les grilles de résultats des onglets fermés.
  useEffect(() => {
    evictTabViewRef.current = (closedId: string) => {
      setTabViews(prev => {
        if (!(closedId in prev)) return prev;
        const next = { ...prev };
        delete next[closedId];
        return next;
      });
    };
  }, []);

  /** Lien rejouable vers la requête de l'onglet courant. */
  const copyQueryLink = useCallback(() => {
    const link = buildQueryLink(`${window.location.origin}${location.pathname}`, sql,
      { engineMode, offsetMode, boundedSnapshot });
    if (!link) { toast('Nothing to link — the tab is empty', 'info'); return; }
    void copyText(link).then(ok =>
      toast(ok ? 'Link copied' : 'Could not copy to the clipboard', ok ? 'success' : 'error'));
  }, [sql, location.pathname, engineMode, offsetMode, boundedSnapshot, toast]);

  // Idem : la ref se met à jour dans un effet, pas au milieu du rendu.
  useEffect(() => { runQueryRef.current = runQuery; runAllRef.current = () => void runAllStatements(); });

  /*
   * Le raccourci vaut sur toute la page (SQL-EDITOR-AUDIT.md, X5). C'était une commande Monaco :
   * après un clic sur une ligne de résultat ou dans la barre latérale, il n'envoyait rien, et la
   * boucle naturelle — lire les lignes, relancer — cassait au premier tour. L'éditeur garde la
   * sienne ; un champ de saisie ou un dialogue gardent la touche.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.monaco-editor, input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      if (e.shiftKey) runAllRef.current(); else runQueryRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  /**
   * Arrête la requête en cours. Deux effets distincts, et seul le premier est garanti :
   * l'abandon de la requête HTTP rend la main immédiatement, quel que soit le moteur ;
   * l'appel au backend annule en plus le job Flink quand il y en a un (le lecteur Kafka
   * direct, lui, n'a pas de job à annuler et terminera son fetch en cours côté serveur).
   */
  const cancelRunningQuery = useCallback(async () => {
    const queryId = runningQueryIdRef.current;
    const controller = abortRef.current;
    controller?.abort();
    // Un lot ne s'arrête pas en abandonnant une requête HTTP : entre deux instructions il n'y en a
    // aucune en vol, et la boucle enchaînait. Le drapeau est ce qu'elle relit après chaque
    // instruction — Stop arrête donc le lot, et pas seulement l'instruction en cours.
    batchCancelRef.current = batchRef.current;

    // Ne confirmer que ce qui a réellement eu lieu. Sans contrôleur ni id, ce bouton n'a
    // rien annulé du tout, et annoncer « Query cancelled » là-dessus est précisément ce qui
    // fait décrire le symptôme comme « le bouton est inactif » plutôt que « l'écran est
    // resté bloqué » — le message détournait le diagnostic. On remet aussi l'écran dans un
    // état cohérent, sans quoi il reste en « exécution » indéfiniment.
    if (!controller && !queryId) {
      // Rien en vol, mais un lot en cours : c'est le drapeau qui l'arrête, à l'instruction
      // suivante. Répondre « No query was running » ici décrirait mal ce qui vient de se passer.
      if (batchRef.current) { toast('Stopping the batch after this statement', 'info'); return; }
      setExecuting(false);
      toast('No query was running', 'info');
      return;
    }
    if (!queryId) { toast('Query cancelled', 'info'); return; }

    /*
     * Le serveur dit maintenant ce que l'annulation a obtenu, et les deux cas ne veulent pas dire
     * la même chose : un scan `KAFKA_DIRECT` n'a **aucun** job Flink par construction, donc
     * « NO_ACTIVE_JOB » y est le cas normal, pas l'anomalie — la requête HTTP est bien abandonnée,
     * mais le fetch en cours se termine côté serveur. Annoncer « annulée » dans les deux cas
     * promettait plus que ce qui s'était produit.
     */
    try {
      const res = await axios.post<QueryCancelResponse>(
        `/api/query/cancel/${encodeURIComponent(queryId)}`);
      toast(res.data.cancelled
        ? 'Flink job cancelled'
        : 'Request aborted — no Flink job to cancel, the server finishes its in-flight read', 'info');
    } catch {
      // L'abandon HTTP a bien eu lieu : c'est la seule chose garantie, et la seule à annoncer.
      toast('Request aborted — the server could not be reached to cancel the job', 'info');
    }
  }, [toast]);

  const handleSortColumn = useCallback((col: string) => {
    if (sortCol === col) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortCol(col); setSortDir('asc'); }
    // Après un tri, l'index ouvert désigne une autre ligne : le panneau se referme plutôt que de
    // montrer silencieusement autre chose que ce qu'on avait choisi.
    setDetailIndex(null);
  }, [sortCol]);

  const openRowDetail = useCallback((index: number, column: string) => {
    setDetailIndex(index);
    setDetailColumn(column);
  }, []);

  const stepRowDetail = useCallback((delta: number) => {
    setDetailIndex(prev => (prev === null ? prev : clamp(prev + delta, 0, sortedRows.length - 1)));
  }, [sortedRows.length]);

  // Le panneau de détail se ferme sur Escape, comme toute surface superposée de l'application.
  useEffect(() => {
    if (detailIndex === null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDetailIndex(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [detailIndex]);

  /** La ligne ouverte, ou `null` si l'index ne désigne plus rien (nouveau résultat, plus court). */
  const detailRow = detailIndex !== null ? sortedRows[detailIndex] ?? null : null;

  const copyCell = useCallback((value: unknown) => {
    // Un NULL se copie comme la chaîne vide : c'est la valeur, pas son rendu, que l'on emporte.
    const text = value === null || value === undefined
      ? ''
      : typeof value === 'object' ? JSON.stringify(value) : String(value);
    void copyText(text).then(ok =>
      toast(ok ? 'Copied' : 'Could not copy to the clipboard', ok ? 'success' : 'error'));
  }, [toast]);

  /**
   * Exporte **ce qui est affiché**, tri compris. L'export partait de `results.rows` pendant que la
   * grille rendait `sortedRows` : trier une colonne puis exporter donnait un fichier dans un autre
   * ordre que l'écran, sans que rien ne le signale.
   */
  const exportResults = (format: 'csv' | 'json') => {
    if (!results?.rows.length) return;
    // Le marqueur de changelog part avec les lignes : un fichier ne peut pas être interrogé, donc
    // celui qui ne dit pas lesquelles de ses lignes sont des corrections les présente comme des
    // résultats — le défaut même que le marqueur retire de l'écran.
    const cols = exportColumns(results.columns, !!changelog);
    const outRows = exportRows(sortedRows, !!changelog);
    const [content, mime, ext] = format === 'json'
      ? [toJson(outRows), 'application/json', 'json']
      : [toCsv(cols, outRows), 'text/csv', 'csv'];
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    // Un nom horodaté : trois exports successifs se retrouvaient sous « query-results (2).csv ».
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    a.href = url; a.download = `${activeTab.name.replace(/[^\w.-]+/g, '_')}-${stamp}.${ext}`; a.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${sortedRows.length.toLocaleString()} rows as ${ext.toUpperCase()}`, 'success');
  };

  /**
   * Pose du SQL dans l'espace de travail sans jamais détruire ce qui s'y trouve.
   *
   * La barre latérale, l'historique et l'aperçu DDL appelaient tous `updateSql(...)`, qui remplace
   * *tout l'onglet actif*. Cliquer un topic pour voir sa forme effaçait donc la requête en cours
   * d'écriture, sans confirmation ni annulation — le défaut même qui avait été corrigé sur
   * l'assistant de fenêtrage, et laissé partout ailleurs. Un onglet vide est rempli, un onglet
   * qui contient quelque chose reste intact et le SQL part dans un nouvel onglet.
   */
  const openSql = useCallback((sqlText: string, name?: string) => {
    if (!activeTab.sql.trim()) {
      updateSql(sqlText);
      if (name) setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, name } : t));
      return 'current' as const;
    }
    addTab(sqlText, name);
    return 'new' as const;
  }, [activeTab.sql, activeTabId, addTab, updateSql]);

  /**
   * Le raccourci de la barre latérale, sans écraser l'onglet en cours.
   *
   * Il pose une lecture bornée, et rien d'autre. Il suivait le mode d'exécution : en mode Job il
   * posait un squelette d'`INSERT INTO`, cible choisie dans le catalogue et nom présélectionné.
   * Ce mode a été retiré parce qu'il ne fonctionnait pas, et un geste dont la seule issue possible
   * est un échec vaut moins que pas de geste — les aides qui n'existaient que pour lui
   * (`pickSinkTable`, `sinkNameRange`) sont parties avec, ne laissant ici que leurs appels.
   */
  /*
   * Ouvrir, c'est lancer (SQL-EDITOR-AUDIT.md, X2). Le clic sur un topic et les cartes de départ
   * écrivaient la requête sans l'exécuter, et le geste le plus courant de la page en demandait
   * deux — la carte portant pourtant l'icône ▶. L'exécution attend que l'onglet affiche ce texte
   * (il peut être nouveau, donc pas encore rendu) et qu'aucune requête ne soit en vol.
   */
  const pendingRunRef = useRef<string | null>(null);
  const openAndRun = useCallback((text: string, name?: string) => {
    const where = openSql(text, name);
    pendingRunRef.current = text;
    return where;
  }, [openSql]);
  useEffect(() => {
    const pending = pendingRunRef.current;
    if (pending === null || executing || runTabId !== null || sql !== pending) return;
    pendingRunRef.current = null;
    void runBatch(planRun(pending, 0, null, 'cursor'));
  });

  // Pas de toast « Opened … in a new tab » (X10) : la barre d'onglets le montre déjà, et le toast
  // couvrait le coin de la grille où les lignes arrivent.
  const openSelectFor = useCallback((table: string) => {
    openAndRun(sidebarSqlFor(table, maxRows), table);
  }, [openAndRun, maxRows]);

  /*
   * Les gestionnaires que la barre latérale reçoit, d'identité **stable**.
   *
   * `SchemaBrowser` est mémoïsé (voir son en-tête) parce qu'il rend toutes les tables et tous les
   * topics du catalogue, et qu'une frappe dans l'éditeur re-rend cette page. Une lambda écrite
   * dans le JSX est neuve à chaque rendu, donc la comparaison de `React.memo` échouerait
   * systématiquement et la mémoïsation ne servirait à rien ; `useCallback` n'y suffirait pas non
   * plus pour la moitié d'entre eux, qui lisent l'onglet actif — c'est-à-dire ce qui change à
   * chaque caractère. `useStableCallback` rend une enveloppe fixe qui appelle toujours la dernière
   * version, donc sans valeur périmée à capturer.
   */
  const refreshSchema = useStableCallback(() => { void fetchSchema(); });
  const resizeSidebarStart = useStableCallback(
    (e: React.PointerEvent) => startDrag('sidebar', 'col-resize', e));
  const resizeSidebarKey = useStableCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') { setSidebarWidth(w => w - 16); e.preventDefault(); }
    if (e.key === 'ArrowRight') { setSidebarWidth(w => w + 16); e.preventDefault(); }
    if (e.key === 'Home') { setSidebarWidth(DEFAULT_LAYOUT.sidebarWidth); e.preventDefault(); }
  });
  const toggleTableStable = useStableCallback((table: string) => { void toggleTable(table); });
  const selectFromStable = useStableCallback((table: string) => openSelectFor(table));
  const dropTableStable = useStableCallback((table: string) => { void dropTable(table); });
  const refreshTableStable = useStableCallback(async (table: string) => {
    try {
      const r = await axios.post<Record<string, string>>(`/api/query/table/${encodeURIComponent(table)}/refresh`);
      setTableSchemas(prev => ({ ...prev, [table]: r.data }));
      const count = Object.keys(r.data ?? {}).length;
      toast(`Re-inferred schema for ${table} (${count} column${count === 1 ? '' : 's'})`, 'success');
    } catch (e) {
      toast(describeApiError(e, `Failed to re-infer schema for ${table}`).title, 'error');
    }
  });
  const previewDdlStable = useStableCallback((topic: string) => { void fetchDdlPreview(topic); });
  const loadSavedStable = useStableCallback((q: SavedQuery) => loadSavedQuery(q));
  const deleteSavedStable = useStableCallback((id: string) => { void deleteSavedQuery(id); });
  const saveOpenStable = useStableCallback(
    () => { setSaveInputVisible(true); setSaveInputName(activeTab.name); });
  const saveCancelStable = useStableCallback(() => setSaveInputVisible(false));
  const saveConfirmStable = useStableCallback(() => { void saveQuery(); });
  const sidebar = useMemo(() => ({
    refresh: refreshSchema,
    resizeStart: resizeSidebarStart,
    resizeKey: resizeSidebarKey,
    toggleTable: toggleTableStable,
    selectFrom: selectFromStable,
    dropTable: dropTableStable,
    refreshTable: refreshTableStable,
    previewDdl: previewDdlStable,
    loadSaved: loadSavedStable,
    deleteSaved: deleteSavedStable,
    saveOpen: saveOpenStable,
    saveCancel: saveCancelStable,
    saveConfirm: saveConfirmStable,
  }), [refreshSchema, resizeSidebarStart, resizeSidebarKey, toggleTableStable, selectFromStable,
    dropTableStable, refreshTableStable, previewDdlStable, loadSavedStable, deleteSavedStable, saveOpenStable,
    saveCancelStable, saveConfirmStable]);

  /**
   * Remplace *tout* le texte de l'onglet actif — utilisé par l'assistant de fenêtrage.
   *
   * Le remplacement passe par l'API d'édition de Monaco sur la plage complète du modèle, et non
   * par `updateSql` : écrire la valeur depuis React appelle `model.setValue()`, qui vide la pile
   * d'annulation, donc le texte écrasé serait perdu sans recours. Passé par `executeEdits`, il
   * reste à un ⌘Z. `updateSql` n'est la voie de repli que lorsqu'il n'y a pas d'éditeur monté.
   */
  const replaceSql = useCallback((text: string) => {
    const ed = editorRef.current;
    const model = ed?.getModel();
    if (!ed || !model) {
      updateSql(text);
      return 'replaced' as const;
    }
    const had = model.getValue().trim().length > 0;
    ed.executeEdits('kse-replace', [{ range: model.getFullModelRange(), text }]);
    // Le curseur en fin de texte : c'est là que la suite s'écrit, et ça évite de laisser une
    // sélection couvrant tout ce qui vient d'être posé.
    ed.setPosition(model.getPositionAt(text.length));
    ed.revealPositionInCenterIfOutsideViewport(model.getPositionAt(text.length));
    ed.focus();
    return had ? ('replaced' as const) : ('filled' as const);
  }, [updateSql]);

  const starters = useMemo(
    () => starterQueries(schema, internalPrefix),
    [schema, internalPrefix],
  );

  /**
   * Table visée par l'assistant : celle que la requête cite, sinon la première du catalogue.
   *
   * **Sous sa forme table Flink**, et c'est la correction d'un bug : `resolveScope` résout un nom
   * cité vers la clé du *catalogue*, qui pour un topic est le nom pointé (`demo.orders.1.received`).
   * L'assistant l'écrivait tel quel dans le SQL, alors que la table est enregistrée sous
   * `demo_orders_1_received` — `toTableName` remplace points et tirets par des underscores. Flink
   * lisait donc `demo.orders.1.received` comme un identifiant en quatre parties
   * (catalogue.base.table…) et ne résolvait rien. C'est la règle que la barre latérale applique
   * déjà quand elle pose `SELECT * FROM` sur un topic, et que le schéma consulté juste en dessous
   * appliquait aussi — seul le nom écrit dans la requête restait brut. Le panneau affiche cette
   * même forme, donc il nomme désormais la table que la requête ira réellement chercher.
   */
  const windowTable = useMemo(
    () => resolveScopeAsTables(sql, [...(schema?.tables ?? []), ...(schema?.topics ?? [])])[0]
      ?? toTableName(schema?.tables[0] ?? schema?.topics[0] ?? 'source_table'),
    [sql, schema],
  );

  const editorOptions = useMemo(() => ({
    fontSize: 14, fontFamily: 'JetBrains Mono', minimap: { enabled: false },
    padding: { top: 16 }, scrollBeyondLastLine: false, automaticLayout: true,
    suggestOnTriggerCharacters: true,
    quickSuggestions: { other: true, comments: false, strings: false },
    // An empty editor says what to do: a blank pane with a blinking cursor gave no
    // hint that the examples below, or the sidebar, are where a first query starts.
    placeholder: `Write a Flink SQL query, or start from an example below — ${RUN_KEY} runs it`,
  }), []);


  /**
   * Pose le SQL généré par l'assistant à la place de *tout* le contenu de l'onglet actif.
   *
   * L'assistant insérait auparavant au curseur, pour ne pas détruire le travail en cours ; ce
   * qu'il produit est une requête entière et non un fragment, donc l'insertion laissait presque
   * toujours deux requêtes collées à corriger à la main. Le remplacement est annulable (voir
   * `replaceSql`), et le message le dit plutôt que de laisser la découverte à l'utilisateur.
   *
   * Un onglet qui contient déjà du SQL demande confirmation, comme partout ailleurs dans
   * l'application (`useConfirm`) : l'annulation Monaco rattrape la perte, mais elle ne se
   * découvre qu'après coup, et un clic ne doit pas effacer une requête en cours d'écriture sans
   * le dire. Un onglet vide n'a rien à perdre et ne demande rien.
   */
  const applyWindowLogic = useCallback(async (generated: string) => {
    if (sql.trim()) {
      const ok = await confirm({
        title: 'Replace the editor content?',
        description: <>The window query replaces everything in “{activeTab.name}”. The overwritten
          SQL stays one undo (⌘Z / Ctrl+Z) away in the editor.</>,
        confirmLabel: 'Replace',
        tone: 'danger',
        icon: 'bolt',
      });
      if (!ok) return;
    }
    const where = replaceSql(generated);
    toast({
      filled: 'Window query written to the editor',
      replaced: 'Window query replaced the editor content — ⌘Z / Ctrl+Z to undo',
    }[where], 'success');
  }, [sql, activeTab.name, confirm, replaceSql, toast]);


  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    /*
     * Colonne, pour que le bandeau « fenêtre trop étroite » ait une place au-dessus de la scène
     * sans rien pousser hors de l'écran : la ligne éditeur/résultats garde `flex-1 min-h-0`, donc
     * elle continue de se partager exactement la hauteur restante.
     */
    <div className="kse-query-workbench flex flex-col h-full overflow-hidden">
      <NarrowWindowNotice />
      <div className="flex flex-1 min-h-0 overflow-hidden">

      {ddlPreviewTopic && (
        <DdlPreviewModal
          topic={ddlPreviewTopic}
          ddl={ddlPreview}
          error={ddlPreviewError}
          loading={ddlPreviewLoading}
          onClose={closeDdlPreview}
          onRetry={() => void fetchDdlPreview(ddlPreviewTopic)}
          onCopy={() => { if (ddlPreview) void copyText(ddlPreview).then(ok =>
            toast(ok ? 'DDL copied' : 'Could not copy to the clipboard', ok ? 'success' : 'error')); }}
          onInsert={() => {
            if (!ddlPreview) return;
            const where = openSql(ddlPreview, `DDL ${ddlPreviewTopic}`);
            setDdlPreviewTopic(null);
            toast(where === 'new' ? 'DDL opened in a new tab' : 'DDL inserted in editor', 'success');
          }}
        />
      )}

      {/* Toutes les fonctions passées ici ont une identité stable (`sidebar`, plus haut), sans quoi
          le `React.memo` de ce composant ne tiendrait pas : une lambda écrite dans le JSX est
          neuve à chaque rendu, donc à chaque frappe. */}
      <SchemaBrowser
        ref={asideRef}
        schema={schema}
        schemaLoading={schemaLoading}
        onRefresh={sidebar.refresh}
        width={sidebarWidth}
        widthMin={SIDEBAR_MIN}
        widthMax={SIDEBAR_MAX}
        onResizeStart={sidebar.resizeStart}
        onResizeKey={sidebar.resizeKey}
        actionLabelFor={sidebarActionLabel}
        expandedTables={expandedTables}
        tableSchemas={tableSchemas}
        onToggleTable={sidebar.toggleTable}
        onSelectFrom={sidebar.selectFrom}
        onDropTable={sidebar.dropTable}
        onRefreshTable={sidebar.refreshTable}
        onPreviewDdl={sidebar.previewDdl}
        savedQueries={savedQueries}
        onLoadSaved={sidebar.loadSaved}
        onDeleteSaved={sidebar.deleteSaved}
        saveInputVisible={saveInputVisible}
        saveInputName={saveInputName}
        onSaveInputChange={setSaveInputName}
        onSaveOpen={sidebar.saveOpen}
        onSaveCancel={sidebar.saveCancel}
        onSaveConfirm={sidebar.saveConfirm}
        activeTabName={activeTab.name}
      />

      {/* ── Main Content ─────────────────────────────────────────────────────── */}
      <main className="flex-1 flex flex-col min-w-0">
        {/* Toolbar */}
        <header className="kse-workbench-toolbar min-h-14 border-b border-outline-variant/60 flex flex-wrap items-center px-3 md:px-5 py-2 justify-between gap-2 bg-surface-container-low/70 shrink-0">
          {/* Les réglages de lecture défilent au lieu de disparaître. « Offset » était masqué sous
              `md`, « Rows » sous `lg` — mais ils continuaient de s'appliquer : sur une fenêtre
              étroite, la requête partait en EARLIEST/50 sans qu'aucun des deux ne soit visible,
              ni modifiable. Un réglage actif que personne ne peut voir est le pire des deux
              mondes. */}
          <div className="flex items-center gap-4 min-w-0 overflow-x-auto custom-scrollbar">
            <div className="flex items-center gap-2 shrink-0">
              <Tooltip content={READ_SCOPE_HELP}>
                <span tabIndex={0} className="text-[12px] text-on-surface-variant rounded">Read</span>
              </Tooltip>
              <Segmented ariaLabel="Records to read" value={readScope} onChange={setReadScope}
                options={READ_SCOPES.map(o => ({ value: o.value, label: o.label }))} />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="kse-max-rows" className="text-[12px] text-on-surface-variant">Rows</label>
              <Select
                id="kse-max-rows"
                aria-label="Maximum rows to fetch"
                className="h-7 w-24 text-[12px]"
                value={String(maxRows)}
                onChange={e => setMaxRows(Number(e.target.value))}
              >
                {ROW_LIMITS.map(n => <option key={n} value={n}>{n.toLocaleString()}</option>)}
              </Select>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative" ref={historyRef}>
              <button onClick={() => setShowHistory(h => !h)} aria-label="Query history"
                aria-expanded={showHistory} aria-haspopup="dialog"
                className="inline-flex items-center gap-1.5 h-9 px-3 text-on-surface-variant hover:text-on-surface border border-outline-variant rounded-md hover:bg-surface-container-high transition-colors" title="Query history">
                <span className="material-symbols-outlined text-[18px]">history</span>
                {history.length > 0 && <span className="text-[11px] bg-primary text-on-primary font-semibold px-1.5 rounded-full tabular-nums">{history.length}</span>}
              </button>
              {showHistory && (
                <div role="dialog" aria-label="Query history" className="absolute right-0 top-full mt-1.5 w-[32rem] max-w-[calc(100vw-2rem)] max-h-96 overflow-y-auto bg-surface-container-high border border-outline-variant rounded-xl shadow-2xl z-30 animate-slide-up">
                  <div className="px-3 py-2 border-b border-outline-variant/60 flex items-center justify-between sticky top-0 bg-surface-container-high">
                    <span className="text-[11px] font-medium text-on-surface-variant uppercase tracking-[0.05em]">Recent Queries</span>
                    <button onClick={() => { setHistory([]); removeStored(HISTORY_STORAGE_KEY); }} className="text-[11px] text-outline hover:text-error transition-colors">Clear</button>
                  </div>
                  {history.length > 0 && (
                    <div className="px-3 py-2 border-b border-outline-variant/60">
                      <Input type="search" autoFocus aria-label="Search the history" placeholder="Search the history"
                        value={historyQuery} onChange={e => setHistoryQuery(e.target.value)}
                        className="h-8 text-[12px]" />
                    </div>
                  )}
                  {history.length === 0 ? <p className="p-4 text-[12px] text-outline">No history yet</p>
                    : shownHistory.length === 0 ? <p className="p-4 text-[12px] text-outline">No query matches “{historyQuery.trim()}”</p>
                    : shownHistory.map(h => (
                      // Une entrée d'historique est une requête entière : elle remplaçait tout
                      // l'onglet actif au clic, effaçant sans préavis ce qu'on était en train
                      // d'écrire. Elle suit désormais la même règle que les requêtes sauvegardées.
                      <button key={`${h.ts}-${h.sql}`} type="button"
                        onClick={() => {
                          openSql(h.sql);
                          setReadScope(readScopeOf(h));
                          setShowHistory(false);
                        }}
                        title={h.sql}
                        className="w-full text-left px-3 py-2 hover:bg-primary/10 border-b border-outline-variant/40 last:border-0 transition-colors">
                        <div className="flex items-start gap-2">
                          {/* Une entrée dit maintenant ce que la requête a donné : sans issue,
                              retrouver « celle qui avait marché » demandait de toutes les relire. */}
                          <span aria-hidden="true" className={cn(
                            'material-symbols-outlined text-[14px] mt-0.5 shrink-0',
                            h.ok === false ? 'text-error' : h.ok ? 'text-success' : 'text-outline',
                          )}>{h.ok === false ? 'error' : h.ok ? 'check_circle' : 'schedule'}</span>
                          <div className="min-w-0 flex-1">
                            <p className="font-mono text-[12px] text-on-surface line-clamp-2 break-all">{h.sql.replace(/\s+/g, ' ')}</p>
                            <p className="text-[11px] text-outline mt-0.5">
                              {new Date(h.ts).toLocaleString()}
                              {describeHistoryEntry(h) && <> · {describeHistoryEntry(h)}</>}
                            </p>
                          </div>
                        </div>
                      </button>
                    ))
                  }
                </div>
              )}
            </div>
            <Tooltip content={`Run the query, or just the selection when there is one. Shortcut: ${RUN_KEY}, anywhere on the page.`}>
              <span tabIndex={0} className="text-[11px] text-outline hidden lg:block font-mono rounded">{RUN_KEY}</span>
            </Tooltip>
            {(executing || runningStatement >= 0) && (
              <Button variant="secondary" onClick={() => void cancelRunningQuery()} icon="stop_circle">
                Stop
              </Button>
            )}
            {/* Ce que Run va envoyer, dit avant d'appuyer. « Run statement » sans dire laquelle
                serait la moitié inquiétante de la fonctionnalité. */}
            {!hasSelection && statements.length > 1 && (
              <>
                <Tooltip content={`This tab holds several statements. ${RUN_KEY} runs the one the cursor is in, ${RUN_ALL_KEY} runs them all — select a fragment to run something else.`}>
                  <span tabIndex={0} className="text-[11px] text-on-surface-variant tabular-nums rounded hidden md:block">
                    {runningStatement >= 0 && batch
                      ? `Running ${runningStatement + 1}/${batch.length}`
                      : `Statement ${cursorStatement + 1}/${statements.length}`}
                  </span>
                </Tooltip>
                {/* Créer une table puis la lire est ce que l'auto-enregistrement encourage, et
                    depuis que Run vise une seule instruction, cela demandait deux gestes. */}
                <Tooltip content={`Runs every statement in this tab, in order, stopping at the first one that fails. Shortcut: ${RUN_ALL_KEY}.`}>
                  <Button variant="secondary" onClick={() => void runAllStatements()}
                    disabled={executing || runningStatement >= 0} icon="playlist_play">
                    Run all
                  </Button>
                </Tooltip>
              </>
            )}
            <Button
              variant="primary"
              onClick={runQuery}
              loading={executing}
              icon={executing ? undefined : 'play_arrow'}
            >
              {executing ? 'Running…'
                : hasSelection ? 'Run selection'
                : statements.length > 1 ? 'Run statement' : 'Run query'}
            </Button>
          </div>
        </header>
        {/* Split pane */}
        <div ref={containerRef} className="flex-1 flex flex-col min-h-0 overflow-hidden">

          {/* Editor + Window Assistant */}
          <div className="flex overflow-hidden" style={{ height: `${splitPercent}%` }}>
            <div className="flex-1 flex flex-col min-w-0 bg-surface">

              {/* ── Tab bar ── */}
              {/* Une barre d'onglets est un `tablist` : les onglets étaient des `<div onClick>`,
                  donc ni tabulables ni actionnables au clavier, et sans état annoncé. Le motif
                  standard veut un seul arrêt de tabulation, les flèches naviguant à l'intérieur. */}
              <div role="tablist" aria-label="Query tabs"
                className="flex items-center border-b border-outline-variant/60 bg-surface-container-low/60 shrink-0 overflow-x-auto">
                {tabs.map((tab, index) => (
                  <div
                    key={tab.id}
                    className={`group/tab flex items-center gap-1.5 border-r border-outline-variant/40 shrink-0 transition-colors ${tab.id === activeTabId ? 'bg-surface text-on-surface border-b-2 border-b-primary' : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/50'}`}
                  >
                    {renamingTabId === tab.id ? (
                      <input
                        autoFocus
                        aria-label="Rename tab"
                        value={renamingName}
                        onChange={e => setRenamingName(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={e => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenamingTabId(null); }}
                        className="bg-transparent border-none outline-hidden text-[12px] font-medium w-24 text-primary mx-3 my-2"
                      />
                    ) : (
                      <Tooltip content="Double-click to rename this tab.">
                        <button
                          type="button"
                          role="tab"
                          id={`kse-tab-${tab.id}`}
                          aria-selected={tab.id === activeTabId}
                          aria-controls="kse-editor-pane"
                          tabIndex={tab.id === activeTabId ? 0 : -1}
                          onClick={() => setActiveTabId(tab.id)}
                          onDoubleClick={e => startRename(tab, e)}
                          onKeyDown={e => {
                            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                              const step = e.key === 'ArrowRight' ? 1 : -1;
                              const next = tabs[(index + step + tabs.length) % tabs.length];
                              setActiveTabId(next.id);
                              requestAnimationFrame(() => document.getElementById(`kse-tab-${next.id}`)?.focus());
                              e.preventDefault();
                            }
                            if (e.key === 'F2') { startRename(tab, e as unknown as React.MouseEvent); e.preventDefault(); }
                          }}
                          className="text-[12px] font-medium pl-3 py-2 rounded"
                        >{tab.name}</button>
                      </Tooltip>
                    )}
                    {tabs.length > 1 && (
                      <button type="button" onClick={e => void closeTab(tab.id, e)} aria-label={`Close ${tab.name}`}
                        className="opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100 text-outline hover:text-on-surface transition-all pr-3 py-2">
                        <span className="material-symbols-outlined text-[14px]">close</span>
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={() => addTab()} className="px-2.5 py-2 text-outline hover:text-on-surface transition-colors shrink-0" title="New tab" aria-label="New tab">
                  <span className="material-symbols-outlined text-[16px]">add</span>
                </button>
                {/* Le retour arrière est *visible* : un raccourci que personne ne découvre n'est
                    pas une réponse, et ⌘⇧T appartient au navigateur, qui ne le laisse pas passer. */}
                {closedTabs.length > 0 && (
                  <Tooltip content={`Reopen “${closedTabs[0].name}”, closed a moment ago. The last ${CLOSED_TAB_CAP} closed tabs are kept until the page is reloaded.`}>
                    <button type="button" onClick={reopenClosedTab}
                      aria-label={`Reopen ${closedTabs[0].name}`}
                      className="px-2.5 py-2 text-outline hover:text-on-surface transition-colors shrink-0">
                      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">undo</span>
                    </button>
                  </Tooltip>
                )}
                {/* Format + Link pushed to the right */}
                <div className="ml-auto px-3 flex items-center gap-3">
                  {/* L'éditeur acceptait un `?sql=` sans jamais en produire — à rebours de Stream
                      Flow et du Topic Explorer, qui portent tous deux un « Link ». Les requêtes
                      sauvegardées vivant dans un seul navigateur, montrer une requête à quelqu'un
                      passait par un copier-coller. */}
                  <Tooltip content="Copies a link that reopens this query in the editor. The tab's whole content travels in the URL.">
                    <button type="button" onClick={copyQueryLink}
                      className="min-h-6 px-1.5 flex items-center gap-1 text-[12px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors rounded">
                      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">link</span>
                      Link
                    </button>
                  </Tooltip>
                  <Tooltip content="Reformats the SQL in the editor: one clause per line, one select item per line, keywords upper-cased. String literals and comments are left untouched. Shortcut: Ctrl + Shift + F / ⌘ + Shift + F.">
                  <button type="button" onClick={() => void editorRef.current?.getAction('editor.action.formatDocument')?.run()}
                    className="min-h-6 px-1.5 flex items-center gap-1 text-[12px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors rounded">
                    <span className="material-symbols-outlined text-[16px]">auto_fix_high</span>
                    Format
                  </button>
                  </Tooltip>
                </div>
              </div>

              {assistantReady && assistantStatus && (
                <AskBar status={assistantStatus} onOpen={(response, question) => openProposal(response, question, 'GENERATE')} />
              )}

              <div className="flex-1 overflow-hidden" id="kse-editor-pane" role="tabpanel"
                aria-labelledby={`kse-tab-${activeTabId}`}>
                <Editor
                  height="100%"
                  path={`tab-${activeTabId}.sql`}
                  defaultLanguage="sql"
                  theme="kse-dark"
                  value={sql}
                  onChange={val => updateSql(val || '')}
                  onMount={(editor, monacoApi) => {
                    editorRef.current = editor;
                    // `onMount` reçoit l'API Monaco en second argument : elle est garantie prête
                    // à cet instant, là où `useMonaco()` peut l'être avant ou après le montage.
                    registerEditorCommands(editor, monacoApi);
                    // Le focus à l'arrivée (X5) : il était sur <body>, à 117 tabulations de
                    // l'éditeur, et la frappe ne faisait rien tant qu'on n'avait pas cliqué dedans.
                    if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) editor.focus();
                    // Le bouton doit annoncer ce qu'il va exécuter — tout l'onglet, la sélection,
                    // ou l'instruction sous le curseur.
                    editor.onDidChangeCursorSelection(e => {
                      setHasSelection(!e.selection.isEmpty());
                      const model = editor.getModel();
                      if (model) setCursorOffset(model.getOffsetAt(e.selection.getPosition()));
                    });
                  }}
                  options={editorOptions}
                />
              </div>
            </div>

            <WindowAssistant
              table={windowTable}
              tableSchema={tableSchemas[toTableName(windowTable)]}
              open={assistantOpen}
              onToggle={toggleAssistant}
              onApply={applyWindowLogic}
            />
          </div>

          {/* Drag handle */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize the editor and results panes"
            aria-valuenow={Math.round(splitPercent)}
            aria-valuemin={SPLIT_MIN}
            aria-valuemax={SPLIT_MAX}
            tabIndex={0}
            onPointerDown={e => startDrag('split', 'row-resize', e)}
            onKeyDown={e => {
              if (e.key === 'ArrowUp') { setSplitPercent(p => p - 4); e.preventDefault(); }
              if (e.key === 'ArrowDown') { setSplitPercent(p => p + 4); e.preventDefault(); }
              if (e.key === 'Home') { setSplitPercent(DEFAULT_LAYOUT.splitPercent); e.preventDefault(); }
            }}
            style={{ touchAction: 'none' }}
            className="h-2 border-y border-outline-variant/60 bg-surface-container-low/60 hover:bg-primary/10 focus-visible:bg-primary/20 cursor-row-resize flex items-center justify-center transition-colors shrink-0 group">
            <div className="w-16 h-0.5 bg-primary/20 group-hover:bg-primary/50 rounded-full transition-colors" />
          </div>

          {/* Results panel */}
          <div className="flex flex-col bg-surface-container-low overflow-hidden" style={{ height: `calc(${100 - splitPercent}% - 0.5rem)` }}>
            <div className="h-10 border-b border-outline-variant/60 flex items-center px-4 justify-between gap-3 bg-surface-container-low/80 shrink-0">
              <div className="flex items-center gap-5 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-on-surface-variant">timer</span>
                  <span className="text-[11px] text-on-surface-variant">Execution <span className="text-on-surface tabular-nums">{executing ? <ElapsedDuration since={runStartedAt} /> : executionMs !== null ? formatDuration(executionMs) : '—'}</span></span>
                </div>
                {/* « Rows 0 » sur une requête qui n'a pas tourné n'est pas un fait (X9). */}
                {!queryError && !executing && <div className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-on-surface-variant">list_alt</span>
                  <span className="text-[11px] text-on-surface-variant">
                    {/* Tronqué = autant de lignes que le plafond *de cette requête*. La constante
                        locale d'avant ne suivait pas `explorer.default-max-rows` côté serveur. */}
                    Rows <span className={`tabular-nums ${truncated ? 'text-warning' : 'text-on-surface'}`}>
                      {shownRun?.forgotten ? (shownRun.rows ?? 0) : (results?.rows.length ?? 0)}
                    </span>
                    {truncated && (
                      <Tooltip content={changelog?.truncated
                        ?? `The scan stopped at the ${resultLimit.toLocaleString()}-row limit, so this result is probably incomplete — raise "Rows" to fetch more.`}>
                        <span tabIndex={0} className="ml-1.5 text-[11px] text-warning font-medium rounded">limit reached</span>
                      </Tooltip>
                    )}
                  </span>
                </div>}
                {/* Le moteur qui a répondu — **jamais avant qu'il ait répondu**.
                    La condition était `results?.engine || results || executing` et la valeur
                    `results?.engine ?? 'Kafka Direct'` : pendant l'exécution, et sur un résultat
                    d'erreur qui ne porte aucun moteur, l'écran affirmait donc « Kafka Direct ».
                    C'est une supposition, et sur le seul indicateur dont le rôle est de dire
                    lequel des deux moteurs a répondu — l'aiguillage se décidant par requête, la
                    réponse n'existe pas avant le résultat. Tant qu'elle n'existe pas, la puce le
                    dit au lieu d'en inventer une. */}
                {!queryError && (results?.engine || executing) && (
                  <Tooltip content={
                    executing || !results?.engine
                      ? 'The selected engine answers this query. The badge names it once a result is available.'
                      : results.engine === 'KAFKA_DIRECT'
                        ? 'Kafka Direct: a bounded scan over Kafka messages. It supports SELECT, WHERE, aggregates and TUMBLE windows — but no multi-topic JOIN, which is the limit worth knowing before reading these rows.'
                          + (ranOffsetMode === 'LATEST' ? ' Latest samples per-partition tails, without a global newest-N ordering.' : '')
                        : 'Flink: executed by the embedded Flink SQL engine (EXPLAIN / DDL).'
                  }>
                  <span tabIndex={0} className="rounded">
                    <Badge tone={executing || !results?.engine ? 'neutral' : results.engine === 'KAFKA_DIRECT' ? 'primary' : 'secondary'}>
                      {executing ? 'Engine…' : results?.engine}
                    </Badge>
                  </span>
                  </Tooltip>
                )}
                {changelog && (
                  <Tooltip content={`${changelog.detail}${changelog.truncated ? ` ${changelog.truncated}` : ''}`}>
                    <span tabIndex={0} className="rounded">
                      <Badge tone="warning">changelog</Badge>
                    </span>
                  </Tooltip>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {!executing && results && !results.error && results.rows.length > 0 && (
                  <div className="flex items-center gap-1">
                    <button onClick={() => exportResults('csv')} className="flex items-center gap-1 text-[11px] text-on-surface-variant hover:text-on-surface transition-colors"><span className="material-symbols-outlined text-[16px]">download</span>CSV</button>
                    <span className="text-outline">·</span>
                    <button onClick={() => exportResults('json')} className="flex items-center gap-1 text-[11px] text-on-surface-variant hover:text-on-surface transition-colors"><span className="material-symbols-outlined text-[16px]">download</span>JSON</button>
                  </div>
                )}
                {/* La grille gardait les lignes de la requête précédente pendant qu'on écrivait la
                    suivante, sans rien dire. Le bouton relance la requête *affichée*. */}
                {staleResults && !queryError && (
                  <Tooltip content={readOptionsChanged && !isResultStale(ranSql, sql, statements)
                    ? 'Read or Rows has changed since these rows were fetched. Run again to read with the new settings.'
                    : 'The SQL in the editor has changed since these rows were fetched. Run again to refresh them.'}>
                    <button type="button" onClick={runQuery}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-warning hover:underline rounded">
                      <span aria-hidden="true" className="material-symbols-outlined text-[14px]">sync_problem</span>
                      Stale — rerun
                    </button>
                  </Tooltip>
                )}
                <Badge tone={executing ? 'primary' : (queryError ? 'error' : (results || shownRun?.forgotten) ? 'success' : 'neutral')} dot>
                  {executing ? 'Running' : queryError ? 'Error'
                    : (results || shownRun?.forgotten) ? 'Complete' : 'Idle'}
                </Badge>
              </div>
            </div>

            {/* ── Le lot : une puce par instruction ──
                « Run all » n'affichait que le résultat de la dernière : les autres n'avaient laissé
                ni lignes, ni durée, ni moteur, ni la preuve qu'elles avaient tourné. Chaque puce
                rappelle ce que son instruction a donné et la ramène dans la grille au clic. */}
            {batch && (
              <div className="border-b border-outline-variant/60 bg-surface-container-low/60 shrink-0">
                <div className="flex items-center justify-between gap-3 px-4 pt-2">
                  <p className="text-[11px] text-on-surface-variant">
                    <span className="font-medium text-on-surface">Batch</span> · {summariseBatch(batch)}
                  </p>
                  <button type="button" onClick={() => { setBatch(null); setSelectedRun(null); }}
                    className="text-[11px] text-outline hover:text-on-surface transition-colors"
                    disabled={runningStatement >= 0}>
                    Dismiss
                  </button>
                </div>
                <div role="group" aria-label="Statements in this run"
                  className="flex items-stretch gap-1.5 px-4 py-2 overflow-x-auto custom-scrollbar">
                  {batch.map((run, i) => (
                    <button
                      key={run.index}
                      type="button"
                      onClick={() => selectRun(i)}
                      // Le nom accessible porte l'issue : l'icône qui la donne à l'œil est
                      // `aria-hidden`, et « Statement 3 » seul ne dit pas si elle a tourné.
                      aria-label={`Statement ${run.index}, ${run.status}`}
                      aria-pressed={selectedRun === i}
                      title={run.sql}
                      className={cn(
                        'shrink-0 max-w-[16rem] text-left px-2.5 py-1.5 rounded-lg border transition-colors',
                        selectedRun === i
                          ? 'border-primary bg-primary/10'
                          : 'border-outline-variant hover:border-primary/50 hover:bg-surface-container-high/60',
                        run.status === 'pending' || run.status === 'skipped' ? 'opacity-60' : '',
                      )}
                    >
                      <span className="flex items-center gap-1.5">
                        <span aria-hidden="true" className={cn(
                          'material-symbols-outlined text-[14px]',
                          run.status === 'ok' ? 'text-success'
                            : run.status === 'failed' ? 'text-error'
                              : run.status === 'running' ? 'text-primary animate-pulse' : 'text-outline',
                        )}>{STATEMENT_ICON[run.status]}</span>
                        <span className="text-[11px] font-medium text-on-surface tabular-nums">{run.index}</span>
                        <span className="text-[11px] text-on-surface-variant uppercase tracking-wide">
                          {run.kind.replace('_', ' ')}
                        </span>
                      </span>
                      <span className="block font-mono text-[11px] text-on-surface-variant truncate mt-0.5">
                        {previewStatement(run.sql, 40)}
                      </span>
                      {/* Rien d'inventé : une instruction jamais atteinte n'affiche pas « 0 ligne ». */}
                      {describeStatementRun(run) && (
                        <span className="block text-[11px] text-outline mt-0.5">{describeStatementRun(run)}</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Réserves du moteur sur un résultat par ailleurs réussi — typiquement les
                prédicats WHERE que le lecteur direct n'a pas su appliquer. Le backend les
                calcule depuis toujours ; l'UI les jetait, et présentait donc un scan non
                filtré comme un résultat filtré. */}
            {!queryError && (results?.scanInfo || results?.scanCoverage) && (
              <div className="text-xs text-on-surface-variant px-4 py-2" role="status">
                {results?.scanInfo && <p>{results.scanInfo}</p>}
                {results?.scanCoverage && <p>
                  Coverage: {results.scanCoverage.status === 'PARTIAL' ? 'partial (scan ceiling reached)'
                    : results.scanCoverage.status === 'COMPLETE' ? 'complete for the bounded snapshot'
                      : 'unverified (the consumer may have stopped before the topic end)'}.
                  {' '}Observed offsets: {results.scanCoverage.partitions.length
                    ? results.scanCoverage.partitions.map(p =>
                      `partition ${p.partition}: ${p.firstOffset}–${p.lastOffset}`).join(', ')
                    : 'no records returned'}.
                </p>}
                {!!results?.scanCoverage?.boundaries?.length && <p>
                  Captured slice (end exclusive): {results.scanCoverage.boundaries.map(p =>
                    `partition ${p.partition}: [${p.startOffset}, ${p.endOffsetExclusive}), next ${p.nextOffset}`
                  ).join('; ')}.
                </p>}
              </div>
            )}
            {!queryError && results?.changelog && (
              <p className="text-xs text-on-surface-variant px-4 py-2" role="status">
                Flink changelog: {results.changelog.sourceCompleted
                  ? 'source completed; final updates collected'
                  : results.changelog.capReached
                    ? 'row cap reached; final updates are not guaranteed'
                    : 'source completion not verified'}.
              </p>
            )}
            {!queryError && !!results?.warnings?.length && (
              <div className="mx-4 mt-3 flex items-start gap-2 px-3 py-2 rounded-lg border border-warning/30 bg-warning/10 shrink-0" role="status">
                <span className="material-symbols-outlined text-warning text-[18px] mt-px shrink-0">warning</span>
                <div className="min-w-0">
                  <p className="text-warning text-[12px] font-semibold">
                    {results.warnings.length === 1 ? 'Engine caveat' : `Engine caveats (${results.warnings.length})`}
                  </p>
                  <ul className="mt-0.5 space-y-0.5">
                    {results.warnings.map((w, i) => (
                      <li key={i} className="text-[11px] text-on-surface-variant leading-relaxed wrap-break-word">{w}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* La grille et le détail se partagent la hauteur restante : le panneau se pose à côté
                plutôt que par-dessus, pour qu'on garde la ligne dans son contexte. */}
            {/* Ce qui tourne, depuis combien de temps, et comment l'arrêter (X4). */}
            {executing && (
              <div role="status" className="flex items-center gap-3 px-4 py-2 border-b border-outline-variant/60 bg-primary/5 shrink-0">
                <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-primary animate-spin">progress_activity</span>
                <span className="text-[12px] text-on-surface shrink-0">
                  Running <span className="tabular-nums"><ElapsedDuration since={runStartedAt} /></span>
                </span>
                {ranSql && (
                  <span className="font-mono text-[11px] text-on-surface-variant truncate min-w-0">{ranSql.replace(/\s+/g, ' ')}</span>
                )}
              </div>
            )}
            <div className="flex-1 flex min-h-0 overflow-hidden">
            <div ref={resultsScrollRef}
              className={cn('flex-1 min-w-0 overflow-auto custom-scrollbar transition-opacity',
                executing && 'opacity-40 pointer-events-none')}
              aria-busy={executing}>
              {executing && !results ? (
                <div className="p-4">
                  <EmptyState icon="hourglass_top" title="Waiting for the first rows"
                    description="The query is running. Its rows appear here as soon as the engine answers." />
                </div>
              ) : queryError ? (
                <div className="p-4">
                  <div className="flex items-start gap-3 p-3 rounded-lg border border-error/30 bg-error/10" role="alert">
                    <span className="material-symbols-outlined text-error text-base mt-0.5 shrink-0">error</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-error font-semibold text-sm wrap-break-word">{queryError.title}</p>
                      {errorHeadline(queryError.raw, queryError.title, queryError.hint) && (
                        <p className="font-mono text-[12px] text-on-surface mt-1 wrap-break-word">
                          {errorHeadline(queryError.raw, queryError.title, queryError.hint)}
                        </p>
                      )}
                      {queryError.hint && (
                        <p className="text-on-surface-variant text-[12px] mt-1 leading-relaxed">{queryError.hint}</p>
                      )}
                      <div className="flex items-center flex-wrap gap-x-4 gap-y-1 mt-2">
                        {queryError.location && (
                          <button
                            onClick={() => jumpToError(queryError.location!)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                          >
                            <span className="material-symbols-outlined text-[14px]">my_location</span>
                            Jump to line {queryError.location.line}:{queryError.location.column}
                          </button>
                        )}
                        <button onClick={() => setShowErrorDetails(s => !s)} className="text-[11px] text-on-surface-variant hover:text-on-surface transition-colors">
                          {showErrorDetails ? '▲ Hide raw error' : '▼ Show raw error'}
                        </button>
                      </div>
                      {showErrorDetails && (
                        <pre className="mt-2 text-[11px] text-on-surface-variant font-mono whitespace-pre-wrap overflow-x-auto leading-relaxed border-t border-error/20 pt-2">{queryError.raw}</pre>
                      )}
                      {assistantReady && isFixableError(queryError.raw, ranSql ?? sql) && (
                        <FixSuggestion key={`${queryError.raw}\u0000${ranSql ?? sql}`}
                          sql={ranSql ?? sql} error={queryError.raw}
                          onOpen={response => openProposal(response, null, 'FIX')} />
                      )}
                    </div>
                    <button onClick={() => void copyText(queryError.raw || queryError.title).then(ok =>
                      toast(ok ? 'Error copied' : 'Could not copy to the clipboard', ok ? 'success' : 'error'))}
                      className="text-outline hover:text-on-surface shrink-0 transition-colors" title="Copy error" aria-label="Copy the error message">
                      <span className="material-symbols-outlined text-sm">content_copy</span>
                    </button>
                  </div>
                </div>
              ) : shownRun?.forgotten ? (
                /* Les lignes de cette instruction ont été libérées pour borner ce que le lot
                   retient. Une grille vide se lirait « aucune ligne » : ce panneau dit ce qui a
                   été mesuré, et propose le seul geste qui les ramène. */
                <div className="p-4">
                  <EmptyState
                    icon="inventory_2"
                    title="These rows are no longer held"
                    description={`Statement ${shownRun.index} returned ${(shownRun.rows ?? 0).toLocaleString()} rows. A batch keeps the most recent ${MAX_RETAINED_BATCH_ROWS.toLocaleString()} rows, so these were released — run it again to see them.`}
                  />
                  <div className="flex justify-center mt-2">
                    <Button variant="secondary" icon="play_arrow" disabled={executing}
                      onClick={() => void rerunStatement(selectedRun ?? 0)}>
                      Run statement {shownRun.index} again
                    </Button>
                  </div>
                </div>
              ) : plan ? (
                <ExplainPlanPanel plan={plan} onCopy={() => void copyText(plan).then(ok =>
                  toast(ok ? 'Plan copied' : 'Could not copy to the clipboard', ok ? 'success' : 'error'))} />
              ) : results?.columns.length ? (
                <ResultsGrid
                  columns={results.columns}
                  rows={visibleRows}
                  virtualized={virtualized}
                  window={gridWindow}
                  sortCol={sortCol}
                  sortDir={sortDir}
                  onSort={handleSortColumn}
                  onOpenRow={openRowDetail}
                  selectedIndex={detailIndex}
                  measureRow={measureRow}
                  showRowKind={!!changelog}
                />
              ) : (
                <div className="p-4">
                  {/* Sur un onglet vide, les propositions de départ *sont* l'état vide : elles
                      commençaient sous le pli, à 844 px d'une fenêtre de 900 (X6). */}
                  {!(!sql.trim() && starters.length > 0) && <EmptyState
                    icon="terminal"
                    title="No results yet"
                    description={`Run a query with ${RUN_KEY} to see results in this panel.`}
                  />}
                  {/* Propositions de départ, bâties sur le catalogue réellement chargé — donc
                      jamais sur une table absente. L'onglet initial portait à leur place une
                      requête écrite en dur, en syntaxe ksqlDB et sur un `orders_stream` qui
                      n'existe nulle part : le tout premier Run échouait. */}
                  {!sql.trim() && starters.length > 0 && (
                    <div className="mx-auto mt-2 max-w-lg">
                      <p className="text-[11px] font-medium text-on-surface-variant uppercase tracking-[0.05em] mb-2">Start from your cluster</p>
                      <div className="space-y-1.5">
                        {starters.map(s => (
                          <button key={s.label} type="button"
                            onClick={() => { openAndRun(s.sql); editorRef.current?.focus(); }}
                            className="w-full text-left px-3 py-2 rounded-lg border border-outline-variant hover:border-primary/50 hover:bg-primary/5 transition-colors group/starter">
                            <div className="flex items-center gap-2">
                              <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-primary">play_arrow</span>
                              <span className="text-[12px] font-medium text-on-surface">{s.label}</span>
                            </div>
                            <p className="font-mono text-[11px] text-on-surface-variant truncate mt-1">{s.sql}</p>
                            <p className="text-[11px] text-outline mt-0.5">{s.hint}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            {/* `!!…length`, pas `…length` : un `&&` sur un nombre rend le littéral `0` dans le DOM
                quand il vaut zéro, au lieu de ne rien rendre. */}
            {detailRow && detailIndex !== null && !!results?.columns.length && (
              <RowDetail
                columns={results.columns}
                row={detailRow}
                index={detailIndex}
                total={sortedRows.length}
                focusColumn={detailColumn}
                onClose={() => setDetailIndex(null)}
                onStep={stepRowDetail}
                onCopy={copyCell}
              />
            )}
            </div>
          </div>
        </div>
      </main>
      </div>
    </div>
  );
};

export default QueryWorkbench;
