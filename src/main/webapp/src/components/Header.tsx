// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { resolvePageName } from '../navigation';
import { useCatalog } from '../catalogStore';
import { Switch } from './ui/Switch';
import ArgosSwitcher from './ArgosSwitcher';
import { connectionLabel, connectionTitle, connectionTone, type Health } from './connectionStatus';

const PILL_TONES = {
  unknown: 'bg-surface-container-high border-outline-variant text-on-surface-variant',
  healthy: 'bg-success/10 border-success/25 text-success',
  unhealthy: 'bg-error/10 border-error/25 text-error',
} as const;

const DOT_TONES = {
  unknown: 'bg-outline',
  healthy: 'bg-success',
  unhealthy: 'bg-error',
} as const;

interface HeaderProps {
  /** The resolved scheme actually painted. */
  theme: 'light' | 'dark';
  /** Strengthen the optical separation when the content plane has scrolled. */
  scrolled?: boolean;
  onThemeToggle: () => void;
  onMenuClick?: () => void;
  /** Ouvre la palette de commandes (⌘K). */
  onSearchClick?: () => void;
  /** `null` tant que le premier sondage n'a pas répondu — voir `connectionStatus.ts`. */
  isHealthy: Health;
  /** Libellé choisi au déploiement (`explorer.cluster-name`), ou vide tant que rien n'a répondu. */
  clusterName: string;
  /** Adresse d'amorçage effective, telle que le serveur l'utilise réellement. */
  bootstrapServers?: string;
}

/**
 * En-tête d'application : fil d'Ariane (cluster / page), état de connexion,
 * déclencheur de la palette de commandes (⌘K) et bascule de thème.
 * (Aide et réglages restent épinglés en bas de la barre latérale.)
 *
 * La pastille dit à quoi on est connecté, donc elle ne doit rien affirmer qu'elle n'ait vérifié.
 * Le libellé est un nom d'affichage — il valait « KRAFT 4.2 » par défaut, soit une version de
 * Kafka annoncée sans jamais avoir été demandée au broker, et inchangée après un repointage à
 * chaud par `POST /api/config`. Ce qui est vérifiable voyage à côté : l'adresse d'amorçage
 * effective, lue dans la configuration en cours d'exécution, en infobulle.
 */
const Header: FC<HeaderProps> = ({ onMenuClick, onSearchClick, isHealthy, clusterName, bootstrapServers, theme, onThemeToggle, scrolled = false }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { topics } = useCatalog();
  const pageName = resolvePageName(location.pathname);
  const tone = connectionTone({ isHealthy });

  const currentTopic = useMemo(() => {
    const match = location.pathname.match(/^\/topic\/(.+)$/);
    if (!match) return null;
    try { return decodeURIComponent(match[1]); } catch { return match[1]; }
  }, [location.pathname]);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [topicFilter, setTopicFilter] = useState('');
  const switcherRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);

  const filteredTopics = useMemo(() => {
    const needle = topicFilter.trim().toLowerCase();
    return (needle ? topics.filter(t => t.toLowerCase().includes(needle)) : topics).slice(0, 50);
  }, [topics, topicFilter]);

  useEffect(() => {
    if (!switcherOpen) return;
    const frame = requestAnimationFrame(() => filterInputRef.current?.focus());
    const onPointerDown = (event: PointerEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(event.target as Node)) {
        setSwitcherOpen(false);
        setTopicFilter('');
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSwitcherOpen(false);
        setTopicFilter('');
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [switcherOpen]);

  const selectTopic = (topic: string) => {
    setSwitcherOpen(false);
    setTopicFilter('');
    navigate(`/topic/${encodeURIComponent(topic)}`);
  };

  return (
    <header className={`kse-header ${scrolled ? 'kse-header-scrolled' : ''} flex justify-between items-center gap-3 px-4 md:px-6 h-14 shrink-0 sticky top-3 z-30 mx-3 md:mx-4 mt-3 mb-2`}>
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open navigation"
          className="lg:hidden p-1.5 -ml-1.5 rounded-md hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[22px]">menu</span>
        </button>

        {/* État de connexion — trois états, dont « on ne sait pas encore » */}
        <span
          className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-[12px] font-medium ${PILL_TONES[tone]}`}
          title={connectionTitle({ isHealthy, clusterName, bootstrapServers })}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${DOT_TONES[tone]} ${tone === 'unknown' ? 'animate-pulse' : ''}`}
          />
          <span className="hidden sm:inline max-w-[180px] truncate">
            {connectionLabel({ isHealthy, clusterName })}
          </span>
        </span>

        <nav aria-label="Breadcrumb" className="hidden md:flex items-center gap-1.5 min-w-0">
          {currentTopic ? (
            <>
              <span aria-hidden="true" className="text-outline-variant text-[13px]">/</span>
              <Link
                to="/"
                className="text-[13px] text-on-surface-variant hover:text-on-surface transition-colors shrink-0 inline-flex items-center min-h-6"
              >
                Dashboard
              </Link>
              <span aria-hidden="true" className="text-outline-variant text-[13px]">/</span>
              <div ref={switcherRef} className="relative min-w-0">
                <button
                  ref={triggerRef}
                  type="button"
                  onClick={() => setSwitcherOpen(o => !o)}
                  aria-haspopup="listbox"
                  aria-expanded={switcherOpen}
                  aria-label="Switch topic"
                  title={currentTopic}
                  className="inline-flex items-center gap-1 min-h-7 max-w-[260px] lg:max-w-[340px] px-2 rounded-md text-[13px] font-mono font-medium text-on-surface hover:bg-surface-container-high transition-colors"
                >
                  <span className="truncate">{currentTopic}</span>
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-on-surface-variant shrink-0">unfold_more</span>
                </button>
                {switcherOpen && (
                  <div className="kse-float absolute left-0 top-full mt-1.5 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-outline-variant/60 p-2">
                    <input
                      ref={filterInputRef}
                      type="search"
                      value={topicFilter}
                      onChange={e => setTopicFilter(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && filteredTopics.length > 0) {
                          e.preventDefault();
                          selectTopic(filteredTopics[0]);
                        }
                      }}
                      aria-label="Filter topics to switch"
                      placeholder="Switch to topic…"
                      className="kse-input w-full h-8 px-2.5 rounded-lg bg-surface-container-low border border-outline-variant text-[12px] text-on-surface placeholder:text-outline focus:outline-hidden focus:border-primary/60"
                    />
                    <div role="listbox" aria-label="Topics" className="max-h-64 overflow-y-auto mt-1.5 space-y-0.5">
                      {topics.length === 0 ? (
                        <p className="px-2 py-2 text-[12px] text-on-surface-variant">No topics loaded yet.</p>
                      ) : filteredTopics.length === 0 ? (
                        <p className="px-2 py-2 text-[12px] text-on-surface-variant">No matching topics.</p>
                      ) : (
                        filteredTopics.map(topic => (
                          <button
                            key={topic}
                            type="button"
                            role="option"
                            aria-selected={topic === currentTopic}
                            title={topic}
                            onClick={() => selectTopic(topic)}
                            className={`w-full text-left flex items-center justify-between gap-2 min-h-7 px-2 py-1 rounded-md font-mono text-[12px] transition-colors ${
                              topic === currentTopic
                                ? 'bg-primary/10 text-primary font-medium'
                                : 'text-on-surface hover:bg-surface-container-high'
                            }`}
                          >
                            <span className="truncate">{topic}</span>
                            {topic === currentTopic && (
                              <span aria-hidden="true" className="material-symbols-outlined text-[14px] text-primary shrink-0">check</span>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <span aria-hidden="true" className="text-outline-variant text-[13px]">/</span>
              <span className="text-[13px] font-medium text-on-surface truncate">{pageName || 'Dashboard'}</span>
            </>
          )}
        </nav>
      </div>

      <div className="flex items-center gap-1">
        {/* Déclencheur de la palette de commandes (recherche unifiée) */}
        <button
          type="button"
          onClick={onSearchClick}
          aria-label="Search (Command palette)"
          title="Search — ⌘K"
          className="kse-search-trigger flex items-center gap-2 h-9 pl-3 pr-2.5 text-on-surface-variant hover:text-on-surface"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[17px]">search</span>
          <span className="hidden sm:inline text-[13px] w-24 md:w-40 text-left text-outline">Search…</span>
          <kbd className="hidden sm:inline text-[11px] text-outline border border-outline-variant rounded px-1 py-0.5">⌘K</kbd>
        </button>

        <ArgosSwitcher theme={theme} />

        <div
          className="kse-header-action inline-flex items-center gap-1.5 px-1.5 text-on-surface-variant"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[19px]">
            {theme === 'dark' ? 'dark_mode' : 'light_mode'}
          </span>
          <Switch
            checked={theme === 'dark'}
            onChange={onThemeToggle}
            aria-label="Dark mode"
          />
        </div>
      </div>
    </header>
  );
};

export default Header;
