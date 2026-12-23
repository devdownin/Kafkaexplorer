# Flow Studio 3D — audit UI, UX, utilisabilité et performances

> **Depuis cette revue.** Les vues Aqueduc et Métier ont été supprimées et Flow Studio est devenu
> **Topography** (`/topography`). Les constats qui les concernent sont sans objet ; le reste décrit
> l'état au 15 décembre 2026.

**Date de revue :** 15 décembre 2026
**Périmètre :** route `/flow-studio` telle que livrée par les PR #774 à #781 (2.20 → 2.23) :
`pages/FlowStudio.tsx`, `components/flow/FlowStudioOverlays.tsx`, les trois moteurs de
`src/main/webapp/src/visualizers/` (Aqueduc, Topographie, Métier) et le repli 2D, le client SSE
`visualizers/telemetryClient.ts`, et côté serveur `FlowTelemetryController` / `FlowTelemetryService`.

**Méthode.** Lecture du code, puis mesure sur le SPA compilé (`vite build`) servi par une copie de
`docs/screenshots/server.mjs` dont le flux SSE émet un tick par seconde au format du contrat
(`FlowTelemetryTick` + `CompactTopographyTick`), en deux tailles : 8 topics × 6 partitions et
64 × 8 = 512 partitions, deux groupes par partition. Chromium headless, WebGL par SwiftShader.

> **Portée.** Le GPU est logiciel : les FPS et les longues tâches mesurés ici ne disent rien d'un
> vrai GPU et ne sont pas rapportés comme tels. Le backend n'a pas été lancé contre un Kafka réel :
> FS-01 et FS-07 à FS-10 sont établis par lecture du code. Ce n'est pas un audit WCAG externe.

## Synthèse

Le socle est sain : la page est chargée à la demande (`FlowStudio` 28 ko gzip, `vendor-three`
150 ko gzip partagé avec Strata 3D), le rendu s'arrête quand l'onglet est caché, les ressources GPU
sont libérées, le repli 2D et `prefers-reduced-motion` sont gérés, et l'état est partageable par
URL. Le coût JavaScript par tick est faible, même à 512 partitions (mesures plus bas).

Les défauts qui comptent sont ailleurs : **un abonné SSE n'est jamais désinscrit** quand son envoi
échoue, donc le serveur continue d'interroger le cluster chaque seconde après la fermeture de
l'onglet ; **la barre d'outils est presque invisible** (contraste 1,4:1) ; **la touche Espace
bloque l'activation clavier** de tous les boutons de la page ; et **le replay ne rejoue rien** dans
deux vues sur trois.

## Constats

### P0

| ID | Axe | Constat | Correction proposée |
|---|---|---|---|
| FS-01 | Perf. serveur | `FlowTelemetryController.stream` : quand `emitter.send` échoue (le cas normal d'un onglet fermé), le `catch` passe `closed` à `true` puis appelle `complete()`. Le `cleanup` enregistré sur `onCompletion` / `onError` ne s'exécute que si `closed.compareAndSet(false, true)` réussit, ce qui n'est plus possible. `subscription.close()` n'est donc jamais appelé : l'abonné reste dans la liste, `subscribers.isEmpty()` n'est jamais vrai et le poller ne s'arrête plus. Le Javadoc du service (« idle broker impact at zero ») n'est plus vrai après la première visite. | Deux drapeaux distincts (« fermé » et « désinscrit »), ou `subscription.close()` appelé directement dans le `catch`. Test : un envoi qui lève une exception doit vider `subscribers`. |
| FS-02 | UI / a11y | Les boutons `outline` du HUD (Pause, Topics, Display, Table, export, plein écran, aide, Sort, Scale, Focus Rebalance) utilisent les jetons du thème clair sur un canvas forcé à `#050810`. Mesuré : texte `rgb(28,41,58)` sur fond transparent, soit **≈ 1,4:1** (il faut 4,5:1 en WCAG AA). Les captures montrent des contrôles presque invisibles. | Forcer le thème sombre sur la racine de Flow Studio, ou créer une variante HUD avec un fond opaque. |
| FS-03 | Utilisabilité / a11y | Le raccourci global `Espace` (`FlowStudio.tsx`, gestionnaire `keydown` sur `window`) appelle `preventDefault()` pour toute cible autre qu'un champ de saisie. **Vérifié :** avec le focus sur l'onglet « Topographie », Espace met la vue en pause et ne change pas de vue. Un utilisateur au clavier ne peut donc activer aucun bouton, onglet ou case avec Espace. Le même appui sur une ligne du tableau la sélectionne **et** met en pause. | Ignorer l'événement quand `e.defaultPrevented` est vrai ou quand la cible est un élément interactif (`button`, `a`, `[role=tab]`, `tr[tabindex]`, `input`). |

### P1

| ID | Axe | Constat | Correction proposée |
|---|---|---|---|
| FS-04 | UX | **Dans Aqueduc et Métier, le replay n'a aucun effet sur la scène 3D.** `handleScrub` pousse le tick rejoué, mais ces deux moteurs n'interpolent leurs cibles que si `!paused` : en pause, rien ne bouge. Le HUD et l'inspecteur affichent l'instant rejoué pendant que la scène reste figée sur un autre. De plus, les ticks en direct continuent d'écraser les cibles pendant le replay. | Appliquer l'état cible immédiatement en mode replay, et ignorer les ticks en direct tant que `replayIndex !== null`. |
| FS-05 | UX | L'index de replay est absolu dans un tampon glissant de 120 ticks (`tickRing`). Une fois le tampon plein, chaque nouveau tick décale le contenu, si bien que la position rejouée **avance d'une seconde par seconde** pendant la pause. Un incident ne reste pas sous le curseur. | Geler le tampon en pause, ou indexer par `timestamp`. |
| FS-06 | UX / exactitude | **Les topics affichés sont les premiers par ordre alphabétique, pas les plus actifs.** Aqueduc dessine les 5 premiers topics de la topologie (48 couloirs au plus), Métier les 6 premiers. `selectTopTopics` (le Top-N par activité) existe mais n'est appelé nulle part, ce qui rend faux le libellé « Reset (Top-N) ». Le filtre accepte 6 topics alors que l'Aqueduc n'en dessine que 5 : le 6e est ignoré sans message. Rien n'indique « 5 / 8 topics affichés ». Vérifié par capture : 8 topics servis, 5 auges dessinées. | Utiliser `selectTopTopics`, aligner le plafond du filtre sur la vue, et afficher le nombre de topics affichés sur le total. |
| FS-07 | Perf. cluster | À chaque seconde et **quel que soit le filtre client**, le poller lit les offsets de toutes les partitions collectées (jusqu'à 512 plus les DLQ), décrit la santé des DLQ et prend un `groupSnapshot` complet (`listGroups`, jusqu'à 64 `describe` individuels, puis les offsets commités). Toutes les 30 s, il lit aussi `describeConfigs` **topic par topic**, en série, sur le même thread. Le filtre n'est appliqué qu'après la collecte. | Collecter l'union des filtres actifs, prendre les groupes toutes les 5 à 10 s, lire les configs en un seul appel, et mettre en cache la santé des DLQ avec la topologie. |
| FS-08 | Exactitude | **Les troncatures sont silencieuses.** La topologie est coupée à 512 partitions par ordre alphabétique, et un topic au-delà ne peut être ni affiché ni sélectionné (le filtre s'applique après la coupe et la liste du filtre vient de cette topologie). Les champs `truncated` et `failure` du `groupSnapshot` sont ignorés : si les groupes ne peuvent pas être lus, toutes les partitions apparaissent sans lag et la pastille affiche « Sain ». Cela contredit la règle du dépôt selon laquelle un relevé partiel ne prouve pas une absence. | Exposer la couverture dans le tick (topics omis, groupes non lus, échec) et l'afficher dans le HUD. Appliquer le filtre avant la coupe. |
| FS-09 | Perf. réseau | Un tick pèse **≈ 250 ko à 512 partitions** (mesuré au format du contrat, 2 groupes par partition), soit environ 0,9 Go/h par onglet ouvert, sans compression. `compact` reprend les mêmes données que `tick`. Le paramètre `includeCompact` existe côté serveur, mais le client ne l'utilise jamais. | Envoyer seulement `compact` à la Topographie, et compresser ou envoyer des deltas pour les autres vues. |
| FS-10 | Perf. serveur | Les `emitter.send` sont faits en série sur l'unique thread du poller : un client lent retarde tous les autres. Comme `scheduleAtFixedRate` rattrape le retard, les ticks arrivent ensuite en rafale. | Envoyer de façon asynchrone par abonné, ou abandonner un client au-delà d'un délai. |
| FS-11 | Exactitude | **Une mesure absente est affichée comme un zéro.** Pendant la connexion, le HUD affiche « 0 msg/s · 0 partitions ». Au premier tick, tous les débits valent 0 (pas d'échantillon précédent), ce qui fait apparaître « Cluster connecté — 0 msg/s observé ». L'inspecteur remplace les valeurs manquantes par 0 (`?? 0`), et le lag vaut 0 quand l'offset de fin est inconnu. Si un poll échoue, le statut reste `live` et la scène se fige sans aucun indicateur de fraîcheur. | Afficher « — » ou « Inconnu » quand la mesure manque, ignorer le premier tick, et afficher l'âge du dernier tick (passer en « stale » au-delà de 3 intervalles). |
| FS-12 | UX | Les hotspots sont plafonnés à 12, mais la pastille affiche « 12 hotspots » au lieu de « 12+ », et le nombre de critiques n'est compté que dans ce top 12. Les seuils de lag sont absolus (5 000 et 20 000 offsets) quel que soit le débit, alors que `lagDelayMs` est disponible : 5 000 offsets représentent 0,1 s sur un topic à 50 000 msg/s. | Afficher le total réel, et fonder la gravité sur le délai quand il est connu. |

### P2

| ID | Axe | Constat |
|---|---|---|
| FS-13 | UI | Avec la caméra par défaut, les étiquettes 3D (sprites 512×96) font environ 60 px de large et sont illisibles sur les captures desktop et mobile. Dans Métier, le cadrage initial coupe les étiquettes des topics au bord droit. |
| FS-14 | UI | La langue change d'un contrôle à l'autre dans la même vue : « Pause / Resume / Topics / Display / Inspect in Aqueduct » côtoient « Sain / Isoler ce topic / Légende / Copié », et on trouve à la fois « Try Simulator » et « Simulateur ». Le reste de l'application est en anglais. |
| FS-15 | a11y | Les en-têtes triables du tableau sont écrits à la main au lieu d'utiliser `SortButton` (règle de `CLAUDE.md`) : ils n'ont pas `aria-sort` et leurs cibles font moins de 24 px. |
| FS-16 | a11y / UX | Les popovers `role="dialog"` ne gèrent pas le focus (ni focus initial ni retour), et le filtre de topics n'a pas de rôle. La liste de topics n'a pas de recherche alors qu'elle peut en compter des centaines. Un 7e topic coché est ignoré sans message. |
| FS-17 | a11y | La zone du canvas porte un `aria-label` sur un `div` sans rôle, que les lecteurs d'écran ignorent (vérifié : `role` vaut `null`). Les onglets de vue n'ont ni navigation aux flèches ni `aria-controls`. |
| FS-18 | UI | Des overlays se superposent : le bandeau « cluster silencieux » et le scrubber sont tous deux en bas à droite, l'alerte d'erreur et la légende en bas à gauche. Sur mobile (390×844), le HUD occupe 4 rangées, soit environ 260 px (31 % de la hauteur), et l'inspecteur recouvre toute la scène. |
| FS-19 | UX | Les légendes n'ont pas d'échelle chiffrée : « Fluide → Saturation » et « 0 → Critique » sans valeur (le seuil est de 25 000 offsets), et le dégradé de Métier n'a aucun libellé. La légende est claire alors que la scène est sombre. |
| FS-20 | UI / perf. | Le compteur de FPS est affiché en permanence dans la pastille KPI du cluster, alors que c'est une mesure de mise au point. Chaque échantillon re-rend la page. |
| FS-21 | Perf. GPU | `AdaptiveFpsGovernor` ne fait que réduire le budget de particules, jusqu'à 20 %, et ne le remonte jamais. Son seuil de 45 FPS pénalise les écrans à 30 ou 50 Hz et les modes économie d'énergie. Il ne coupe pas non plus le bloom, qui est le coût principal en remplissage de pixels. |
| FS-22 | UX | La topologie n'est chargée qu'une fois : un nouveau topic ou une nouvelle partition n'apparaît qu'après un rechargement de la page. |
| FS-23 | Exactitude | Dans `CompactTopographyTick`, `isUnderReplicated` vaut aussi 1 quand la DLQ du topic est active : deux faits différents partagent un seul indicateur. |

## Mesures

| Mesure | Résultat |
|---|---|
| Poids de la page | `FlowStudio` 104 ko (27,9 ko gzip) + `vendor-three` 608 ko (150 ko gzip, partagé avec Strata 3D) |
| Temps JS du thread principal, 512 partitions, 1 tick/s, 10 s | Aqueduc 0,16 s, Topographie 0,07 s, Métier 0,12 s (soit 0,7 à 1,6 %) ; layout et recalcul de style ≈ 0 |
| Tas JS après 15 s, 512 partitions | 25 à 32 Mo selon la vue ; environ 330 nœuds DOM |
| Taille d'un tick SSE | 24 ko (48 partitions), 256 ko (512 partitions) |
| Contraste des boutons du HUD | ≈ 1,4:1 |
| Erreurs console | Aucune, sur desktop, laptop et mobile |

Le rendu React à chaque tick et à chaque survol **n'est pas** un goulet d'étranglement aux tailles
mesurées. Les gains de performances sont côté serveur et réseau (FS-01, FS-07, FS-09, FS-10) et
côté GPU (FS-21).

## Ordre de correction proposé

1. **FS-01, FS-03, FS-02** : trois correctifs courts, chacun avec son test.
2. **FS-04, FS-05, FS-06** : le replay et le choix des topics, pour que ce qui est affiché corresponde à ce qui est annoncé.
3. **FS-07 à FS-10** : la charge sur le cluster et le réseau.
4. **FS-08, FS-11, FS-12** : l'honnêteté des mesures (couverture, valeurs inconnues, fraîcheur).
5. Les points P2 de finition.
