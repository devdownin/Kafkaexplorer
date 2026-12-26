// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Kafka Explorer Contributors

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from './Button';
import { GlassModal } from './Spatial';

export interface ConfirmOptions {
  title: string;
  description?: ReactNode;
  /** Libellé du bouton de confirmation (défaut « Confirm »). */
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` pour les actions destructives, `primary` sinon. */
  tone?: 'primary' | 'danger';
  /** Icône Material Symbols affichée dans l'en-tête. */
  icon?: string;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn>(async () => false);

/** Ouvre une boîte de confirmation et attend la décision de l'utilisateur. */
export const useConfirm = (): ConfirmFn => useContext(ConfirmContext);

/**
 * Fournit `useConfirm()` : une API impérative renvoyant une promesse booléenne.
 *
 *   const confirm = useConfirm();
 *   if (await confirm({ title: 'Kill job?', tone: 'danger' })) { … }
 *
 * Un seul dialogue est rendu à la fois ; Échap et le fond annulent, et le focus est
 * restauré à la fermeture (accessibilité clavier). À l'ouverture il va à l'issue sans
 * danger : l'abandon pour une action destructive, la confirmation sinon.
 *
 * **Entrée n'est pas écoutée ici**, et c'est la correction d'un défaut : un écouteur global
 * confirmait quel que soit le bouton qui avait le focus, donc Tab jusqu'à « Cancel » puis
 * Entrée supprimait. Le navigateur active déjà le bouton qui a le focus, et lui seul.
 *
 * Le dialogue est la *carte*, pas le voile : `role="dialog"` portait sur le conteneur
 * `fixed inset-0`, donc l'élément annoncé comme dialogue faisait tout l'écran alors que
 * la question tient en trois lignes. Le voile n'est plus qu'un fond cliquable, et il est
 * léger (`.confirm-overlay`) — une confirmation parle de ce qui est derrière elle, la
 * masquer est exactement ce qu'il ne faut pas faire.
 *
 * Le titre et la description portent une **donnée de longueur inconnue** : un nom d'onglet
 * (« Replace the editor content? » cite celui qu'elle va écraser) ou un nom de table
 * (`Drop <table>?`), donc un identifiant Kafka, que rien ne borne. Sans `wrap-break-word` un tel
 * nom n'offre aucune césure — les points n'en sont pas une — et il sortait de la carte par
 * la droite, par-dessus la bordure : mesuré à 374 px de texte dans une boîte de 294 px sur
 * `acme.production.orders.shipped.enriched.consolidated.v2`.
 *
 * La largeur suit, et elle est choisie sur la mesure plutôt qu'au jugé : à `max-w-sm` ce nom
 * débordait, à `max-w-md` il tenait mais se coupait après `.v`, à **`max-w-lg`** il tient
 * d'un bloc, guillemet fermant compris. `wrap-break-word` reste le filet pour plus long encore —
 * une largeur ne borne pas une donnée dont rien ne borne la longueur — mais le cas courant
 * ne doit pas dépendre du filet. La carte fait alors 512 px sur 1440, soit 6 % de l'écran :
 * on reste très loin de la modale plein écran que la confirmation ne doit pas être.
 */
export const ConfirmProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  const confirm = useCallback<ConfirmFn>((opts) => {
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    setOptions(opts);
    return new Promise<boolean>((resolve) => { resolverRef.current = resolve; });
  }, []);

  const settle = useCallback((value: boolean) => {
    resolverRef.current?.(value);
    resolverRef.current = null;
    setOptions(null);
    // Restaure le focus sur l'élément déclencheur.
    previouslyFocused.current?.focus?.();
  }, []);

  useEffect(() => {
    if (!options) return;
    (options.tone === 'danger' ? cancelBtnRef : confirmBtnRef).current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); settle(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [options, settle]);

  const danger = options?.tone === 'danger';

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {options && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 confirm-overlay animate-fade-in"
          onClick={() => settle(false)}
        >
          <GlassModal
            className="w-full max-w-lg p-5 animate-slide-up"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${danger ? 'bg-error/10 text-error' : 'bg-primary/10 text-primary'}`}>
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">{options.icon ?? (danger ? 'warning' : 'help')}</span>
              </div>
              <div className="min-w-0">
                <h2 id="confirm-title" className="text-[15px] font-semibold text-on-surface wrap-break-word">{options.title}</h2>
                {options.description && (
                  <p className="text-[13px] text-on-surface-variant mt-1 leading-relaxed wrap-break-word">{options.description}</p>
                )}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 mt-5">
              <Button ref={cancelBtnRef} variant="ghost" onClick={() => settle(false)}>{options.cancelLabel ?? 'Cancel'}</Button>
              <Button ref={confirmBtnRef} variant={danger ? 'danger' : 'primary'} onClick={() => settle(true)}>
                {options.confirmLabel ?? 'Confirm'}
              </Button>
            </div>
          </GlassModal>
        </div>
      )}
    </ConfirmContext.Provider>
  );
};

export default ConfirmProvider;
