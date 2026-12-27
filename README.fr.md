<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/brand/explorer-dark.svg">
  <img src="docs/img/brand/explorer.svg" alt="" width="96">
</picture>

# Argos Explorer

### Voyez votre Kafka. Interrogez-le comme une base de données. Auditez-le avec l'IA.

[![CI](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml/badge.svg)](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/devdownin/Kafkaexplorer/badge)](https://scorecard.dev/viewer/?uri=github.com/devdownin/Kafkaexplorer)
[![Docker Hub](https://img.shields.io/docker/pulls/compagnonsdudev/kafkaexplorer?logo=docker&logoColor=white&label=docker%20pulls)](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer)
[![GHCR](https://img.shields.io/badge/ghcr.io-kafkaexplorer-2496ED?logo=github&logoColor=white)](https://github.com/devdownin/Kafkaexplorer/pkgs/container/kafkaexplorer)
[![Java 21](https://img.shields.io/badge/Java-21-orange)](pom.xml)
[![Kafka 4.4](https://img.shields.io/badge/Kafka-4.4_KRaft-231F20?logo=apachekafka)](https://kafka.apache.org/)
[![Flink 2.4](https://img.shields.io/badge/Flink-2.4-E6526F?logo=apacheflink&logoColor=white)](https://flink.apache.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Site web](https://devdownin.github.io/Kafkaexplorer/) · [Tour des fonctionnalités](docs/FEATURES.md) · [Démarrage rapide](#-démarrage-rapide) · [Écosystème](#-écosystème) · [Contribuer](CONTRIBUTING.md) · [🇬🇧 English](README.md)

</div>

---

> **Argos Explorer est le nouveau nom de Kafka SQL Explorer.** C'est l'une des cinq applications d'[ARGOS](https://github.com/devdownin/Argos) (code `AS-EXP`). Seul le nom affiché change : le dépôt `Kafkaexplorer`, les images `kafkaexplorer` et les réglages `explorer.*` gardent le leur.

**Arrêtez de plisser les yeux devant un console consumer.** Argos Explorer est une application web qui transforme n'importe quel cluster Kafka en quelque chose que l'on peut *voir et interroger* : parcourez les topics, cliquez sur un champ d'un message, et obtenez une requête Flink SQL prête à exécuter — pas de DDL à écrire, pas de schéma à deviner, pas de gymnastique CLI. Un JAR, une URL, zéro installation côté cluster.

Pensé pour les data engineers, les architectes, et tous ceux qui se sont un jour demandé *« qu'est-ce qui circule vraiment dans ce topic ? »*

![Le tableau de bord : chaque topic, son nombre de messages, son état et la date de son dernier message](docs/img/dashboard.png)

<details>
<summary>Autres écrans — Topic Explorer, Éditeur SQL, Stream Flow, Modèle de données, Files d'échec, Audit, Cluster</summary>

**Topic Explorer** — cherchez dans tout le topic, et lisez ce qui a réellement été couvert.
![Topic Explorer](docs/img/topic-explorer.png)

**Éditeur SQL** — Monaco, complétion limitée aux tables citées, et le moteur qui a répondu affiché sur le résultat.
![Éditeur SQL](docs/img/sql-editor.png)

**Stream Flow** — une clé d'enregistrement à travers le cluster, avec la latence de chaque saut et un tableau de preuves vérifiable.
![Stream Flow](docs/img/stream-flow.png)

**Modèle de données** — les topics lus comme des tables, avec les relations entre eux déduites et graduées.
![Modèle de données](docs/img/data-model.png)

**Files d'échec et de reprise** — chaque file, ce qui y est tombé, et la part du trafic de sa source que ça représente.
![Files d'échec et de reprise](docs/img/dead-letter.png)

**Audit du cluster** — constats gradués, et chaque run énonce son propre périmètre.
![Audit du cluster](docs/img/audit.png)

**Cluster** — quorum de contrôleurs KRaft, groupes clients, versions de fonctionnalités.
![Cluster](docs/img/cluster.png)

**Kafka Strata 3D** — les topics en colonnes colorées par famille, un pipeline aligné sur ses étapes, les liens que suggèrent ses noms.
![Kafka Strata 3D en couloirs de pipeline](docs/img/strata.png)

**Topography** — les deux dernières minutes en crêtes, une par topic : la hauteur est le débit, et une crête ne quitte sa couleur ardoise que si ses consommateurs prennent du retard.
![Topography : crêtes de débit par partition, dont deux virent à l'ambre quand leurs consommateurs prennent du retard](docs/img/topography.png)

Ces captures sont générées, pas prises à la main : `docs/screenshots/` pilote le SPA compilé au-dessus de réponses d'API figées, calquées sur le jeu de données de démo. Voir son [README](docs/screenshots/README.md) pour les régénérer après un changement d'UI.

</details>

## ✨ Points forts

- 🖱️ **Cliquer, c'est requêter** — cliquez sur une clé JSON ou une balise XML dans l'aperçu d'un message et elle atterrit dans votre `SELECT`/`WHERE`, `JSON_VALUE`/XPath générés pour vous.
- 🗂️ **Explorateur Schema Registry (facultatif)** — parcourez les sujets et versions des schémas Avro/Protobuf/JSON, comparez deux versions et vérifiez leur compatibilité sans modifier le registre. [Guide](docs/SCHEMA-REGISTRY.md).
- 🧠 **Schémas sans configuration** — les topics sont échantillonnés, leur structure inférée (JSON, XML, Avro via Schema Registry) et enregistrée comme table Flink dès que vous la nommez — par le nom du topic, tel que le cluster l'affiche : `SELECT * FROM "orders.v2-raw"`.
- 📝 **Un vrai éditeur SQL** — Monaco (le moteur de VS Code), auto-complétion des topics et tables, historique de requêtes, lecture earliest/latest.
- 🎨 **Une interface spatiale, claire ou sombre** — une navigation en verre qui flotte au-dessus de plans de lecture opaques (tables, graphiques et éditeur SQL ne sont jamais floutés), claire par défaut avec un interrupteur de mode sombre qui mémorise votre choix, avec six couleurs d'accent et une densité compacte pour les écrans chargés. Les contrastes respectent WCAG AA, et la réduction des animations et de la transparence est honorée.
- 🪐 **Kafka Strata 3D** — cockpit d'observabilité spatiale en lecture seule : 12 intervalles synchronisés sur 30 minutes, dépendances Flink déclarées, focus des partitions et comparaison fondée sur des mesures. **Lots D/E** : diagnostic WebGL local à la demande, enquête guidée en quatre étapes, signaux bornés par la couverture et le groupe consommateur sélectionné, export JSON local sans clés ni contenus de messages. Les topics sont colorés par **famille** (forme du socle en second canal, légende filtrante), **Arrange → Pipeline lanes** aligne chaque famille sur ses étapes, une couche **liens inférés** optionnelle lit les conventions de nommage, des particules parcourent chaque lien selon la production mesurée, et une métrique `TOPIC_COUNT_DELTA` en alerte colore son lien en rouge ou orange. [Guide d'exploitation](docs/STRATA-3D.md).
- ⛰️ **Topography** (`/topography`) — débit et retard des consommateurs en direct sur les deux dernières minutes, une crête par topic (ou par partition), nommée et chiffrée à côté de la scène. La couleur ne dit qu'une chose, le retard des consommateurs ; ce qui va mal est toujours dessiné, puis le plus actif. Alimentée par un flux SSE en lecture seule (`/api/flow-telemetry/stream`, plus un **Simulateur** intégré), avec rejeu, **Hotspots** cliquables (`DLQ`, `ISR`, `REBALANCING`, lag), vue tableau (`T`), plein écran (`F`) et repli 2D. [Tour des fonctionnalités](docs/FEATURES.md#topography--live-throughput-and-lag).
- 🕸️ **Lignage & traçage** — un graphe interactif topics → tables → jobs actifs, résolu par le parseur de Flink lui-même ; plus le traçage d'un message à travers les topics par clé, header, JSONPath ou XPath, qui affiche ses sauts au fil de la recherche, dit exactement ce qu'il a lu, reprend là où le budget l'a arrêté, et compare deux clés côte à côte.
- 🗺️ **Un modèle de données que vous n'avez pas eu à dessiner** — choisissez des topics et lisez-les comme des tables, avec les relations entre elles déduites des noms de colonnes clés. Kafka n'a pas de clés étrangères : chaque arête est donc une affirmation, qui porte son grade de confiance, énonce son évidence en toutes lettres, et s'ouvre en `JOIN` prêt à l'emploi — une relation ou tout un sous-graphe.
- 🩺 **Audit du cluster en un clic** — messages toxiques, doublons, pertes en ligne et latence des flux, calculés sur tout le cluster en tâche de fond.
- 🤖 **Process mining assisté par IA** — reconstruisez vos flux métier en flowcharts et traquez les anomalies avec OpenRouter (le défaut : une clé, la plupart des fournisseurs hébergés), Claude, un LLM local (llama.cpp…) ou un [SpectraLLM](https://github.com/devdownin/SpectraLLM) privé.
- 🔭 **Nativement Kafka 4** — quorum de contrôleurs KRaft, groupes KIP-848, share groups (KIP-932) et versions de features, visibles dans l'UI et exportés vers Prometheus.
- 🔌 **Un serveur MCP pour votre agent** — on expose la couche d'analyse, pas une dixième traduction de l'`AdminClient` : du SQL sur du Kafka vanilla, l'inférence de schéma, et des réponses qui disent ce qu'elles n'ont **pas** lu. Désactivé par défaut, en lecture seule une fois actif, et la lecture seule est tenue à l'enregistrement — un outil mutant n'est pas enregistré du tout, donc ni listé ni invocable.
- 🎁 **Un bac à sable inclus** — 79 topics de démo créés automatiquement, du pipeline de commandes en 6 étapes à la supply chain de 60 topics, tous avec clé de record et headers : une commande à tracer à travers les partitions, une corrélation qui ne vit que dans les headers, une vraie série temporelle à fenêtrer, des doublons et des messages poison pour l'audit.

## 🚀 Démarrage rapide

Une seule commande — Kafka 4.4 (KRaft), l'application et tous les topics de démo :

```bash
docker compose up -d
```

Ouvrez ensuite **http://localhost:8080** et commencez à cliquer. C'est tout.

<details>
<summary>Autres façons de lancer</summary>

- **Avec Confluent Schema Registry** (topics Avro) : `docker compose -f docker-compose.yml -f compose/schema-registry.yml up -d`
- **Avec un LLM local pré-câblé** (llama.cpp) : `docker compose -f docker-compose.yml -f compose/llama-cpp.yml up -d`
- **Tout en local, entièrement configuré** — Qwen3.5-4B sur llama.cpp, les prévisions TimesFM et le modèle fantôme Timestral : `bin/local-ai-stack.sh` (lisez d'abord la note de licence en tête de `compose/local-ai.yml` ; ~16 Go de RAM)
- **Avec le serveur MCP activé** (pour un agent) : `docker compose -f docker-compose.yml -f compose/mcp.yml up -d` — l'endpoint est `http://localhost:8080/mcp`, la console est la page **MCP** de l'application, et chaque garde est une variable `.env`. `/mcp` exige un jeton bearer (`EXPLORER_MCP_AUTH_TOKEN`) : l'overlay livre une valeur de développement qui ne protège rien, donc exportez la vôtre (`export EXPLORER_MCP_AUTH_TOKEN="$(openssl rand -hex 32)"`) dès que la pile est joignable par quelqu'un d'autre que vous. L'overlay désactive aussi l'exigence de TLS parce que c'est une pile loopback — partout ailleurs, terminez le TLS et laissez `explorer.mcp.require-tls` à true. Le reste de l'application n'authentifie toujours personne : garder `BIND_ADDR` sur la loopback. Vérifier qu'il répond : `MCP_AUTH_TOKEN=… docker compose -f docker-compose.yml -f compose/mcp.yml --profile probe run --rm mcp-probe`.
- **Avec une IA privée à côté** (SpectraLLM, images seules — rien n'est construit, aucun checkout de SpectraLLM) : `docker compose -f compose/spectra-hub.yml up -d` — l'explorateur sur 8080, l'interface SpectraLLM sur 8088. Le premier démarrage télécharge ~4,8 Go de poids en arrière-plan, et rien ne l'attend. Des overlays voisins ajoutent le GPU (`.gpu.yml`), les limites mémoire (`.limits.yml`), ou font indexer les topics eux-mêmes par SpectraLLM (`.ingest.yml`) ; `compose/ecosystem.yml`, avec `.mcp.yml`, ajoute l'agent Argos Supervisor sur 8081 (voir [Écosystème](#-écosystème)). Pour un portable, quatre lignes de `.env` remplacent le modèle 7B par un 3B — voir `.env.example`.
- **La même stack, mais en tirant l'image publiée au lieu de la construire** : `docker compose -f docker-compose.yml -f compose/image.yml up -d`
- **Depuis les sources** (JDK 21 ou supérieur) : lancez Kafka avec `docker compose up -d kafka`, puis `./mvnw spring-boot:run`
- **Builder sans rien installer d'autre que Docker** — ni JDK, ni Maven, ni Node :
  ```bash
  docker compose -f compose/build.yml run --rm verify    # le gate complet, comme la CI
  docker compose -f compose/build.yml run --rm package   # le JAR dans ./target
  docker compose -f compose/build.yml run --rm frontend  # ESLint + Vitest seuls
  ```
- **Stack de dev avec rechargement à chaud** (backend + Vite + Kafka, toujours sans installation locale) : `docker compose -f compose/dev.yml up`
- **Image précompilée** (Docker Hub ou GHCR, même image, `linux/amd64` + `linux/arm64`) :
  ```bash
  docker run -p 127.0.0.1:8080:8080 -e KAFKA_BOOTSTRAP_SERVERS=votre-broker:9092 compagnonsdudev/kafkaexplorer:latest
  # ou : ghcr.io/devdownin/kafkaexplorer:latest
  ```
  Tags, variables d'environnement, volumes et sondes : **[docs/DOCKERHUB.md](docs/DOCKERHUB.md)** — la page publiée comme [présentation Docker Hub](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer).
- **Sur votre propre cluster** : pointez `kafka.bootstrap-servers` vers n'importe quel broker Kafka 2.1+ (PLAIN, SSL ou Confluent Cloud) — rien à installer côté cluster.

Les stacks ci-dessus sont une base plus des overlays, donc plusieurs portent deux `-f`. Posez `COMPOSE_FILE=docker-compose.yml:compose/schema-registry.yml` dans un `.env` à la racine et un simple `docker compose up -d` désigne cette combinaison — voir `.env.example`.

</details>

### Démo Forecast sans compilation locale

```bash
./demo-forecast.sh             # images Explorer et Forecast :latest, secrets initialisés, métriques alimentées
./demo-forecast.sh logs demo-forecast-seed
./demo-forecast.sh down        # conserve les données ; reset supprime les volumes
```

Sous Windows : `.\\demo-forecast.cmd` (mêmes commandes `ps`, `logs`, `down` et `reset`).
La démo Forecast sans compilation récupère par défaut
`compagnonsdudev/kafkaexplorer:latest` et `ghcr.io/devdownin/kex-forecast:latest`
à chaque lancement connecté. Pour figer une version, définir
`EXPLORER_IMAGE_TAG` et/ou `FORECAST_IMAGE_TAG` dans l'environnement ou `.env`.
Les autres déploiements conservent leurs versions explicites.

Le lanceur contrôle d'abord Docker, Compose >= 2.24, les ports, la mémoire et
les images. Il annonce la démo **prête** seulement après l'injection des cinq
historiques et l'obtention d'une prévision TimesFM réelle (`READY`).
Commandes de diagnostic : `./demo-forecast.sh doctor` et
`./demo-forecast.sh verify`. Après le premier téléchargement, l'option
`./demo-forecast.sh --offline up` (`.\\demo-forecast.cmd -Offline up` sous Windows)
interdit tout nouveau téléchargement d'image. Les scénarios de trafic Kafka
sont pilotés par `scenario overload`, `scenario incident`,
`scenario recover` et `scenario normal`, sans réécrire l'historique.
Aucun build Maven, npm ou Docker, aucun téléchargement de poids TimesFM au démarrage.
Docker Compose 2.24+ et l'accès aux registres d'images sont nécessaires. La stack comprend Kafka,
Schema Registry, MCP, PostgreSQL, TimesFM et cinq métriques de démonstration alimentées en continu,
avec un historique initialisé automatiquement. L'image Forecast publiée contient Timestral-28M,
sous une [licence restrictive](services/timesfm/licenses/NOTICE.md), même si son mode shadow est désactivé.
Voir les [scénarios de démonstration](docs/metrics-demo-scenarios.md) pour les paramètres et les étapes.

### 🎬 Toute la suite en une commande : `demo.sh`

Pour tout essayer d'un coup — topics Avro et Schema Registry, serveur MCP, prévisions TimesFM, SpectraLLM et l'agent Argos Supervisor, l'explorateur et l'agent sur [OpenRouter](https://openrouter.ai/models) :

```bash
OPENROUTER_API_KEY=sk-or-... ./demo.sh                 # build, démarrage, attente, affichage des URLs
OPENROUTER_API_KEY=sk-or-... ./demo.sh --no-spectra    # la même chose sans SpectraLLM ni ses ~4,8 Go de poids
./demo-menu.sh --preset forecast --kex-pocket          # menu guidé (+ APK Android Kex Pocket / installation ADB)
./demo.sh down                                         # arrêt (reset supprime aussi les volumes)
```

| Service | Adresse |
|---|---|
| Argos Explorer (UI, API, `/mcp`) | http://localhost:8080 |
| Argos Supervisor (Control Center) | http://localhost:8081 |
| SpectraLLM UI / API | http://localhost:8088 / http://localhost:8089 |
| Schema Registry | http://localhost:8085 |
| Kafka | `localhost:9092` |

Chaque variable a une valeur par défaut ; une variable exportée ou un `.env` à la racine la remplace. Les secrets (PostgreSQL, TimesFM, jeton MCP) sont générés une fois dans `.forecast-stack/.env`. Sans clé, la stack démarre quand même : Process Mining répond sa moitié calculée et l'agent démarre `DEGRADED`. Le premier lancement construit l'explorateur et télécharge le checkpoint TimesFM — `DEMO_PUBLISHED_IMAGE=true` tire la release à la place. Aussi `ps`, `logs [service]`, `probe` (les deux serveurs MCP) et `reset`.

Utilisez `demo-menu.sh` (`demo-menu.cmd` sous Windows) pour un lanceur interactif ; lorsqu'un checkout voisin [Kex Pocket](https://github.com/devdownin/kex-pocket) est présent (`KEX_POCKET_DIR`, par défaut `../kex-pocket`), `--kex-pocket` (`-KexPocket`) compile son APK Android 15+ (`prod` relié à Argos Supervisor sur 8081 via `adb reverse`, ou `mock` sans l'agent) puis l'installe et la lance par ADB si un appareil ou émulateur est connecté.

#### 🪟 Sous Windows 11

`demo.cmd` lance le jumeau PowerShell, `demo.ps1`, avec Docker Desktop (backend WSL 2) pour seul prérequis — ni Git Bash, ni openssl, ni curl. Depuis PowerShell ou une invite `cmd`, à la racine du dépôt :

```powershell
$env:OPENROUTER_API_KEY = 'sk-or-...'
.\demo.cmd                       # build, démarrage, attente, affichage des URLs
.\demo.cmd -NoSpectra            # sans SpectraLLM
.\demo-menu.cmd -Preset forecast -KexPocket  # menu guidé (+ APK Android Kex Pocket / ADB)
.\demo.cmd logs explorer         # aussi : ps, probe, down, reset
```

- `demo.cmd` ne sert qu'à passer `-ExecutionPolicy Bypass` à ce seul processus PowerShell, Windows 11 refusant par défaut les scripts non signés ; rien n'est reconfiguré sur la machine.
- Mêmes services, ports, valeurs par défaut et précédence que `demo.sh` ; les deux partagent `.forecast-stack/.env`, donc l'un peut démarrer une stack préparée par l'autre.
- Docker Desktop donne par défaut à WSL 2 la moitié de la mémoire de la machine, et TimesFM seul est plafonné à 8 Go : sur un PC de 16 Go, augmentez `memory=` sous `[wsl2]` dans `%UserProfile%\.wslconfig`, ou utilisez `-NoSpectra`.

## 🧭 Le tour du propriétaire

| Vous voulez… | Direction… |
|---|---|
| Parcourir topics, partitions, volumes et messages | **Dashboard** & **Topic Explorer** |
| Parcourir les topics par nomenclature | **Explore → Topic hierarchy** — choisir `.`, `-` ou `_` ; naviguer aux flèches, consulter les noms exclus et leur motif, puis retrouver la vue après ouverture d'un topic |
| Écrire et exécuter du SQL sur les topics | **SQL Editor** — ou cliquez sur les champs et laissez-le s'écrire tout seul |
| Comparer deux topics côte à côte, diff par ID | **Compare** |
| Suivre un message à travers tout un pipeline | **Stream Flow** |
| Visualiser topics → tables → jobs en cours | **Lineage** |
| Lire un ensemble de topics comme un diagramme entité-relation | **Data Model** — relations déduites, graduées, ouvrables en SQL |
| Transformer du SQL en métriques Prometheus avec graphiques | **Metrics** |
| Se voir proposer des KPI tirés de ce que le cluster a montré | **Metrics** — proposés d'après l'audit et les traces |

| Voir ce qui s'accumule dans vos topics DLQ, DLT et de reprise | **Dead Letter** — les arrivées, et la part de la source que ça représente |
| Vérifier la santé de tout le cluster en un clic | **Audit** |
| Inspecter brokers, quorum KRaft, groupes clients, feature flags | **Cluster** |
| Laisser un LLM reconstruire et auditer vos flux métier | **Process Mining** |

Au premier démarrage, si aucune métrique n'est enregistrée et qu'aucune table Flink
n'est disponible, la page **Metrics** initialise deux jauges : `kafka_topic_count`
(topics non internes visibles selon les droits Kafka) et `kafka_broker_count`
(brokers du cluster). Elles utilisent les métadonnées Kafka, sans SQL ni schéma.
Les métriques existantes sont conservées. Une configuration Kafka illisible ne
déclenche pas cette initialisation ; une collecte en échec signale une erreur.

La hiérarchie est déduite uniquement des noms : elle ne décrit ni dépendances ni circulation des messages. Les noms avec séparateurs mélangés, niveaux vides ou sans séparateur restent dans la liste du Dashboard. Guide détaillé : [Français](docs/TOPIC-HIERARCHY.fr.md) · [English](docs/TOPIC-HIERARCHY.md).

Chaque fonctionnalité en détail : **[docs/FEATURES.md](docs/FEATURES.md)** · Requêtes prêtes à l'emploi : **[docs/QUERY-EXAMPLES.md](docs/QUERY-EXAMPLES.md)**

## 🤖 Apportez votre IA

Le Process Mining fonctionne avec le LLM que vous avez déjà — **OpenRouter** (le défaut : une seule clé devant la plupart des fournisseurs hébergés, donc `OPENROUTER_API_KEY=sk-or-v1-…` suffit), **Claude (Anthropic)**, tout ce qui parle l'API OpenAI (**llama.cpp**, vLLM, LM Studio…), ou un **SpectraLLM** entièrement privé avec RAG. Fournisseur, modèle et test de connectivité se configurent en direct depuis l'interface — et sur OpenRouter le modèle se choisit dans une liste de ceux qui conviennent, le moins cher d'abord, puis s'essaie sans l'enregistrer.

Le défaut est un point d'accès *hébergé* : les digests de messages qu'il construit quittent donc votre machine. llama.cpp et SpectraLLM gardent tout sur votre réseau, et la page Réglages indique dans lequel des deux cas vous êtes — lu sur l'adresse réellement configurée, pas sur le nom du fournisseur.

→ **[Guide des fournisseurs LLM](docs/LLM-PROVIDERS.md)** *(en anglais)*

## 🛠️ Sous le capot

Un unique JAR Spring Boot 4.2 embarquant Apache Flink 2.4 comme moteur SQL, avec un frontend React 19 + Tailwind. Clients Kafka 4.4 (compatibles brokers 2.1+), Avro via Confluent Schema Registry, métriques Prometheus sur `/actuator/prometheus`. Le SQL est restreint par liste blanche (`SELECT` / `EXPLAIN` / `CREATE TABLE` uniquement), le parsing XML est durci contre les attaques XXE, et les secrets sont masqués dans tout DDL affiché par l'UI.

Un serveur MCP optionnel, dans le même processus (Spring AI 2.1, qui parle MCP 2025-11-25 et 2026-07-28 sur `/mcp`), expose ces mêmes services à un agent LLM — mêmes caches, mêmes budgets, aucun second client Kafka — derrière une garde calquée sur KIP-1318 : la portée ressource appliquée au SQL autant qu'aux noms de topics, un allow/deny par outil tenu par l'absence de `tools/list`, une limite de débit, des jetons d'approbation, le DLP sur tout ce qui sort, et un journal d'appels en ajout seul. Inactif sauf `explorer.mcp.enabled=true`, en lecture seule une fois actif, et derrière un jeton bearer sur TLS dès lors. Voir **[SPEC-MCP.md](SPEC-MCP.md)**.

Les outils de revue opérationnelle `kex_topic_configuration`, `kex_topic_policy_review`, `kex_consumer_lag_trend` et `kex_dlq_review` exposent les mesures et les limites de leurs diagnostics. `kex_list_topics` écarte les files de rejets sauf `includeDeadLetters=true` et les nomme dans un avertissement `DEAD_LETTERS_EXCLUDED` : une DLQ écartée ne passe jamais pour un topic manquant. Définissez `explorer.mcp.lag-history-directory` sur un volume accessible en écriture depuis chaque instance et prenant en charge les verrous interprocessus : le relevé de lag reste alors disponible après un redémarrage (validité de 48 heures par défaut, configurable). Sans ce volume, le relevé reste dans le processus pendant 30 minutes. Les règles de topic dépendent de l'environnement déclaré et les liens DLQ vers source, retry et runbook restent des déclarations à vérifier. Les exemples de configuration figurent dans [`docs/DOCKERHUB-OPERATIONS.md`](docs/DOCKERHUB-OPERATIONS.md) et `application.yml`.

Les outils d'impact métier ajoutent `kex_catch_up_estimate` (le groupe résorbera-t-il son retard, et quand, aux débits actuels), `kex_pending_business_keys` (combien de clés métier distinctes attendent dans la plage non consommée — un minimum quand la plage dépasse le budget de lecture) et `kex_consumer_progress` (les offsets commités ont-ils avancé depuis une action, partition par partition). Débits et progression viennent d'un court historique de relevés d'offsets complets conservé par ce serveur (dans le même `lag-history-directory` s'il est défini) : un premier appel répond « non mesuré » avec ce motif, jamais zéro. `kex_cluster_health` (partitions hors ligne, sous-répliquées ou sous le min ISR, brokers comparés à `explorer.mcp.brokers-expected`) et `kex_recent_changes` (changements de configuration, de partitions, d'offsets remis en arrière et de membres entre deux relevés de ce serveur) complètent le diagnostic, avec `kex_deployment_events` (les déploiements que votre CI/CD publie dans le topic nommé par `explorer.mcp.deployments.topic` ; sans lui la réponse est `NOT_CONFIGURED`, jamais une liste vide). `kex_dlq_replay`, premier outil d'écriture, n'est enregistré qu'avec `explorer.mcp.readonly=false` : il republie une plage bornée d'une DLQ vers la source déclarée dans `dlq-routes`, simulation d'abord, puis une exécution liée au digest de cette simulation et à une clé d'idempotence.

Plongée dans l'architecture : **[docs/architecture.md](docs/architecture.md)**

**Prévoir depuis la carte d'une métrique** : appuyez sur **Forecast** et la prévision est créée à partir
de l'historique enregistré de la métrique, tracée dans le prolongement de sa courbe. La carte dit quand
un des seuils de la métrique est prévu, la fiabilité de la prévision et l'heure de la suivante. Rien
n'est envoyé ; la même lecture est la série Prometheus `explorer_forecast_threshold_eta_seconds`, sur
laquelle vous pouvez alerter. `./demo.sh --forecast` la fait tourner de bout en bout sans configuration.

Le panneau **Metrics Forecast** propose un diagnostic, un catalogue de métriques candidates,
un assistant de configuration avec approbation, le suivi de l’historique et une synthèse des résultats.
Lancez `bin/forecast-stack.sh` pour démarrer Argos Explorer, PostgreSQL et TimesFM avec stockage
persistant et secrets générés. Consultez le **[parcours guidé](docs/forecasts.md)** avant de valider
la configuration et de redémarrer.
L’agent compagnon est **[Argos Supervisor](https://github.com/devdownin/Kex-anHarness)**
(anciennement Kex) ; son [guide des prévisions](https://github.com/devdownin/Kex-anHarness/blob/main/docs/TIMESFM.md)
présente la page Prévisions de l’agent et les diagnostics MCP.

Le journal PostgreSQL optionnel capture les métriques sélectionnées et prépare des contextes
réguliers pour TimesFM. Le service CPU-only utilise l'overlay `compose/timesfm.yml` et un
checkpoint épinglé. Le pilote et ses six outils MCP en lecture seule sont activés par défaut. Sans série approuvée,
le catalogue est vide et aucun appel à la base ou au modèle ne démarre. Une fois l’historique,
l’inférence et les séries configurés, le pilote planifie les séries explicitement approuvées,
persiste les prévisions et l'activation opérateur, puis compare les erreurs réalisées à quatre
baselines. Metrics Forecast affiche historique, quantiles et qualité. Le mode initial est
`SHADOW` ; l'activation exige une confirmation et une qualité mesurée. Cinq outils MCP appliquent
les périmètres autorisés et lisent les résultats existants sans inférence ni envoi d'alerte.
Voir **[le plan et ses critères de succès](timesfm.md)** et **[la configuration du pilote](docs/notes/timesfm-pilot.md)**.
Les mesures CPU réelles figurent dans le plan ; la réservation de 4 CPU et 8 Gio reste prudente.

## 🏗️ Build et Développement

Il y a plusieurs façons de builder et de travailler sur le projet, selon vos besoins.

### 1. Build de production Docker (Recommandé)
Le projet utilise un build Docker "multi-stage" optimisé qui sépare le front et le back pour une meilleure mise en cache, puis package le tout dans un JRE ultra-léger :
```bash
docker build -t kafka-sql-explorer:latest .
```

### 2. Environnement de Développement (Hot-Reload)
Pour développer avec rechargement à chaud (Hot Module Replacement pour le frontend via Vite et rechargement de classe pour le backend via Spring Boot DevTools) :
```bash
docker compose -f compose/dev.yml up --build
```
- Le **frontend** sera accessible sur `http://localhost:5173`
- Le **backend** API sera sur `http://localhost:8080` (proxyfié automatiquement par le front)

### 3. Build standard (localement)
Si vous souhaitez compiler l'intégralité du projet localement (sans Docker pour la compilation), Maven s'occupera de tout via un profil activé par défaut (téléchargement de Node, build du React, et packaging Spring Boot) :
```bash
./mvnw clean package
```

## 🧭 La suite Argos

Argos Explorer est l'une des six applications de la [suite Argos](https://devdownin.github.io/Argos/), dont le but est de vérifier que ce qui tourne en production est bien ce que l'architecture prévoyait. Chaque application fonctionne aussi seule. Voir [la présentation du projet](https://github.com/devdownin/Argos/blob/main/argos.md).

| Application | Code | Rôle dans la suite | Liens |
|---|---|---|---|
| Argos Portal | `AS-PTL` | **Point d'entrée.** Présente la suite, héberge les contrats partagés et la démarre en une seule pile | [site](https://devdownin.github.io/Argos/) · [dépôt](https://github.com/devdownin/Argos) |
| **Argos Explorer** *(celle-ci)* | `AS-EXP` | **Observation.** Explore Kafka, mesure les flux et les sert aux agents, en lecture seule | [site](https://devdownin.github.io/Kafkaexplorer/) · [dépôt](https://github.com/devdownin/Kafkaexplorer) |
| Argos Supervisor | `AS-SUP` | **Supervision.** Traduit la conception en supervision à mettre en place, et agit sous validation humaine | [site](https://devdownin.github.io/Kex-anHarness/) · [dépôt](https://github.com/devdownin/Kex-anHarness) |
| Argos Architect | `AS-ARC` | **Conception.** Documente et audite l'architecture à partir du code, et exporte le manifeste de supervision | [site](https://devdownin.github.io/myarchitect/) · [dépôt](https://github.com/devdownin/myarchitect) |
| Argos RAG | `AS-RAG` | **Connaissance.** RAG local cité, fine-tuning GGUF, MCP lecture seule et passerelle OpenAI gouvernée | [site](https://devdownin.github.io/SpectraLLM/) · [dépôt](https://github.com/devdownin/SpectraLLM) |
| Argos Pocket | `AS-PKT` | **Cockpit mobile SRE.** Client natif Android 15+ pour Argos Supervisor (REST & A2A v1.0) | [site](https://devdownin.github.io/kex-pocket/) · [dépôt](https://github.com/devdownin/kex-pocket) |

<!-- ecosystem:start -->
## 🧩 Écosystème

Trois projets open source, publiés sous le même espace Docker Hub, utilisables seuls et branchés entre eux par MCP :

| Projet | Ce qu'il fait | Image | Licence |
|---|---|---|---|
| **Argos Explorer** *(ce projet)* | Explorer Kafka, l'interroger en Flink SQL, l'auditer avec l'IA — et le servir aux agents en serveur MCP en lecture seule | [`compagnonsdudev/kafkaexplorer`](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer) | AGPL-3.0-or-later |
| [Argos RAG](https://github.com/devdownin/SpectraLLM) | Transformer vos documents en IA privée et fine-tunée — RAG local, fine-tuning, et un serveur MCP sur le corpus | [`compagnonsdudev/spectrallm`](https://hub.docker.com/r/compagnonsdudev/spectrallm) | AGPL-3.0-or-later |
| [Argos Supervisor](https://github.com/devdownin/Kex-anHarness) | Un agent IA gouverné qui agit par des outils MCP — supervision, validations humaines, piste d'audit | [`compagnonsdudev/kex-agent-ai`](https://hub.docker.com/r/compagnonsdudev/kex-agent-ai) | GPL-3.0-or-later |

Comment ils s'emboîtent : Argos Supervisor lit Kafka par le serveur MCP d'Argos Explorer et cherche dans les documents par celui d'Argos RAG ; Argos Explorer peut prendre Argos RAG comme fournisseur de LLM privé.

**Les trois ensemble**, depuis les images publiées — rien n'est construit :

```bash
git clone https://github.com/devdownin/Kafkaexplorer.git && cd Kafkaexplorer
docker compose -f compose/spectra-hub.yml -f compose/spectra-hub.mcp.yml \
  -f compose/ecosystem.yml up -d
```

Les ports, un seul plan pour les trois : **8080** Argos Explorer · **8081** Argos Supervisor · **8088** / **8089** interface / API Argos RAG · **9092** Kafka. La stack propre d'Argos RAG garde 80 / 8080 quand elle tourne seule ; `SPECTRA_UI_PORT=8088 SPECTRA_API_PORT=8089` la place à côté des deux autres.
<!-- ecosystem:end -->

## 🤝 Contribuer

Les contributions sont bienvenues — le code est volontairement très commenté pour servir aussi de ressource d'apprentissage sur l'intégration Flink SQL + Spring Boot.

Lancez **`mvn verify`** avant d'ouvrir une pull request : c'est la porte complète — tests Java, ESLint et Vitest — et c'est exactement ce que fait la CI. `mvn test` est la boucle rapide côté back et ne lance *pas* les vérifications du front.

- Lisez le **[guide de contribution](CONTRIBUTING.md)** pour démarrer
- Restez bienveillants : **[Code de conduite](CODE_OF_CONDUCT.md)**
- Besoin d'aide ou une question ? **[Support](SUPPORT.md)**
- Ce qui change d'une version à l'autre : **[Changelog](CHANGELOG.md)**
- Une faille de sécurité ? Suivez la **[politique de sécurité](SECURITY.md)**

## 📄 Licence

[AGPL v3](LICENSE) — libre d'utiliser, d'étudier, de partager et d'améliorer.

---

### Authentification MCP Enterprise (optionnelle)

`explorer.mcp.auth-mode=oauth2` fait de `/mcp` un serveur de ressources OAuth 2.1 configuré par un seul
bloc, `explorer.mcp.oauth.*` : les jetons JWT signés sont vérifiés (clés de `jwk-set-uri`, ou découvertes
depuis l'émetteur), ainsi que l'émetteur, l'expiration, l'audience RFC 8707 (la `resource-uri` par défaut)
et les scopes `mcp.read` / `mcp.admin` / `mcp.audit`, avec métadonnées RFC 9728 et challenges conformes ;
un fournisseur d'identité injoignable répond 503. Le mode OAuth reste en **lecture seule** (`readonly=false`
est refusé au démarrage), donc `kex_dlq_replay` reste sur le jeton statique ; MCP Tasks n'est pas disponible.
Depuis `explorer.mcp.oauth2.*` : ces clés fonctionnent encore mais sont dépréciées, et `resource-uri` est
désormais obligatoire.
Consultez la [documentation de l'authentification MCP Enterprise](docs/mcp-enterprise-auth.md).
