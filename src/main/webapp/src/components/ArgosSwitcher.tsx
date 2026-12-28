// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { useEffect, useId, useRef, useState, type FC } from 'react';

interface SuiteApp {
  code: string;
  short: string;
  name: string;
  desc: string;
  iconBase: string;
  href: string;
  current?: boolean;
}

const SUITE_APPS: SuiteApp[] = [
  { code: 'AS-PTL', short: 'PTL', name: 'Argos Portal', desc: 'Suite hub & Compose stack', iconBase: '/argos-ui/dist/brand/portal', href: 'https://devdownin.github.io/Argos/' },
  { code: 'AS-ARC', short: 'ARC', name: 'Argos Architect', desc: 'Architecture audit & manifests', iconBase: '/argos-ui/dist/brand/architect', href: 'http://localhost:8765/' },
  { code: 'AS-EXP', short: 'EXP', name: 'Argos Explorer', desc: 'Current application', iconBase: '/argos-ui/dist/brand/explorer', href: '/', current: true },
  { code: 'AS-SUP', short: 'SUP', name: 'Argos Supervisor', desc: 'Governed supervision & AMIS', iconBase: '/argos-ui/dist/brand/supervisor', href: 'http://localhost:8081/' },
  { code: 'AS-RAG', short: 'RAG', name: 'Argos RAG', desc: 'Local knowledge & models', iconBase: '/argos-ui/dist/brand/rag', href: 'http://localhost:8088/' },
  { code: 'AS-PKT', short: 'PKT', name: 'Argos Pocket', desc: 'Android SRE cockpit', iconBase: '/argos-ui/dist/brand/pocket', href: 'https://devdownin.github.io/kex-pocket/' },
];

interface ArgosSwitcherProps {
  theme: 'light' | 'dark';
}

const ArgosSwitcher: FC<ArgosSwitcherProps> = ({ theme }) => {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const iconSuffix = theme === 'dark' ? '-dark.svg' : '.svg';

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Argos applications"
        title="Argos applications"
        className="kse-header-action inline-flex items-center gap-1 h-9 px-2 text-on-surface-variant hover:text-on-surface"
      >
        <span aria-hidden="true" className="material-symbols-outlined text-[19px]">apps</span>
        <span className="hidden lg:inline text-[12px] font-medium">Suite</span>
      </button>

      {open && (
        <nav
          id={panelId}
          aria-label="Argos applications"
          className="kse-float absolute right-0 top-full mt-1.5 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-outline-variant/60 p-2"
        >
          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-variant">
            Argos applications
          </p>
          <ul className="space-y-0.5 mt-0.5">
            {SUITE_APPS.map(app => (
              <li key={app.code}>
                <a
                  href={app.href}
                  aria-current={app.current ? 'page' : undefined}
                  target={app.current ? undefined : '_blank'}
                  rel={app.current ? undefined : 'noreferrer'}
                  onClick={() => setOpen(false)}
                  className={`flex items-center gap-2.5 px-2 py-1.5 rounded-lg transition-colors ${
                    app.current
                      ? 'bg-primary-container text-on-primary-container font-semibold'
                      : 'text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <img src={`${app.iconBase}${iconSuffix}`} alt="" className="w-6 h-6 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] leading-tight truncate">{app.name}</span>
                    <span className="block text-[11px] font-normal text-on-surface-variant truncate">{app.desc}</span>
                  </span>
                  <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-surface-container-highest text-on-surface-variant">
                    {app.short}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
};

export default ArgosSwitcher;
