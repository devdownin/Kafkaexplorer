<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/brand/explorer-dark.svg">
  <img src="docs/img/brand/explorer.svg" alt="Argos Explorer" width="96">
</picture>

# ARGOS Explorer (`AS-EXP`)

### Explore. Investigate. Understand.

**Voyez votre Kafka. Interrogez-le comme une base de données. Tracez chaque message. Auditez-le avec l'IA.**

[![CI](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml/badge.svg)](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml)
[![Licence : AGPL v3](https://img.shields.io/badge/License-AGPL_v3-008BF8.svg)](LICENSE)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/devdownin/Kafkaexplorer/badge)](https://scorecard.dev/viewer/?uri=github.com/devdownin/Kafkaexplorer)
[![Docker Hub](https://img.shields.io/docker/pulls/compagnonsdudev/kafkaexplorer?logo=docker&logoColor=white&label=docker%20pulls)](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer)
[![GHCR](https://img.shields.io/badge/ghcr.io-kafkaexplorer-2496ED?logo=github&logoColor=white)](https://github.com/devdownin/Kafkaexplorer/pkgs/container/kafkaexplorer)
[![Java 21](https://img.shields.io/badge/Java-21-orange)](pom.xml)
[![Kafka 4.4](https://img.shields.io/badge/Kafka-4.4_KRaft-231F20?logo=apachekafka)](https://kafka.apache.org/)
[![Flink 2.4](https://img.shields.io/badge/Flink-2.4-E6526F?logo=apacheflink&logoColor=white)](https://flink.apache.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Site web](https://devdownin.github.io/Kafkaexplorer/) · [Présentation](#présentation-produit) · [Capacités clés](#capacités-clés) · [Écosystème ARGOS](#écosystème-argos) · [Captures](#captures--démonstrations) · [Démarrage rapide](#démarrage-rapide) · [Feuille de route](#feuille-de-route) · [Documentation](#documentation) · [English](README.md)

</div>

---

> **Argos Explorer** (code `AS-EXP`) est le nom produit de **Kafka SQL Explorer** au sein de la [suite ARGOS](#écosystème-argos). Seul le nom affiché change : le dépôt `Kafkaexplorer`, les images `compagnonsdudev/kafkaexplorer` et `ghcr.io/devdownin/kafkaexplorer`, ainsi que tous les paramètres `explorer.*` conservent leurs identifiants techniques.

---

## Présentation produit

**ARGOS Explorer (`AS-EXP`)** est l'application d'**exploration, d'investigation et d'observation opérationnelle** de la suite **ARGOS**. Elle transforme n'importe quel cluster Apache Kafka en un système que les équipes d'ingénierie, d'architecture et SRE peuvent **voir, interroger en Flink SQL, tracer de topic en topic, modéliser, prévoir et exposer en sécurité aux agents IA** — avec un seul JAR, une seule URL et zéro installation côté cluster.

Conçu pour les data engineers, architectes, SRE et toute personne qui s'est déjà demandé *« qu'est-ce qui circule réellement dans ce topic, et où cette commande s'est-elle bloquée ? »*, Argos Explorer associe **observation déterministe Kafka & Flink SQL** et **serveur MCP durci en lecture seule par défaut**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dashboard-dark.png">
  <img src="docs/img/dashboard.png" alt="Tableau de bord Argos Explorer : inventaire des topics, volumes, états et filtres rapides" width="100%">
</picture>

---

## Le défi

Les plateformes événementielles reposant sur Apache Kafka portent des flux métier critiques — pourtant le diagnostic quotidien reste laborieux :

- **Angles morts sur des dizaines ou centaines de topics.** Les consommateurs en ligne de commande obligent à lire partition par partition sans SQL ni corrélation inter-topics.
- **Schémas mouvants et files de rebut silencieuses.** Les formats JSON ou XML dérivent, les topics `.DLQ`/`.DLT` se remplissent sans que l'on connaisse le taux d'échec par rapport au topic source.
- **Latence bout-en-bout et retard consommateur opaques.** Suivre une clé métier de `orders.received` à `payments.confirmed` à travers partitions, reprises et rééquilibrages demande des scripts jetables.
- **Un accès IA non borné est trop risqué.** Les équipes veulent l'aide d'agents IA pour diagnostiquer Kafka, mais ne peuvent exposer ni identifiants, ni données PII brutes, ni écritures non contrôlées.

---

## Vision produit

**Philosophie ARGOS : Comprendre les systèmes. Anticiper les incidents. Maîtriser la complexité.**

ARGOS Explorer repose sur **l'honnêteté épistémique et l'investigation sans friction** :

- **Zéro empreinte côté cluster :** connectez-vous à tout cluster Kafka 2.1+ ou Kafka 4.4 KRaft sans déployer d'agent, de connecteur ni de plugin broker.
- **Mesures honnêtes en permanence :** chaque recherche, requête SQL, trace et outil MCP indique exactement la couverture parcourue (`Coverage` / `Measured<T>`). Une mesure absente ne devient jamais `0`, et une relation inférée est toujours notée (`HIGH`, `MEDIUM`, `LOW`) preuves à l'appui.
- **Lecture seule par construction pour l'IA :** le serveur MCP embarqué est désactivé par défaut, lecture seule par défaut, nettoyé par DLP, limité en débit et journalisé en ajout seul — offrant à **Argos Supervisor** et aux assistants IA des yeux fiables sur Kafka.

---

## Capacités clés

### Exploration, requêtage & lignage
- **Click-to-Query & Flink SQL 2.4 embarqué :** infère automatiquement les schémas JSON, XML (UDF XPath `XmlExtract` durcie anti-XXE) et Avro (via Confluent Schema Registry) ; interrogez les topics directement par leur nom cluster (`SELECT * FROM "demo.orders.1.received"`), cliquez un champ dans l'aperçu pour générer la requête SQL, ou basculez en mode Kafka Direct borné avec couverture explicite.
- **Topic Explorer, Hiérarchie & Comparaison :** recherche plein topic avec couverture exacte, regroupement par conventions de nommage (`.`, `-`, `_`) dans Topic Hierarchy, comparaison côte à côte de deux topics avec filtres temporels synchronisés et consultation lecture seule du Schema Registry.
- **Lignage visuel :** graphe SVG interactif des topics aux tables Flink et requêtes actives, résolu par le parseur Flink avec indication honnête de repli lexical.

### Investigation, topologie & visualisation spatiale
- **Stream Flow (traçage de flux) :** suit une clé métier (ciblée par partition via murmur2), un en-tête, JSONPath, XPath ou regex à travers tous les topics, calcule la latence par saut, repère goulots et dérives d'horloge, compare deux clés et exporte en CSV/JSON.
- **Inférence du modèle de données :** déduit des diagrammes ER patte-d'oie jusqu'à 100 topics, note chaque clé étrangère (`HIGH`/`MEDIUM`/`LOW`) avec ses preuves, signale les clés non résolues, génère des `JOIN` SQL sûrs et exporte en SVG/PNG/Mermaid.
- **Kafka Strata 3D & Topographie :** cockpit spatial WebGL2 côté navigateur (jusqu'à 48 topics, 12 anneaux de production sur 30 min, enquête guidée en 4 étapes, satellites de lag consommateur, repli clavier complet) et vue **Topographie** (`/topography`) en SSE temps réel mettant en évidence lag, points chauds DLQ/ISR/rebalance, rejeu temporel et mode mur d'écran.
- **Supervision Dead Letter, Audit cluster & Kafka 4 natif :** courbes d'arrivées et ratio d'échec source des `.DLQ`/`.DLT` avec verdicts (*quiet*, *retrying*, *receiving*, *surging*), audit asynchrone (messages poisons, doublons, pertes fonctionnelles) et vues natives quorum KRaft, KIP-848 et KIP-932.

### Métriques, prévisions & prêt pour l'IA
- **Métriques Prometheus & réconciliation gérée :** transforme requêtes SQL ou modèles intégrés (`TOPIC_COUNT_DELTA`, `TOPIC_TRANSIT_LATENCY`, `CONSUMER_TIME_LAG`) en séries `/actuator/prometheus`, suggère des KPI contextuels sans inventer de seuils, et reçoit les métriques gérées d'**Argos Supervisor** (`POST /api/mcp/metrics/reconcile`).
- **Prévisions TimesFM 2.5 (opt-in) :** prévision temporelle sur CPU seul (128–512 points de contexte, horizon 60 pas, quantiles Q10/Q50/Q90, `SHADOW` → `ACTIVE` validé par opérateur, évaluation sur 4 références, détection de dérive et jauges Prometheus `explorer_forecast_threshold_eta_seconds`).
- **Process Mining & 8 fournisseurs LLM :** DFG, variantes et latences déterministes sans LLM, plus analyse IA optionnelle et assistant SQL & Métriques local validé par `EXPLAIN` à blanc (`OpenRouter`, `Anthropic`, `OpenAI`, `Google Gemini`, `Mistral AI`, `llama.cpp` local, `OpenAI-compatible` et **Argos RAG**).
- **Serveur MCP entreprise (42 outils, 6 prompts, 5 ressources/modèles, 7 Agent Skills) :** parle MCP `2025-11-25` et `2026-07-28` sans état (`SEP-2640`), avec gardes KIP-1318, filtrage DLP des secrets/PII, TLS obligatoire, audit ajout seul (`internal.mcp.audit`), console MCP et mode **OAuth 2.1 JWT** (`explorer.mcp.auth-mode=oauth2`).

---

## Cas d'usage

- **Triage d'incident en direct sur un cluster Kafka de production** — Suivre un identifiant de commande bloqué avec **Stream Flow**, vérifier le taux d'échec `.DLQ`, observer le rattrapage consommateur et localiser les points chauds dans **Topographie**.
- **Découverte de données en libre-service sans écrire de DDL** — Parcourir n'importe quel topic JSON, XML ou Avro, inférer les relations ER dans **Data Model** et exécuter du Flink SQL ad hoc depuis le navigateur.
- **Anticiper les dépassements de SLA avant les alertes** — Exporter des métriques de lag ou débit vers Prometheus, activer le sidecar **TimesFM 2.5** en mode `SHADOW`, valider la qualité face aux 4 références puis promouvoir en `ACTIVE` pour obtenir les ETA de seuil.
- **Donner aux agents IA une visibilité sûre et auditée sur Kafka** — Activer `/mcp` en lecture seule (jeton statique ou Keycloak OAuth 2.1) afin qu'**Argos Supervisor**, Claude ou Gemini diagnostiquent les incidents avec lectures bornées, masquage DLP et zéro risque d'écriture accidentelle.

---

## Pourquoi ARGOS

ARGOS Explorer ne remplace ni les **brokers Kafka**, ni **Prometheus**, ni **Grafana**, ni les **clusters Flink de streaming**. Il comble le fossé entre brokers bruts, investigation SQL ad hoc et supervision assistée par IA :

- **Une console opérationnelle sans installation côté cluster :** inspectez, interrogez, tracez, modélisez et exportez des métriques Prometheus depuis un seul JAR ou conteneur.
- **Conçu pour la boucle conception-exécution ARGOS :** sert la réalité du cluster en lecture seule à **Argos Supervisor** et héberge les métriques gérées issues des contrats **Argos Architect**.

### Périmètre — Ce que fait et ne fait pas ARGOS Explorer (`AS-EXP`)

| ARGOS Explorer (`AS-EXP`) **fait** | ARGOS Explorer (`AS-EXP`) **ne fait pas** |
|---|---|
| Observer les clusters Kafka, exécuter Flink SQL lecture/DDL (`SELECT`/`EXPLAIN`/`SHOW`/`DESCRIBE`/`CREATE TABLE`), tracer les flux, inférer les modèles et prévoir les métriques | Exposer la soumission HTTP de jobs Flink continus `INSERT INTO` (volontairement non exposée — voir `INSERT-SCOPE.md`) |
| Exposer des métriques Prometheus sur `/actuator/prometheus` et héberger les métriques gérées réconciliées par Argos Supervisor | Remplacer le stockage Prometheus, le routage Alertmanager ou la normalisation multi-sources d'alertes (rôle d'**Argos Supervisor / AMIS**) |
| Servir un serveur MCP durci lecture seule par défaut (`41` outils lecture + `1` outil d'écriture gouverné opt-in `kex_dlq_replay`) | Fournir d'authentification intégrée sur l'interface web ou l'API REST hors MCP (garder lié au loopback ou derrière un reverse proxy authentifiant — voir `SECURITY.md`) |
| Proposer Process Mining et assistant SQL sur 8 fournisseurs LLM (dont Argos RAG) | Réaliser l'audit statique de code source ou le traçage distribué OpenTelemetry (rôle d'**Argos Architect** ; pas de tracing OTel dans Explorer) |

---

## Écosystème ARGOS

Argos Explorer est l'une des **six** applications de la [suite ARGOS](https://devdownin.github.io/Argos/), conçue pour vérifier que ce qui tourne en production correspond à ce que l'architecture avait prévu. Chaque application fonctionne aussi de manière autonome.

| Application | Code | Rôle dans la suite | Liens |
|---|---|---|---|
| **Argos Portal** | `AS-PTL` | **Point d'entrée.** Présente la suite, héberge le socle UI et les contrats canoniques, et démarre la pile Compose | [Site](https://devdownin.github.io/Argos/) · [Dépôt](https://github.com/devdownin/Argos) |
| **Argos Architect** | `AS-ARC` | **Conception.** Documente et audite l'architecture depuis le code et exporte les manifestes de supervision signés | [Site](https://devdownin.github.io/myarchitect/) · [Dépôt](https://github.com/devdownin/myarchitect) |
| **Argos Explorer** *(ce dépôt)* | `AS-EXP` | **Observation.** Explore Kafka en Flink SQL, trace les flux, prévoit les métriques et sert un MCP lecture seule | [Site](https://devdownin.github.io/Kafkaexplorer/) · [Dépôt](https://github.com/devdownin/Kafkaexplorer) |
| **Argos Supervisor** | `AS-SUP` | **Supervision.** Agent IA gouverné par des humains, moteur d'enquêtes, réconciliation des manifestes et intégration **AMIS** | [Site](https://devdownin.github.io/Kex-anHarness/) · [Dépôt](https://github.com/devdownin/Kex-anHarness) |
| **Argos RAG** | `AS-RAG` | **Connaissance.** RAG documentaire local cité, fine-tuning QLoRA/DPO, passerelle OpenAI gouvernée et MCP lecture seule | [Site](https://devdownin.github.io/SpectraLLM/) · [Dépôt](https://github.com/devdownin/SpectraLLM) |
| **Argos Pocket** | `AS-PKT` | **Cockpit mobile SRE.** Client natif Android 15+ pour Argos Supervisor (REST & A2A v1.0) | [Site](https://devdownin.github.io/kex-pocket/) · [Dépôt](https://github.com/devdownin/kex-pocket) |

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

---

## Vue d'architecture

```mermaid
flowchart LR
    Kafka["Apache Kafka 2.1+ / 4.4 KRaft<br/>&amp; Schema Registry (optionnel)"] <--> EXP["Argos Explorer (AS-EXP)<br/>Spring Boot 4.2 · Flink 2.4 embarqué<br/>React 19 · Three.js · :8080"]
    EXP -- "Journal &amp; prévisions optionnels" --> TFM["Sidecar TimesFM 2.5 +<br/>PostgreSQL (opt-in)"]
    EXP -- "LLM optionnel / Process Mining" --> LLM["8 fournisseurs LLM ou<br/>Argos RAG (AS-RAG)"]
    EXP -- "/actuator/prometheus" --> Prom["Prometheus"]
    EXP -- "MCP lecture seule (/mcp)<br/>41 outils lecture · 7 Skills · DLP" --> SUP["Argos Supervisor (AS-SUP)<br/>Enquêtes &amp; AMIS"]
    SUP -- "POST /api/mcp/metrics/reconcile<br/>(propositions approuvées)" --> EXP
    IdP["Keycloak / IdP OAuth 2.1<br/>(opt-in auth-mode=oauth2)"] -. "Validation JWT / JWKS" .- EXP
```

---

## Captures & démonstrations

Les 12 écrans de l'application s'adaptent automatiquement aux thèmes clair et sombre.

<details open>
<summary><strong>Exploration &amp; requêtage — Topic Explorer, SQL Editor, Stream Flow, Data Model</strong></summary>

**Topic Explorer** — recherche plein topic avec couverture explicite et lag par groupe consommateur.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/topic-explorer-dark.png">
  <img src="docs/img/topic-explorer.png" alt="Topic Explorer" width="100%">
</picture>

**SQL Editor** — éditeur Monaco, complétion scopée, Flink SQL 2.4 embarqué et moteur affiché sur le résultat.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/sql-editor-dark.png">
  <img src="docs/img/sql-editor.png" alt="SQL Editor" width="100%">
</picture>

**Stream Flow** — trace d'une clé métier à travers les topics avec latence par saut et tableau de preuves.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/stream-flow-dark.png">
  <img src="docs/img/stream-flow.png" alt="Stream Flow" width="100%">
</picture>

**Data Model** — diagramme ER patte-d'oie déduit des topics avec notes de confiance et `JOIN` SQL sûrs.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/data-model-dark.png">
  <img src="docs/img/data-model.png" alt="Data Model" width="100%">
</picture>

</details>

<details>
<summary><strong>Cockpit spatial, supervision &amp; prévisions — Strata 3D, Topographie, Dead Letter, Audit, Cluster, Métriques &amp; Prévisions</strong></summary>

**Kafka Strata 3D** — strates 3D WebGL2, anneaux de production, lignage et satellites de lag consommateur.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/strata-dark.png">
  <img src="docs/img/strata.png" alt="Kafka Strata 3D" width="100%">
</picture>

**Topographie** — crêtes temps réel de débit et de lag avec points chauds DLQ/ISR et rejeu temporel.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/topography-dark.png">
  <img src="docs/img/topography.png" alt="Topographie" width="100%">
</picture>

**Dead Letter &amp; Retry** — courbes d'arrivées, part d'échec par rapport au topic source et verdicts.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dead-letter-dark.png">
  <img src="docs/img/dead-letter.png" alt="Dead Letter" width="100%">
</picture>

**Audit du cluster** — messages poisons, doublons, pertes fonctionnelles et score de santé.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/audit-dark.png">
  <img src="docs/img/audit.png" alt="Audit du cluster" width="100%">
</picture>

**Cluster &amp; Kafka 4 KRaft** — leader quorum, époque, retard réplique, groupes KIP-848 et KIP-932.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/cluster-dark.png">
  <img src="docs/img/cluster.png" alt="Cluster KRaft" width="100%">
</picture>

**Métriques** — métriques Prometheus pilotées par SQL ou modèles avec suggestions de KPI contextuels.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/metrics-dark.png">
  <img src="docs/img/metrics.png" alt="Métriques" width="100%">
</picture>

**Prévisions de métriques (TimesFM 2.5)** — horizons Q10/Q50/Q90, évaluation 4 références et ETA de seuil.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/metrics-forecast-dark.png">
  <img src="docs/img/metrics-forecast.png" alt="Prévisions de métriques" width="100%">
</picture>

</details>

---

## Démarrage rapide

### Essayer avec le bac à sable intégré (79 topics)

```bash
git clone https://github.com/devdownin/Kafkaexplorer.git && cd Kafkaexplorer
docker compose up -d
```

Ouvrez **`http://localhost:8080`** — `setup-demo.sh` injecte automatiquement 79 topics réalistes (81 avec Schema Registry) sur un broker Kafka `4.4.0` KRaft embarqué.

### Pointer vers votre propre cluster Kafka (image publiée)

```bash
docker run -d --name argos-explorer -p 127.0.0.1:8080:8080 \
  -e KAFKA_BOOTSTRAP_SERVERS=votre-broker:9092 \
  ghcr.io/devdownin/kafkaexplorer:latest
```

### Piles de démonstration en une commande

```bash
# Menu interactif guidé (Linux/macOS ; Windows : demo-menu.cmd / demo-menu.ps1)
./demo-menu.sh

# Bac à sable complet + MCP + Process Mining + LLM local optionnel
./demo.sh

# Démo prévisions TimesFM 2.5 depuis les images publiées (sans build local)
./demo-forecast.sh
```

<details>
<summary><strong>Build depuis les sources &amp; hot-reload développeur</strong></summary>

```bash
# Build Maven complet + tests (Java 21+, frontend compilé automatiquement via frontend-maven-plugin)
./mvnw test

# Hot-reload de développement (backend + frontend Vite)
docker compose -f docker-compose.yml -f compose/dev.yml up
```

</details>

---

## Configuration & intégration

### Surcouches Docker composables

- `compose/schema-registry.yml` — Confluent Schema Registry + topics de démo Avro.
- `compose/mcp.yml` — active `/mcp` (lecture seule par défaut, `ops.deployments` peuplé).
- `compose/timesfm.yml` — journal PostgreSQL + sidecar de prévision TimesFM 2.5 CPU (`ghcr.io/devdownin/kex-forecast`).
- `compose/llama-cpp.yml` — LLM local `qwen3.5-4b` + assistant SQL & Métriques (`explorer.assistant.enabled=true`).
- `compose/spectra-hub.yml` — branche **Argos RAG** (`SpectraLLM`) comme fournisseur LLM privé (`CLAUDE_PROVIDER=SPECTRA`).

### Authentification MCP entreprise (opt-in)

Par défaut, `/mcp` authentifie les appelants par jeton Bearer statique (`EXPLORER_MCP_AUTH_TOKEN`). Pour la production et Keycloak OIDC, activez le mode resource-server OAuth 2.1 JWT :

- Définissez `explorer.mcp.auth-mode=oauth2` et configurez `explorer.mcp.oauth.*` (JWKS ou découverte OIDC, audience RFC 8707 `aud`, RFC 9728 `/.well-known/oauth-protected-resource`, scopes `mcp.read` / `mcp.admin` / `mcp.audit` et scopes par outil).
- Le mode OAuth 2.1 impose `explorer.mcp.readonly=true` au démarrage et répond HTTP `503` si l'IdP est injoignable. Voir [`docs/mcp-enterprise-auth.md`](docs/mcp-enterprise-auth.md).

### Réconciliation des métriques gérées (suite ARGOS)

Lorsque `explorer.mcp.enabled=true` et `explorer.mcp.metric-reconciliation=true`, `POST /api/mcp/metrics/reconcile` permet à **Argos Supervisor** de créer/mettre à jour/retirer de manière idempotente des métriques gérées par modèles sous `X-Command-Id` (SQL brut refusé ; rétention 30 jours avant suppression). Voir [`SUPERVISION-METRICS-SCOPE.md`](SUPERVISION-METRICS-SCOPE.md).

---

## Socle technique

| Couche | Technologies vérifiées (`pom.xml` & `src/main/webapp/package.json`) |
|---|---|
| **Backend** | Java `21` (runtime Docker `eclipse-temurin:25-jre-alpine`), Spring Boot `4.2.1`, Spring AI `2.1.1` (MCP Server WebMVC), Caffeine, Micrometer Prometheus, Spring Security OAuth2 JOSE |
| **Streaming & Kafka** | Apache Flink `2.4.0` (MiniCluster embarqué, `flink-connector-kafka` `5.0.0-2.2`), `kafka-clients` `4.4.0` (KRaft, KIP-848, KIP-932), `io.confluent` Schema Registry `8.3.1`, Avro `1.12.2` |
| **Frontend** | React `19.3`, TypeScript, Vite `8.4`, Tailwind CSS `4.3`, Monaco Editor `0.58`, Three.js `0.187` (Strata 3D), Recharts `3.11`, Mermaid `13` |
| **IA & prévisions** | `anthropic-java` `3.25.0` + OpenRouter / OpenAI / Gemini / Mistral / `llama.cpp` / SpectraLLM ; sidecar TimesFM 2.5 CPU optionnel + journal PostgreSQL |

---

## Feuille de route

| Statut | Capacité |
|---|---|
| **Implémenté** | Observation Kafka 4.4 KRaft / KIP-848 / KIP-932, Topic Hierarchy, Click-to-Query, Flink SQL 2.4 embarqué, lignage visuel, Stream Flow (trace & comparaison), inférence Data Model, Kafka Strata 3D (Lots A–E), Topographie (`/topography`), supervision Dead Letter, audit cluster, Schema Registry Explorer |
| **Implémenté** | Métriques Prometheus & KPI contextuels, prévisions TimesFM 2.5 (`SHADOW` → `ACTIVE`, 4 références, dérive), Process Mining (déterministe + 8 fournisseurs LLM), assistant SQL & Métriques local opt-in, serveur MCP (42 outils dont 7 prévision, 6 prompts, 5 ressources/modèles, 7 Agent Skills, DLP, gardes KIP-1318, OAuth 2.1 JWT), réconciliation de métriques gérées (`POST /api/mcp/metrics/reconcile`) |
| **En cours** | Transitions automatiques `UNAVAILABLE` / `SOURCE_LOST` des métriques gérées et indicateur UI `managedBy` ; benchmarks CPU/RSS TimesFM v3 à contexte variable |
| **Planifié** | Cycle de vie MCP Tasks (*create*, *get*, *result*, *cancel*) avec stockage persistant borné (`docs/mcp-enterprise.md`) |
| **À l'étude** | Soumission HTTP de jobs continus `INSERT INTO` Flink (volontairement non exposée — `INSERT-SCOPE.md`) ; politiques d'écriture OAuth 2.1 par identité ; alias de noms d'outils KIP-1318 |

---

## Documentation

| Guide | Sujet |
|---|---|
| [`docs/FEATURES.md`](docs/FEATURES.md) | Tour complet des fonctionnalités sur les 12 écrans |
| [`docs/STRATA-3D.md`](docs/STRATA-3D.md) | Cockpit spatial Kafka Strata 3D & accessibilité clavier |
| [`docs/QUERY-EXAMPLES.md`](docs/QUERY-EXAMPLES.md) · [`docs/SCHEMA-REGISTRY.md`](docs/SCHEMA-REGISTRY.md) · [`docs/TOPIC-HIERARCHY.md`](docs/TOPIC-HIERARCHY.md) | Recettes Flink SQL, Avro/Schema Registry & Topic Hierarchy |
| [`docs/architecture.md`](docs/architecture.md) | Diagrammes d'architecture C4 & conception interne |
| [`docs/forecasts.md`](docs/forecasts.md) · [`docs/metrics-demo-scenarios.md`](docs/metrics-demo-scenarios.md) | Prévisions TimesFM 2.5 & scénarios de métriques |
| [`docs/LLM-PROVIDERS.md`](docs/LLM-PROVIDERS.md) · [`docs/LLM_OPEN_SOURCE_GUIDE.md`](docs/LLM_OPEN_SOURCE_GUIDE.md) | Configuration des 8 fournisseurs LLM & modèles open source locaux |
| [`docs/mcp-skills.md`](docs/mcp-skills.md) · [`docs/mcp-enterprise.md`](docs/mcp-enterprise.md) · [`docs/mcp-enterprise-auth.md`](docs/mcp-enterprise-auth.md) | Serveur MCP, Agent Skills, contrôles entreprise & OAuth 2.1 |
| [`docs/DOCKERHUB.md`](docs/DOCKERHUB.md) · [`docs/DOCKERHUB-OPERATIONS.md`](docs/DOCKERHUB-OPERATIONS.md) | Exploitation des images conteneur & durcissement production |
| [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) | Périmètre de sécurité & historique des versions |

---

## Contribuer

Les contributions sont bienvenues — voir [`CONTRIBUTING.md`](CONTRIBUTING.md) et [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Avant d'ouvrir une Pull Request, exécutez la suite de tests et les vérifications de documentation (`python3 docs/check-readme-parity.py`, `python3 docs/check-links.py`, `python3 docs/check-config-table.py`, `python3 docs/check-doc-paths.py`, `python3 docs/check-ecosystem.py`).

---

## Licence & statut du projet

- **Statut :** Développement open source actif (dernière version publiée `v2.33.1`). Images multi-architectures (`linux/amd64`, `linux/arm64`) sur Docker Hub et GHCR.
- **Licence :** **GNU Affero General Public License v3.0 ou ultérieure** (`AGPL-3.0-or-later`) — voir [`LICENSE`](LICENSE). Les licences des modèles tiers du sidecar TimesFM optionnel sont détaillées dans [`services/timesfm/licenses/NOTICE.md`](services/timesfm/licenses/NOTICE.md).
