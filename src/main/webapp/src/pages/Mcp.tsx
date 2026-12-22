// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { FC } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { copyText } from '../clipboard';
import {
  Badge, Button, Card, EmptyState, ErrorPanel, Field, Input, MeasuredValue, PageHeader,
  PasswordInput, Select, Stat, Textarea, Tooltip,
} from '../components/ui';
import type {
  McpApprovalResult, McpCallView, McpCatalogView, McpClientConfig, McpClientRow, McpOverrideView,
  McpReplay, McpStatsView, McpStatusView, McpSurfaceView, McpSkillView, McpSkillDetail,
  McpSwitchResult, McpToolRow, McpTryResult,
} from '../api/types';
import {
  DEFAULT_WINDOW, EMPTY_FILTERS, WINDOWS, callsToCsv, coverageLabel, deniedShare, filtersFromParams,
  filtersToParams, formatBytes, formatDuration, formatNumber, historyNotice, isWindow,
  explainDenial, explainHttpRefusal, filterTools, firstSentence, hasMoreThanFirstSentence,
  identityLabel, outcomeLabel,
  overrideBanner, replaySummary, sortTools, windowCaveat,
} from './mcp/mcpConsoleLogic';
import type { FeedFilters, McpWindow } from './mcp/mcpConsoleLogic';
import {
  authHeaders, credentialHint, forgetCredential, readCredential, writeCredential,
} from './mcp/mcpCredential';

/**
 * Le message d'un refus HTTP, ou celui de l'erreur elle-même.
 *
 * Les statuts que le garde MCP produit ont chacun un geste derrière eux ; tout le reste garde son
 * message d'origine, qui est encore la meilleure description de ce qui s'est passé.
 */
const refusalMessage = (e: unknown, fallback: string): string => {
  const status = axios.isAxiosError(e) ? e.response?.status : undefined;
  return explainHttpRefusal(status, readCredential() !== null)
    ?? (e instanceof Error ? e.message : fallback);
};

/**
 * L'écran MCP : ce que ce serveur offre à un agent, et ce que les agents en ont fait.
 *
 * C'est la contrepartie visible de la décision de brancher un LLM sur un cluster. Aucun autre
 * serveur MCP Kafka n'offre cela : la surface s'y découvre par un `--list-tools` en ligne de
 * commande et l'usage par des logs.
 *
 * **Deux règles gouvernent chaque chiffre affiché ici**, et elles sont celles du module appliquées
 * à l'écran qui le supervise — lui-même une mesure. Une valeur non mesurée se rend « non mesuré »
 * avec sa raison (`<MeasuredValue>`), jamais un tiret ni un zéro. Et toute agrégation porte la
 * fenêtre réellement couverte : l'anneau est borné, donc une carte titrée « 24 h » sur un anneau
 * qui a évincé est un chiffre faux sous une étiquette juste.
 */
const REFRESH_MS = 5000;

type Tab = 'catalog' | 'supervision';

const Mcp: FC = () => {
  const [params, setParams] = useSearchParams();

  const tab: Tab = params.get('tab') === 'supervision' ? 'supervision' : 'catalog';
  const windowParam = params.get('window');
  const window_: McpWindow = isWindow(windowParam) ? windowParam : DEFAULT_WINDOW;
  const filters = useMemo(() => filtersFromParams(params), [params]);

  const [status, setStatus] = useState<McpStatusView | null>(null);
  const [catalog, setCatalog] = useState<McpCatalogView | null>(null);
  const [surfaces, setSurfaces] = useState<McpSurfaceView[]>([]);
  const [skills, setSkills] = useState<McpSkillView[]>([]);
  const [skillsUnavailable, setSkillsUnavailable] = useState(false);
  const [stats, setStats] = useState<McpStatsView | null>(null);
  const [calls, setCalls] = useState<McpCallView[]>([]);
  const [clients, setClients] = useState<McpClientRow[]>([]);
  const [overrides, setOverrides] = useState<McpOverrideView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  /* Le flux se met en pause au survol : une table qui se réordonne sous le curseur pendant qu'on
     lit une ligne fait perdre la ligne, et c'est celle qu'on était en train d'examiner. */
  const [paused, setPaused] = useState(false);

  const setUrl = useCallback(
    (next: { tab?: Tab; window?: McpWindow; filters?: FeedFilters }) => {
      setParams(
        filtersToParams(next.filters ?? filters, next.window ?? window_, next.tab ?? tab),
        { replace: true },
      );
    },
    [filters, setParams, tab, window_],
  );

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ window: window_ });
      const feed = new URLSearchParams({ limit: '200' });
      for (const [key, value] of Object.entries(filters)) if (value) feed.set(key, value);

      const [statusRes, catalogRes, statsRes, callsRes, clientsRes, overridesRes, surfacesRes, skillsRes] =
        await Promise.all([
          axios.get<McpStatusView>('/api/mcp/status'),
          axios.get<McpCatalogView>(`/api/mcp/catalog?${query}`),
          axios.get<McpStatsView>(`/api/mcp/stats?${query}`),
          axios.get<McpCallView[]>(`/api/mcp/calls?${feed}`),
          axios.get<McpClientRow[]>(`/api/mcp/clients?${query}`),
          axios.get<McpOverrideView[]>('/api/mcp/overrides'),
          axios.get<McpSurfaceView[]>('/api/mcp/surfaces'),
          // Older releases may not have the optional Skills catalogue. Its failure must not
          // make MCP supervision or the existing Tools/Resources inaccessible.
          axios.get<McpSkillView[]>('/api/mcp/skills').then((res) => res.data).catch(() => null),
        ]);
      setStatus(statusRes.data);
      setCatalog(catalogRes.data);
      setSurfaces(surfacesRes.data);
      setSkills(skillsRes ?? []);
      setSkillsUnavailable(skillsRes === null);
      setStats(statsRes.data);
      setCalls(callsRes.data);
      setClients(clientsRes.data);
      setOverrides(overridesRes.data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'the MCP console is unreachable');
    } finally {
      setLoading(false);
    }
  }, [filters, window_]);

  /*
   * Une seule boucle : le premier chargement et le rafraîchissement sont le même appel, et
   * `paused` fait partie des dépendances plutôt que d'être lu dans une ref. Une ref lue pendant le
   * rendu est ce que la règle `react-hooks/refs` interdit, à raison — mais l'effet ici n'a pas
   * besoin d'une valeur fraîche à l'intérieur d'un intervalle figé : il se reconstruit quand la
   * pause change, ce qui est plus simple et plus juste.
   *
   * `cancelled` protège la seule chose qui compte : une réponse qui arrive après un changement de
   * fenêtre ou de filtre écraserait l'état par des données que l'écran ne demande plus.
   */
  useEffect(() => {
    let cancelled = false;
    const run = () => {
      if (!cancelled) void load();
    };
    run();
    if (paused) {
      return () => {
        cancelled = true;
      };
    }
    const timer = setInterval(run, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [load, paused]);

  if (loading) return <div className="p-6 text-on-surface-variant">Loading…</div>;
  if (error) {
    return (
      <ErrorPanel
        error={{
          title: 'MCP console is unreachable',
          hint: 'Is the application responding? These endpoints belong to the application, not the MCP server.',
          raw: error,
        }}
        onRetry={() => void load()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Agents"
        title="MCP"
        description="What this server exposes to an agent, and what agents have done with it."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/mcp/guide" className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-[12px] font-semibold text-primary hover:bg-primary/15">
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">menu_book</span>
              Skills &amp; MCP Guide
            </Link>
            <Button variant={tab === 'catalog' ? 'primary' : 'outline'} onClick={() => setUrl({ tab: 'catalog' })}>
              Catalog
            </Button>
            <Button
              variant={tab === 'supervision' ? 'primary' : 'outline'}
              onClick={() => setUrl({ tab: 'supervision' })}
            >
              Supervision
            </Button>
          </div>
        }
      />

      {status ? (
        <StatusBanner
          status={status}
          locked={overrides.some((o) => o.kind === 'READONLY')}
          onSwitched={() => void load()}
        />
      ) : null}
      <OverrideBanner overrides={overrides} />

      {status && !status.enabled ? (
        <EmptyState
          icon="power_settings_new"
          title="MCP server is disabled"
          description="explorer.mcp.enabled=false — no tool is registered and no endpoint is listening. This is the shipped default: connecting a model to a cluster is an explicit choice."
        />
      ) : tab === 'catalog' ? (
        <CatalogTab
          catalog={catalog}
          surfaces={surfaces}
          skills={skills}
          skillsUnavailable={skillsUnavailable}
          endpoint={status?.endpoint ?? null}
          tryItEnabled={status?.tryItEnabled ?? false}
          overrides={overrides}
          clients={clients}
          onSwitched={() => void load()}
        />
      ) : (
        <SupervisionTab
          stats={stats}
          calls={calls}
          clients={clients}
          filters={filters}
          window={window_}
          paused={paused}
          onPause={setPaused}
          onFilters={(next) => setUrl({ filters: next })}
          onWindow={(next) => setUrl({ window: next })}
          overrides={overrides}
          onSwitched={() => void load()}
        />
      )}
    </div>
  );
};

/** Six faits, lus du runtime — l'endpoint est l'adresse liée, pas la propriété. */
/**
 * Les dérogations en cours, en permanence tant qu'il en tient une.
 *
 * Non refermable, et c'est tout son intérêt : le pire mode de défaillance du commutateur est une
 * dérogation qui survit à l'incident qu'elle répondait et devient la configuration permanente que
 * personne ne se souvient d'avoir choisie. Un bandeau qu'on peut fermer serait fermé le premier
 * jour, et la dérogation resterait.
 */
const OverrideBanner: FC<{ overrides: McpOverrideView[] }> = ({ overrides }) => {
  const lines = overrideBanner(overrides);
  if (!lines) return null;
  return (
    <Card className="border-warning bg-warning-container p-4">
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined text-warning" aria-hidden="true">
          shield_lock
        </span>
        <div className="space-y-1 text-sm">
          <p className="font-medium">
            {lines.length === 1 ? 'One override is active' : `${lines.length} overrides are active`}
          </p>
          <ul className="space-y-1 text-xs text-on-surface-variant">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="text-xs text-on-surface-variant">
            They do not expire automatically: an expiry would reopen the surface at an arbitrary
            moment without anyone deciding to.
          </p>
        </div>
      </div>
    </Card>
  );
};

/**
 * Le formulaire que tout levier partage : qui, et pourquoi.
 *
 * Un vrai formulaire plutôt que `prompt()`. Le `prompt()` du navigateur bloque le fil, ne se
 * style pas, ne valide rien, et plusieurs navigateurs le suppriment purement et simplement dans
 * une iframe — un commutateur de secours qui dépend de lui est un commutateur qui, le jour de
 * l'incident, ne s'ouvre pas.
 *
 * La raison est **obligatoire**, l'auteur non. C'est la raison qui, dans le bandeau, fait lever la
 * dérogation quand l'incident est passé ; un nom sans phrase n'apprend rien à qui la lit trois
 * semaines plus tard. Le champ dit que l'auteur est déclaré et non vérifié : cette application
 * n'authentifie personne, et une colonne « auteur » qui laisserait croire le contraire serait
 * pire que pas de colonne.
 */
const OverrideForm: FC<{
  title: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: (actor: string, reason: string) => Promise<void>;
}> = ({ title, confirmLabel, onCancel, onConfirm }) => {
  const [actor, setActor] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim() === '') return;
    setBusy(true);
    try {
      await onConfirm(actor.trim(), reason.trim());
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="w-72 space-y-2 text-left">
      <p className="text-xs font-medium">{title}</p>
      <Field label="Why?">
        {(field) => (
          <Input
            {...field}
            autoFocus
            value={reason}
            placeholder="agent is looping on prod"
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
      <Field label="Who? (self-declared, unverified)">
        {(field) => (
          <Input {...field} value={actor} onChange={(e) => setActor(e.target.value)} />
        )}
      </Field>
      <div className="flex gap-2">
        <Button size="sm" type="submit" variant="danger" disabled={busy || reason.trim() === ''}>
          {confirmLabel}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
};

/**
 * Le levier générique : un bouton qui ouvre le formulaire pour restreindre, et qui lève sans rien
 * demander.
 *
 * L'asymétrie est voulue. Restreindre demande une raison parce que la raison est ce qui fera lever
 * la dérogation plus tard ; lever n'en demande pas, parce qu'une dérogation levée ne laisse rien
 * derrière elle qu'il faudrait expliquer, et qu'un formulaire à ce moment-là est un frein sur le
 * seul des deux gestes qui rend la surface à son état configuré.
 */
const OverrideSwitch: FC<{
  endpoint: string;
  restricted: boolean;
  formTitle: string;
  restrictLabel: string;
  liftLabel: string;
  onSwitched: () => void;
}> = ({ endpoint, restricted, formTitle, restrictLabel, liftLabel, onSwitched }) => {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async (enable: boolean, actor: string, reason: string) => {
    try {
      const res = await axios.post<McpSwitchResult>(endpoint, { enable, actor, reason },
        authHeaders(readCredential()));
      // `applied: false` n'est pas une erreur : verrouiller une surface que la configuration tient
      // déjà en lecture seule ne change rien, et le message dit lequel des deux s'est produit.
      setProblem(res.data.applied ? null : res.data.message);
      setOpen(false);
      onSwitched();
    } catch (e) {
      setProblem(refusalMessage(e, 'the switch is unreachable'));
    }
  };

  if (open) {
    return (
      <OverrideForm
        title={formTitle}
        confirmLabel={restrictLabel}
        onCancel={() => setOpen(false)}
        onConfirm={(actor, reason) => send(true, actor, reason)}
      />
    );
  }

  return (
    <div className="text-right">
      <Button
        size="sm"
        variant={restricted ? 'outline' : 'ghost'}
        onClick={() => (restricted ? void send(false, '', '') : setOpen(true))}
      >
        {restricted ? liftLabel : restrictLabel}
      </Button>
      {problem ? <p className="mt-1 max-w-xs text-xs text-error">{problem}</p> : null}
    </div>
  );
};

/**
 * Le levier par outil.
 *
 * Il coupe, il ne supprime pas : un client garde en cache la liste d'outils de son `initialize`,
 * donc un outil qui disparaît en cours de session est un outil que le modèle continue d'appeler
 * sans rien pouvoir lire. Coupé, il refuse avec `-32044` en nommant l'opérateur et sa raison.
 */
const ToolSwitch: FC<{ tool: string; off: boolean; onSwitched: () => void }> = ({
  tool, off, onSwitched,
}) => (
  <OverrideSwitch
    endpoint={`/api/mcp/toggle/tool/${tool}`}
    restricted={off}
    formTitle={`Disable ${tool}`}
    restrictLabel="Disable"
    liftLabel="Re-enable"
    onSwitched={onSwitched}
  />
);

/**
 * Le jeton d'approbation, frappé pour un appel d'un outil.
 *
 * Sans lui l'outil est inappelable : il est nommé dans `approval-required-tools`, donc chaque
 * appel est refusé `-32042` tant qu'aucun humain n'a approuvé. Le badge le disait déjà et rien ne
 * permettait de le débloquer — un contrôle sans moyen de s'en servir.
 *
 * Le jeton n'est montré qu'une fois et n'est relu nulle part : c'est un porteur, et un endpoint
 * capable de le redonner ferait d'une approbation à usage unique une permission permanente pour
 * quiconque atteint cette application.
 */
const ApprovalMint: FC<{ tool: string; clients: McpClientRow[] }> = ({ tool, clients }) => {
  const [result, setResult] = useState<McpApprovalResult | null>(null);
  /* Lié au seul appelant connu par défaut : sur un déploiement qui n'en a qu'un, c'est ce que
     l'opérateur veut, et le choix large ne s'obtient alors pas sans l'avoir demandé. */
  const [identity, setIdentity] = useState(clients.length === 1 ? clients[0].identity : '');

  const mint = async () => {
    try {
      const res = await axios.post<McpApprovalResult>(`/api/mcp/approve/${tool}`, {
        actor: '', identity,
      }, { ...authHeaders(readCredential()), validateStatus: () => true });
      setResult(res.data);
    } catch (e) {
      setResult({
        token: null, tool: null, boundTo: null, expiresInMinutes: 0,
        message: refusalMessage(e, 'approval minting is unreachable'),
      });
    }
  };

  if (result?.token) {
    return (
      <div className="max-w-xs space-y-1 text-right">
        <p className="text-[11px] text-on-surface-variant">
          One call, {result.expiresInMinutes} min. Shown once.
        </p>
        {/* Ce qui a été frappé, pas ce qui a été demandé : un jeton que n'importe quel porteur
            dépense est un choix réel — un client qui n'a pas encore appelé n'a pas d'identité à
            nommer — et c'est le plus large des deux, donc il se lit. */}
        <p className="text-[11px] text-on-surface-variant">
          {result.boundTo === null
            ? 'For any caller.'
            : `For ${identityLabel(result.boundTo)} only.`}
        </p>
        <code className="block break-all rounded bg-surface-container-high p-1 text-[11px]">
          {result.token}
        </code>
        <Button size="sm" variant="ghost" onClick={() => void copyText(result.token ?? '')}>
          Copy
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-xs space-y-1 text-right">
      <div className="flex items-end justify-end gap-2">
        {clients.length > 0 ? (
          <Field label="For" className="w-44">
            {(field) => (
              <Select
                {...field}
                value={identity}
                onChange={(e) => setIdentity(e.target.value)}
              >
                {clients.map((client) => (
                  <option key={client.identity} value={client.identity}>
                    {identityLabel(client.identity)}
                  </option>
                ))}
                <option value="">any caller</option>
              </Select>
            )}
          </Field>
        ) : null}
        <Button size="sm" variant="outline" onClick={() => void mint()}>
          Approve
        </Button>
      </div>
      {result?.message ? (
        <p className="mt-1 text-xs text-error">{result.message}</p>
      ) : null}
    </div>
  );
};

const StatusBanner: FC<{
  status: McpStatusView;
  locked: boolean;
  onSwitched: () => void;
}> = ({ status, locked, onSwitched }) => (
  <Card className="p-4">
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
      <Badge tone={status.enabled ? 'success' : 'neutral'} dot>
        {status.enabled ? 'Listening' : 'Disabled'}
      </Badge>
      {status.writeSurfaceOpen ? (
        <Tooltip content={`Exposed mutating tools: ${status.mutatingToolsExposed.join(', ')}`}>
          <Badge tone="warning">WRITE ENABLED</Badge>
        </Tooltip>
      ) : status.writeSurfaceExists ? (
        <Tooltip content="Mutating tools exist and are withheld. The catalog table lists them with the reason.">
          <Badge tone="success">READ-ONLY ⓘ</Badge>
        </Tooltip>
      ) : (
        /* « Lecture seule » sur un ensemble vide est vrai et se lit comme « une surface d'écriture
           est retenue » — une garantie à propos d'une garde qui n'a rien à garder. Aucun outil
           mutant n'existe dans cette version, et c'est ce qu'on dit. Le jour où le premier arrive,
           le serveur bascule la branche du dessus tout seul : il interroge le catalogue. */
        <Tooltip content="No mutating tool exists in this version: read-only mode currently withholds nothing. This setting records your posture for when the first one arrives.">
          <Badge tone="neutral">READ-ONLY — NO WRITE TOOLS EXIST ⓘ</Badge>
        </Tooltip>
      )}
      <Fact label="Transports" value={status.transports.join(' + ') || '—'} />
      <Fact
        label="Endpoint"
        value={status.endpoint ?? 'unbound'}
        hint={status.endpoint ? 'local address: substitute the host your agents reach' : undefined}
      />
      <Fact label="Authentication" value={status.authentication} />
      <Fact label="Topic scope" value={status.topicScope.join(', ')} />
      <Fact label="Group scope" value={status.groupScope.join(', ')} />
      {status.enabled ? (
        /* Le levier est à côté de l'état qu'il change. Il ne peut que restreindre : la surface
           d'écriture se décide à l'enregistrement des beans, donc un bouton qui prétendrait
           l'ouvrir mentirait — le serveur répond alors « rien à lever » et le dit. */
        <OverrideSwitch
          endpoint="/api/mcp/toggle/readonly"
          restricted={locked}
          formTitle="Lock surface read-only"
          restrictLabel="Lock"
          liftLabel="Lift lock"
          onSwitched={onSwitched}
        />
      ) : null}
    </div>
  </Card>
);

const Fact: FC<{ label: string; value: string; hint?: string }> = ({ label, value, hint }) => (
  <div>
    <div className="text-xs uppercase tracking-wide text-on-surface-variant">{label}</div>
    <div className="font-mono text-xs">{value}</div>
    {hint ? <div className="text-[11px] text-on-surface-variant">{hint}</div> : null}
  </div>
);

/** Un bandeau qui dit sur quoi les chiffres reposent. Absent quand il n'y a rien à dire. */
const WindowNotice: FC<{ view: McpCatalogView | McpStatsView }> = ({ view }) => {
  const caveat = windowCaveat(view.observedWindow);
  const history = historyNotice(view.observedWindow);
  if (!caveat && !history) return null;
  return (
    <div className="rounded-md border border-warning/30 bg-warning/5 p-3 text-xs text-on-surface-variant space-y-1">
      {caveat ? <p>⚠ {caveat}</p> : null}
      {history ? <p>{history}</p> : null}
    </div>
  );
};

const CatalogTab: FC<{
  catalog: McpCatalogView | null;
  surfaces: McpSurfaceView[];
  skills: McpSkillView[];
  skillsUnavailable: boolean;
  endpoint: string | null;
  tryItEnabled: boolean;
  overrides: McpOverrideView[];
  /* Pour l'approbation : lier un jeton à un appelant demande de savoir lesquels existent. */
  clients: McpClientRow[];
  onSwitched: () => void;
}> = ({ catalog, surfaces, skills, skillsUnavailable, endpoint, tryItEnabled, overrides, clients, onSwitched }) => {
  const [config, setConfig] = useState<McpClientConfig | null>(null);
  const [client, setClient] = useState('claude-code');
  /* Les outils coupés à chaud, tirés du bandeau plutôt que d'un second appel : la même vérité,
     lue une fois. */
  const switchedOff = useMemo(
    () => new Set(overrides.filter((o) => o.kind === 'TOOL').map((o) => o.target ?? '')),
    [overrides],
  );
  const [trying, setTrying] = useState<McpToolRow | null>(null);
  const [query, setQuery] = useState('');
  const [selectedSkill, setSelectedSkill] = useState<McpSkillDetail | null>(null);
  const [skillReadError, setSkillReadError] = useState<string | null>(null);
  const [loadingSkill, setLoadingSkill] = useState<string | null>(null);
  const inspectSkill = async (name: string) => {
    if (selectedSkill?.skill.name === name) {
      setSelectedSkill(null);
      return;
    }
    setSelectedSkill(null);
    setSkillReadError(null);
    setLoadingSkill(name);
    try {
      const response = await axios.get<McpSkillDetail>(`/api/mcp/skills/${encodeURIComponent(name)}`);
      setSelectedSkill(response.data);
    } catch {
      setSkillReadError(`Unable to load SKILL.md: ${name}`);
    } finally {
      setLoadingSkill(null);
    }
  };
  /* Replié par défaut : ces descriptions sont écrites pour un modèle, qui les lit en entier.
     L'opérateur balaie d'abord des noms et des états. */
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    void axios
      .get<McpClientConfig>(`/api/mcp/catalog/client-config?client=${client}`)
      .then((res) => setConfig(res.data))
      .catch(() => setConfig(null));
  }, [client, endpoint]);

  if (!catalog) return null;

  return (
    <div className="space-y-4">
      <WindowNotice view={catalog} />

      <Field label="Filter tools" className="w-72">
        {(field) => (
          <Input
            {...field}
            value={query}
            placeholder="name, category, or description"
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
      </Field>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-on-surface-variant">
            <tr>
              <th className="p-3">Tool</th>
              <th className="p-3">Category</th>
              <th className="p-3">Status</th>
              <th className="p-3">Limits</th>
              <th className="p-3 text-right">Calls</th>
              <th className="p-3 text-right">p95</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {sortTools(filterTools(catalog.tools, query)).map((tool) => (
              <tr key={tool.name} className="border-t border-outline-variant align-top">
                <td className="p-3">
                  <div className="font-mono text-xs">{tool.name}</div>
                  {/* La description de l'agent, à l'identique : la question de l'opérateur est
                      « qu'a-t-on dit au modèle ? », et une reformulation répond à une autre. Mais
                      elle est repliée sur sa première phrase — vingt lignes par outil, quinze
                      outils, et la table cesse d'être lisible. */}
                  <p className="mt-1 max-w-xl whitespace-pre-line text-xs text-on-surface-variant">
                    {expanded.has(tool.name) ? tool.description : firstSentence(tool.description)}
                  </p>
                  {hasMoreThanFirstSentence(tool.description) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setExpanded((current) => {
                          const next = new Set(current);
                          if (!next.delete(tool.name)) next.add(tool.name);
                          return next;
                        })}
                    >
                      {expanded.has(tool.name) ? 'Collapse' : 'Read full'}
                    </Button>
                  ) : null}
                </td>
                <td className="p-3 text-xs">{tool.category}</td>
                <td className="p-3">
                  <VisibilityBadge tool={tool} />
                </td>
                <td className="p-3 text-xs text-on-surface-variant">
                  {tool.defaultBudgetMs !== null ? `${formatDuration(tool.defaultBudgetMs)} default · ` : ''}
                  {tool.hardMaxRecords !== null ? `${tool.hardMaxRecords} records · ` : ''}
                  {tool.hardMaxRows !== null ? `${formatNumber(tool.hardMaxRows)} rows · ` : ''}
                  {formatBytes(tool.hardMaxBytes)}
                </td>
                <td className="p-3 text-right text-xs">
                  {formatNumber(tool.calls)}
                  {tool.denied > 0 ? (
                    <span className="text-error"> ({formatNumber(tool.denied)} denied)</span>
                  ) : null}
                </td>
                <td className="p-3 text-right text-xs">
                  <MeasuredValue value={tool.p95Ms} unit="ms" />
                </td>
                <td className="p-3">
                  <div className="flex justify-end gap-2">
                    {/* Masqué plutôt que désactivé quand le serveur refuserait : un bouton qui a
                        l'air disponible et répond 403 apprend à se méfier de l'écran. */}
                    {tool.visibility.state !== 'HIDDEN' && tryItEnabled ? (
                      <Button size="sm" variant="outline" onClick={() => setTrying(tool)}>
                        Try
                      </Button>
                    ) : null}
                    {tool.visibility.state === 'EXPOSED_WITH_APPROVAL' ? (
                      <ApprovalMint tool={tool.name} clients={clients} />
                    ) : null}
                    {tool.visibility.state !== 'HIDDEN' ? (
                      <ToolSwitch
                        tool={tool.name}
                        off={switchedOff.has(tool.name)}
                        onSwitched={onSwitched}
                      />
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="p-4 space-y-3">
        <div>
          <h3 className="text-sm font-medium">MCP Resources &amp; Prompts</h3>
          <p className="text-xs text-on-surface-variant">
            Surface actually registered by Spring AI. Resources are bounded snapshots;
            Prompts describe procedures without executing tools themselves.
          </p>
        </div>
        {surfaces.length === 0 ? (
          <p className="text-xs text-on-surface-variant">No Resource or Prompt exposed.</p>
        ) : (
          <div className="grid gap-2 md:grid-cols-2">
            {surfaces.map((surface) => (
              <div key={`${surface.kind}:${surface.uri ?? surface.name}`}
                className="rounded-lg border border-outline-variant p-3 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{surface.kind === 'RESOURCE_TEMPLATE' ? 'Template' :
                    surface.kind === 'RESOURCE' ? 'Resource' : 'Prompt'}</Badge>
                  <span className="font-mono text-xs break-all">{surface.uri ?? surface.name}</span>
                </div>
                <p className="text-xs text-on-surface-variant">{surface.description}</p>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-4 space-y-3">
        <div>
          <h3 className="text-sm font-medium">Agent Skills</h3>
          <p className="text-xs text-on-surface-variant">
            Versioned procedures distributed as read-only MCP resources.
            Clients that do not yet support the Skills extension can fetch a SKILL.md
            from its URI; reading it does not activate it automatically.
          </p>
        </div>
        {skillsUnavailable ? (
          <p className="text-xs text-warning">The Skills catalog is unavailable on this server.</p>
        ) : skills.length === 0 ? (
          <p className="text-xs text-on-surface-variant">No skills published.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {skills.map((skill) => (
              <div key={skill.uri} className="rounded-lg border border-outline-variant p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold">{skill.name}</span>
                  <Badge tone="neutral">
                    {skill.audience === 'ENGINEERING' ? 'Engineering' : 'Kafka'}
                  </Badge>
                </div>
                <p className="text-xs text-on-surface-variant">{skill.description}</p>
                <p className="break-all font-mono text-xs text-on-surface-variant">{skill.uri}</p>
                <p className="break-all font-mono text-[11px] text-on-surface-variant">
                  {skill.digest} · {formatBytes(skill.size)}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => void inspectSkill(skill.name)}>
                    {selectedSkill?.skill.name === skill.name ? 'Hide' : 'View SKILL.md'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void copyText(skill.uri)}>
                    Copy URI
                  </Button>
                </div>
                {loadingSkill === skill.name ? (
                  <p className="text-xs text-on-surface-variant">Loading skill…</p>
                ) : null}
              </div>
            ))}
          </div>
        )}
        {skillReadError ? <p role="alert" className="text-xs text-error">{skillReadError}</p> : null}
        {selectedSkill ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-mono text-xs font-medium">{selectedSkill.skill.name}/SKILL.md</h4>
              <Button size="sm" variant="outline" onClick={() => void copyText(selectedSkill.content)}>
                Copy content
              </Button>
            </div>
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-surface-container-high p-3 text-xs">
              {selectedSkill.content}
            </pre>
            <p className="text-xs text-on-surface-variant">
              Install this file in the skills directory supported by your client.
              The SHA-256 digest above lets you verify content integrity.
            </p>
          </div>
        ) : null}
      </Card>

      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-3">
          <h3 className="text-sm font-medium">Client configuration</h3>
          <Field label="Client" className="w-52">
            {(field) => (
              <Select {...field} value={client} onChange={(e) => setClient(e.target.value)}>
                <option value="claude-code">Claude Code</option>
                <option value="claude-desktop">Claude Desktop</option>
                <option value="generic">Generic (JSON)</option>
              </Select>
            )}
          </Field>
        </div>
        {config ? (
          <>
            <p className="text-xs text-on-surface-variant">
              Place in: <code>{config.format}</code>. No token is inserted here
              {config.tokenHint ? ` — ${config.tokenHint}` : '.'}
            </p>
            <pre className="overflow-x-auto rounded bg-surface-container-high p-3 text-xs">{config.snippet}</pre>
            <Button size="sm" variant="outline" onClick={() => void copyText(config.snippet)}>
              Copy
            </Button>
          </>
        ) : null}
      </Card>

      {!tryItEnabled ? (
        <p className="text-xs text-on-surface-variant">
          Running a tool from the console is disabled (<code>explorer.mcp.console.allow-try-it</code>).
          This is the default: this endpoint runs the real tool on an application URL that carries
          no authentication, so enabling it would bypass what protects the MCP endpoint itself.
        </p>
      ) : null}

      {trying ? <TryPanel tool={trying} onClose={() => setTrying(null)} /> : null}
    </div>
  );
};

/**
 * L'état d'un outil, motif compris.
 *
 * Montrer les outils masqués **avec le motif** est le point de la table : sans cela, un opérateur
 * qui cherche pourquoi son agent ne voit pas `kex_produce_message` n'a aucune piste et va lire le
 * YAML. La ligne répond avant.
 */
const VisibilityBadge: FC<{ tool: McpToolRow }> = ({ tool }) => {
  if (tool.visibility.state === 'EXPOSED') return <Badge tone="success">Exposed</Badge>;
  const tone = tool.visibility.state === 'HIDDEN' ? 'neutral' : 'warning';
  const label = tool.visibility.state === 'HIDDEN' ? 'Hidden' : 'Approval';
  return (
    <Tooltip content={tool.visibility.reason ?? ''}>
      <Badge tone={tone}>
        {label} ⓘ
      </Badge>
    </Tooltip>
  );
};

/**
 * Exécute un outil depuis la console, par le même chemin qu'un agent.
 *
 * La réponse brute est affichée, enveloppe `coverage` comprise : tout l'intérêt du panneau est de
 * montrer ce qu'un modèle recevrait réellement, et un résumé embelli masquerait précisément ce
 * qu'on vient inspecter.
 */
const TryPanel: FC<{ tool: McpToolRow; onClose: () => void }> = ({ tool, onClose }) => {
  const [args, setArgs] = useState('{}');
  const [result, setResult] = useState<McpTryResult | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);

  const run = async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(args || '{}');
    } catch {
      setInvalid('Not valid JSON arguments.');
      return;
    }
    setInvalid(null);
    const res = await axios.post<McpTryResult>(`/api/mcp/try/${tool.name}`, parsed, {
      ...authHeaders(readCredential()),
      validateStatus: () => true,
    });
    // Un refus du garde HTTP n'a pas la forme d'un McpTryResult : l'afficher tel quel rendrait un
    // panneau vide là où il y a une phrase à lire. Le 403 « try-it est désactivé », lui, en est un
    // — c'est le contrôleur qui répond — et il reste affiché tel quel, sa phrase étant la bonne.
    const answered = typeof (res.data as Partial<McpTryResult> | null)?.invoked === 'boolean';
    setResult(answered ? res.data : {
      tool: tool.name,
      invoked: false,
      isError: true,
      jsonRpcErrorCode: null,
      message: explainHttpRefusal(res.status, readCredential() !== null)
        ?? `the server responded ${res.status}`,
      structuredContent: null,
    });
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-mono text-sm">{tool.name}</h3>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      <p className="text-xs text-on-surface-variant">
        The call goes through the same guards and path as an agent, and is logged with
        <code> origin: CONSOLE</code>: it counts toward load without being confused with an agent.
      </p>
      <Field label="Arguments (JSON)" error={invalid ?? undefined}>
        {(field) => (
          <Textarea
            {...field}
            className="font-mono text-xs"
            rows={4}
            value={args}
            onChange={(e) => setArgs(e.target.value)}
          />
        )}
      </Field>
      <Button size="sm" onClick={() => void run()}>
        Run
      </Button>
      {result ? (
        <pre className="max-h-80 overflow-auto rounded bg-surface-container-high p-3 text-xs">
          {result.message ? `${result.message}\n\n` : ''}
          {JSON.stringify(result.structuredContent, null, 2)}
        </pre>
      ) : null}
    </Card>
  );
};

/**
 * Le rejeu depuis le topic d'audit.
 *
 * `historyNotice` disait déjà à l'opérateur que l'histoire est ailleurs, et rien ne l'y menait.
 * Le flux vif répond à « que se passe-t-il » ; ceci répond à « que s'est-il passé », qui est par
 * nature une question posée après coup.
 *
 * La phrase de couverture compte autant que les lignes : un balayage borné qui revient vide peut
 * l'être parce que rien ne s'est passé ou parce qu'il n'est pas allé jusque-là, et l'écran ne doit
 * pas laisser choisir la lecture rassurante.
 */
const ReplayPanel: FC = () => {
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState('24');
  const [replay, setReplay] = useState<McpReplay | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const to = new Date();
      const from = new Date(to.getTime() - Number(hours) * 3_600_000);
      const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
      // Le replay est la seule lecture derrière le jeton : il rend l'historique des appels et des
      // refus, là où le reste de l'écran ne montre que l'anneau vivant de ce processus.
      const res = await axios.get<McpReplay>(`/api/mcp/calls/replay?${query}`,
        authHeaders(readCredential()));
      setReplay(res.data);
    } catch (e) {
      setProblem(refusalMessage(e, 'the audit topic is unreachable'));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Replay from audit topic
      </Button>
    );
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Last (hours)" className="w-36">
          {(field) => (
            <Input {...field} type="number" min={1} value={hours} onChange={(e) => setHours(e.target.value)} />
          )}
        </Field>
        <Button size="sm" disabled={busy} onClick={() => void run()}>
          Replay
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>

      {problem ? <p className="text-xs text-error">{problem}</p> : null}

      {replay ? (
        <div className="space-y-2">
          <p className="text-xs text-on-surface-variant">{replaySummary(replay)}</p>
          {replay.warnings.map((warning) => (
            <p key={warning} className="text-xs text-warning">⚠ {warning}</p>
          ))}
          {replay.calls.length > 0 ? (
            <pre className="max-h-80 overflow-auto rounded bg-surface-container-high p-3 text-[11px]">
              {replay.calls.map((call) => JSON.stringify(call)).join('\n')}
            </pre>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
};

/**
 * Ce qu'une ligne du flux ne montre pas et qu'on vient y chercher.
 *
 * `redactedParams`, `correlationId` et `stopReason` n'existaient que dans le CSV : il fallait
 * exporter un fichier pour savoir pourquoi un appel s'était mal passé, ce qui est le geste qu'on
 * fait en dernier et pas en premier. Ils sont ici, là où on regarde.
 *
 * Les arguments sont ceux **déjà rédigés** par la garde — c'est ce que le serveur a gardé, et
 * l'écran ne peut pas montrer autre chose : le secret n'est jamais entré dans l'anneau. Le jeton
 * d'approbation, lui, en a été retiré et non masqué, donc son absence est normale.
 */
const CallDetail: FC<{ call: McpCallView }> = ({ call }) => {
  const why = explainDenial(call.jsonRpcErrorCode, call.deniedByGuard);
  const params = Object.entries(call.redactedParams ?? {});
  return (
    <div className="grid gap-3 text-xs sm:grid-cols-2">
      <div className="space-y-1">
        <Fact label="Correlation" value={call.correlationId} />
        <Fact label="Client" value={call.clientInfo ?? 'undeclared'} />
        <Fact
          label="Stop reason"
          value={call.stopReason ?? 'this tool carries no coverage envelope'}
          hint={
            call.stopReason && call.stopReason !== 'EXHAUSTED'
              ? 'an empty result means "not found in what was read", not "does not exist"'
              : undefined
          }
        />
        <Fact label="Output" value={call.outputBytes.measured
          ? formatBytes(call.outputBytes.value ?? 0)
          : (call.outputBytes.reason ?? 'not measured')} />
      </div>
      <div className="space-y-1">
        <div className="text-xs uppercase tracking-wide text-on-surface-variant">
          Arguments (redacted by guard)
        </div>
        {params.length === 0 ? (
          <p className="text-on-surface-variant">no arguments</p>
        ) : (
          <pre className="max-h-40 overflow-auto rounded bg-surface-container-high p-2 text-[11px]">
            {params.map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n')}
          </pre>
        )}
        {why ? (
          <p className="text-warning">
            {call.jsonRpcErrorCode} — {why.sentence}
            {why.setting ? ` (${why.setting})` : ''}
          </p>
        ) : null}
      </div>
    </div>
  );
};

interface SupervisionProps {
  stats: McpStatsView | null;
  calls: McpCallView[];
  clients: McpClientRow[];
  filters: FeedFilters;
  window: McpWindow;
  paused: boolean;
  onPause: (paused: boolean) => void;
  onFilters: (filters: FeedFilters) => void;
  onWindow: (window: McpWindow) => void;
  overrides: McpOverrideView[];
  onSwitched: () => void;
}

/**
 * Le jeton que l'écran présente pour les gestes qui changent l'état.
 *
 * Sans lui, les leviers de cette page répondent 401 : la frontière bearer couvre tout ce qui n'est
 * pas une lecture, et un navigateur ne détient rien. Le coller ici n'ouvre aucune porte — c'est le
 * même secret que l'opérateur a déjà, présenté depuis l'écran plutôt que depuis un `curl`, ce qui
 * est la différence entre un levier utilisable en incident et un levier théorique.
 *
 * Il ne part qu'avec les gestes privilégiés. Les lectures de l'écran ne sont pas authentifiées, par
 * conception, et les accompagner d'un porteur l'exposerait à chaque rafraîchissement pour rien.
 */
const CredentialCard: FC = () => {
  const [held, setHeld] = useState<string | null>(() => readCredential());
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (draft.trim() === '') return;
    if (!writeCredential(draft)) {
      // Le stockage a refusé — navigation privée, politique d'entreprise. Le dire, plutôt que
      // d'afficher un jeton enregistré qui ne l'est pas.
      setProblem('this browser refused to hold the token (private browsing?): switches '
        + 'will keep being rejected until it can be stored.');
      return;
    }
    setProblem(null);
    setHeld(readCredential());
    setDraft('');
  };

  const hint = credentialHint(held);

  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-medium">MCP Token</h3>
        <Badge tone={held === null ? 'warning' : 'success'}>
          {held === null ? 'no token' : `held ${hint ?? ''}`}
        </Badge>
      </div>
      <p className="mb-3 text-xs text-on-surface-variant">
        State-changing actions — read-only lock, tool disable, quarantine, approval minting,
        replay — require <span className="font-mono">explorer.mcp.auth-token</span>. Read-only
        views on this screen do not. The token is held for the lifetime of this tab and leaves with
        it; it is never displayed again.
      </p>
      {held === null ? (
        <form onSubmit={save} className="flex flex-wrap items-end gap-2">
          <Field label="Token" className="w-72">
            {(field) => (
              <PasswordInput
                {...field}
                value={draft}
                placeholder="same as EXPLORER_MCP_AUTH_TOKEN"
                onChange={(e) => setDraft(e.target.value)}
              />
            )}
          </Field>
          <Button size="sm" type="submit" disabled={draft.trim() === ''}>
            Hold
          </Button>
        </form>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            forgetCredential();
            setHeld(null);
          }}
        >
          Forget
        </Button>
      )}
      {problem ? <p className="mt-2 text-xs text-error">{problem}</p> : null}
    </Card>
  );
};

const SupervisionTab: FC<SupervisionProps> = ({
  stats, calls, clients, filters, window: win, paused, onPause, onFilters, onWindow,
  overrides, onSwitched,
}) => {
  const quarantined = useMemo(
    () => new Set(overrides.filter((o) => o.kind === 'QUARANTINE').map((o) => o.target ?? '')),
    [overrides],
  );
  /* L'appel ouvert. Un seul à la fois : la question est « pourquoi celui-là », pas « comparons ». */
  const [openCall, setOpenCall] = useState<string | null>(null);
  if (!stats) return null;
  const share = deniedShare(stats);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Field label="Window" className="w-32">
          {(field) => (
            <Select {...field} value={win} onChange={(e) => onWindow(e.target.value as McpWindow)}>
              {WINDOWS.map((w) => (
                <option key={w} value={w}>{w}</option>
              ))}
            </Select>
          )}
        </Field>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const blob = new Blob([callsToCsv(calls)], { type: 'text/csv' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'mcp-calls.csv';
            link.click();
            URL.revokeObjectURL(url);
          }}
        >
          Export CSV
        </Button>
      </div>

      <CredentialCard />

      <ReplayPanel />

      <WindowNotice view={stats} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Les refus sur la même carte que les succès : relégués ailleurs, un contrôle qui bloque
            deux cents fois par heure reste invisible jusqu'à ce qu'on aille le chercher. */}
        {/* Trois états, trois nombres. `errors` était calculé et affiché nulle part : un appel
            tombé pour une raison qu'aucune garde n'a choisie — un broker absent — disparaissait
            entre « appels » et « refusés », alors que c'est le seul des trois qui ne se règle pas
            dans le YAML. */}
        <Stat
          label="Calls"
          value={formatNumber(stats.calls)}
          hint={
            share === null
              ? 'no calls in this window'
              : `${formatNumber(stats.denied)} denied (${share.toFixed(1)}%) and ${formatNumber(stats.errors)} errors`
          }
          tone={stats.errors > 0 ? 'error' : stats.denied > 0 ? 'warning' : 'none'}
        />
        <Stat
          label="Latency"
          value={<MeasuredValue value={stats.p95Ms} unit="ms" />}
          hint={
            <>
              p50 <MeasuredValue value={stats.p50Ms} unit="ms" /> · max{' '}
              <MeasuredValue value={stats.maxMs} unit="ms" />
              {stats.slowestTool ? ` · slowest: ${stats.slowestTool}` : ''}
            </>
          }
        />
        <Stat
          label="Induced load"
          value={<MeasuredValue value={stats.recordsScanned} unit="records" />}
          hint={<>output: <MeasuredValue value={stats.outputBytes} format={formatBytes} /></>}
        />
        <Stat
          label="Clients"
          value={formatNumber(stats.activeIdentities)}
          hint="distinct identities — reconstructed client-side, HTTP transport is stateless"
        />
      </div>

      {stats.topTools.length > 0 ? (
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-medium">Most called tools</h3>
          <ul className="space-y-1 text-xs">
            {stats.topTools.map((tool) => (
              <li key={tool.tool}>
                <span className="font-mono">{tool.tool}</span> — {formatNumber(tool.calls)} calls
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {stats.denialsByCode.length > 0 ? (
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-medium">Denied, and why</h3>
          <ul className="space-y-1 text-xs">
            {stats.denialsByCode.map((denial) => {
              // Le code vient de KIP-1318 : un agent entraîné dessus le lit, un opérateur non.
              const why = explainDenial(denial.jsonRpcErrorCode, denial.guard);
              return (
                <li key={`${denial.jsonRpcErrorCode}-${denial.guard}`}>
                  <span className="font-mono">{denial.jsonRpcErrorCode}</span> · guard{' '}
                  <span className="font-mono">{denial.guard}</span> —{' '}
                  {formatNumber(denial.count)} times
                  {why ? (
                    <>
                      <div className="text-on-surface-variant">{why.sentence}</div>
                      {why.setting ? (
                        <div className="text-on-surface-variant">
                          configured in <span className="font-mono">{why.setting}</span>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      <Card className="p-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Tool" className="w-48">
            {(field) => (
              <Input
                {...field}
                value={filters.tool}
                onChange={(e) => onFilters({ ...filters, tool: e.target.value })}
              />
            )}
          </Field>
          <Field label="Outcome" className="w-36">
            {(field) => (
            <Select {...field} value={filters.outcome} onChange={(e) => onFilters({ ...filters, outcome: e.target.value })}>
              <option value="">all</option>
              <option value="OK">OK</option>
              <option value="DENIED">denied</option>
              <option value="ERROR">errors</option>
            </Select>
            )}
          </Field>
          <Field label="Origin" className="w-36">
            {(field) => (
            <Select {...field} value={filters.origin} onChange={(e) => onFilters({ ...filters, origin: e.target.value })}>
              <option value="">all</option>
              <option value="AGENT">agent</option>
              <option value="CONSOLE">console</option>
              <option value="PROMPT">prompt</option>
            </Select>
            )}
          </Field>
          <Button size="sm" variant="ghost" onClick={() => onFilters({ ...EMPTY_FILTERS })}>
            Reset
          </Button>
        </div>
      </Card>

      <Card
        className="overflow-x-auto"
        onMouseEnter={() => onPause(true)}
        onMouseLeave={() => onPause(false)}
      >
        {paused ? (
          <p className="px-3 pt-2 text-[11px] text-on-surface-variant">
            Refresh paused while reading.
          </p>
        ) : null}
        {calls.length === 0 ? (
          <EmptyState
            icon="inbox"
            title="No calls in this window"
            description="This is not the same as an idle server: the server is listening, no client called it during this period."
          />
        ) : (
          <table className="w-full text-xs">
            <thead className="text-left uppercase text-on-surface-variant">
              <tr>
                <th className="p-2">Timestamp</th>
                <th className="p-2">Origin</th>
                <th className="p-2">Identity</th>
                <th className="p-2">Tool</th>
                <th className="p-2">Outcome</th>
                <th className="p-2 text-right">Duration</th>
                <th className="p-2 text-right">Read</th>
                <th className="p-2 text-center">Coverage</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((call) => {
                const coverage = coverageLabel(call);
                const open = openCall === call.correlationId;
                return (
                  <Fragment key={call.correlationId}>
                    <tr
                      className="cursor-pointer border-t border-outline-variant hover:bg-surface-container"
                      onClick={() => setOpenCall(open ? null : call.correlationId)}
                    >
                      <td className="p-2 font-mono">
                        {new Date(call.startedAt).toLocaleTimeString('en-US', { hour12: false })}
                      </td>
                      <td className="p-2">{call.origin.toLowerCase()}</td>
                      <td className="p-2 font-mono" title={call.identity ?? undefined}>
                        {identityLabel(call.identity)}
                      </td>
                      <td className="p-2 font-mono">{call.tool}</td>
                      <td className="p-2">
                        <Badge tone={call.outcome === 'OK' ? 'success' : call.outcome === 'DENIED' ? 'warning' : 'error'}>
                          {outcomeLabel(call)}
                        </Badge>
                      </td>
                      <td className="p-2 text-right">{formatDuration(call.durationMs)}</td>
                      <td className="p-2 text-right">
                        <MeasuredValue value={call.recordsScanned} />
                      </td>
                      <td className="p-2 text-center">
                        <Tooltip content={coverage.title}>
                          <span aria-label={coverage.title}>{coverage.icon}</span>
                        </Tooltip>
                      </td>
                    </tr>
                    {open ? (
                      <tr className="bg-surface-container-low">
                        <td colSpan={8} className="p-3">
                          <CallDetail call={call} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {clients.length > 0 ? (
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-medium">Clients</h3>
          <ul className="space-y-1 text-xs">
            {clients.map((client) => (
              <li key={client.identity} className="flex items-start justify-between gap-3">
                <span>
                  <span className="font-mono" title={client.identity}>
                    {identityLabel(client.identity)}
                  </span>
                  {client.clientInfo ? ` — ${client.clientInfo}` : ''} ·{' '}
                  {formatNumber(client.calls)} calls
                </span>
                {/* Le levier le plus utile en incident : « cet agent boucle » se règle en coupant
                    l'identité, pas l'outil — il en appellerait un autre. */}
                <OverrideSwitch
                  endpoint={`/api/mcp/quarantine/${encodeURIComponent(client.identity)}`}
                  restricted={quarantined.has(client.identity)}
                  formTitle={`Quarantine ${identityLabel(client.identity)}`}
                  restrictLabel="Quarantine"
                  liftLabel="Release"
                  onSwitched={onSwitched}
                />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
};

export default Mcp;
