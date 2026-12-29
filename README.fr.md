<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/brand/explorer-dark.svg">
  <img src="docs/img/brand/explorer.svg" alt="Argos Explorer" width="96">
</picture>

# Argos Explorer

### Explore. Investigate. Understand.

**Voyez votre Kafka. Interrogez-le comme une base de données. Suivez un message de bout en bout.**

[![CI](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml/badge.svg)](https://github.com/devdownin/Kafkaexplorer/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-008BF8.svg)](LICENSE)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/devdownin/Kafkaexplorer/badge)](https://scorecard.dev/viewer/?uri=github.com/devdownin/Kafkaexplorer)
[![Docker Hub](https://img.shields.io/docker/pulls/compagnonsdudev/kafkaexplorer?logo=docker&logoColor=white&label=docker%20pulls)](https://hub.docker.com/r/compagnonsdudev/kafkaexplorer)
[![GHCR](https://img.shields.io/badge/ghcr.io-kafkaexplorer-2496ED?logo=github&logoColor=white)](https://github.com/devdownin/Kafkaexplorer/pkgs/container/kafkaexplorer)
[![Java 21](https://img.shields.io/badge/Java-21-orange)](pom.xml)
[![Kafka 4.4](https://img.shields.io/badge/Kafka-4.4_KRaft-231F20?logo=apachekafka)](https://kafka.apache.org/)
[![Flink 2.4](https://img.shields.io/badge/Flink-2.4-E6526F?logo=apacheflink&logoColor=white)](https://flink.apache.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Site](https://devdownin.github.io/Kafkaexplorer/) · [Démarrage rapide](#démarrage-rapide) · [Visite guidée](#visite-guidée) · [Pour les agents IA](#kafka-pour-vos-agents-ia) · [Sous le capot](#sous-le-capot) · [Documentation](#documentation) · [English](README.md)

</div>

---

*Qu'est-ce qui circule réellement dans ce topic ? Où cette commande s'est-elle bloquée ? Qui prend du retard, et depuis quand ?*

Argos Explorer répond à ces questions depuis un navigateur. Reliez-le à un cluster Kafka et les topics deviennent des tables : vous y cherchez, vous les interrogez en Flink SQL, vous suivez une clé de l'un à l'autre et vous surveillez leurs files de rebut. Un conteneur, une URL, rien à installer sur les brokers.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dashboard-dark.png">
  <img src="docs/img/dashboard.png" alt="Tableau de bord Argos Explorer : inventaire des topics, volumes, états et filtres rapides" width="100%">
</picture>

## Démarrage rapide

Pour l'essayer sur un bac à sable de 79 topics réalistes, broker compris :

```bash
git clone https://github.com/devdownin/Kafkaexplorer.git && cd Kafkaexplorer
docker compose up -d
```

Ou reliez l'image publiée à un cluster existant :

```bash
docker run -d --name argos-explorer -p 127.0.0.1:8080:8080 \
  -e KAFKA_BOOTSTRAP_SERVERS=your-broker:9092 \
  ghcr.io/devdownin/kafkaexplorer:latest
```

Ouvrez ensuite **`http://localhost:8080`**. L'interface web n'a pas d'authentification propre : gardez-la sur l'adresse locale ou derrière un proxy qui authentifie ([`SECURITY.md`](SECURITY.md)).

## Ce que vous pouvez demander à votre cluster

| Votre question | Où regarder | Ce que vous obtenez |
|---|---|---|
| Que contient ce topic ? | **Topic Explorer** | Recherche par texte, regex, champ, clé ou en-tête, avec la part du topic réellement parcourue |
| Quelles commandes de plus de 500 € ont échoué hier ? | **SQL Editor** | Flink SQL sur les topics JSON, XML et Avro, avec des schémas inférés pour vous |
| Où la commande `ORD-1042` s'est-elle arrêtée ? | **Stream Flow** | Le parcours de la clé entre topics, la latence de chaque saut et les messages qui le prouvent |
| Comment ces topics sont-ils liés ? | **Data Model** et **Lineage** | Un diagramme d'entités aux liens notés par confiance, et le graphe de vos requêtes |
| Qu'est-ce qui échoue, et à quel point ? | **Dead Letter** et **Cluster Audit** | Part d'échec par topic source, messages poisons, doublons, pertes entre étapes |
| Qui prend du retard en ce moment ? | **Topography** et **Strata 3D** | Le retard des consommateurs dessiné en relief, en direct, avec rejeu |
| Quand ce seuil sera-t-il franchi ? | **Metrics** | Des séries Prometheus issues de SQL ou de modèles, avec une prévision facultative et son intervalle |
| À quoi ressemble le vrai processus ? | **Process Mining** | Chemins, variantes et latences comptés sans aucun modèle, plus une analyse IA facultative |

## Visite guidée

**Interroger sans écrire de DDL.** Cliquez sur un champ dans un aperçu et le SQL s'écrit. Les topics s'interrogent sous leur propre nom, et chaque résultat dit quel moteur a répondu.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/sql-editor-dark.png">
  <img src="docs/img/sql-editor.png" alt="SQL Editor : Flink SQL avec complétion et moteur ayant répondu" width="100%">
</picture>

**Suivre une clé dans tout le cluster.** Chaque saut porte sa latence, le plus lent est signalé, et partition, offset et contenu permettent de vérifier le graphe au lieu de le croire.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/stream-flow-dark.png">
  <img src="docs/img/stream-flow.png" alt="Stream Flow : une clé suivie de topic en topic, avec la latence de chaque saut" width="100%">
</picture>

**Repérer ce qui prend du retard.** Une crête par topic : la hauteur est le débit, et la couleur n'apparaît que lorsque les consommateurs décrochent.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/topography-dark.png">
  <img src="docs/img/topography.png" alt="Topography : débit et retard en direct, une crête par topic" width="100%">
</picture>

<details>
<summary><strong>Autres écrans : topics, modèle de données, rebuts, audit, 3D, cluster, métriques et prévisions</strong></summary>

**Topic Explorer** — recherche dans tout le topic, couverture annoncée.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/topic-explorer-dark.png">
  <img src="docs/img/topic-explorer.png" alt="Topic Explorer" width="100%">
</picture>

**Data Model** — relations déduites entre topics, chacune avec ses preuves.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/data-model-dark.png">
  <img src="docs/img/data-model.png" alt="Data Model" width="100%">
</picture>

**Dead Letter** — ce qui est arrivé dans chaque file de rebut, et la part de sa source que cela représente.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dead-letter-dark.png">
  <img src="docs/img/dead-letter.png" alt="Supervision des files de rebut" width="100%">
</picture>

**Cluster Audit** — messages poisons, clés en double, pertes et latences, avec un niveau de gravité.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/audit-dark.png">
  <img src="docs/img/audit.png" alt="Audit du cluster" width="100%">
</picture>

**Strata 3D** — topics, anneaux d'activité et retard dans une scène WebGL, avec une enquête guidée.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/strata-dark.png">
  <img src="docs/img/strata.png" alt="Kafka Strata 3D" width="100%">
</picture>

**Cluster** — quorum KRaft, groupes de consommateurs et share groups de Kafka 4.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/cluster-dark.png">
  <img src="docs/img/cluster.png" alt="Vue cluster sur Kafka 4 KRaft" width="100%">
</picture>

**Metrics** — séries Prometheus issues de SQL ou de modèles.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/metrics-dark.png">
  <img src="docs/img/metrics.png" alt="Metrics" width="100%">
</picture>

**Prévision** — la courbe, son intervalle à 80 % et le seuil auquel elle est comparée.
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/metrics-forecast-dark.png">
  <img src="docs/img/metrics-forecast.png" alt="Prévision de métrique avec TimesFM 2.5" width="100%">
</picture>

</details>

La visite complète est dans [`docs/FEATURES.md`](docs/FEATURES.md).

## Des réponses vérifiables

Pendant un incident, un outil Kafka qui devine est pire que pas d'outil. Trois règles valent sur chaque écran :

- **Chaque recherche dit jusqu'où elle a regardé.** Un résultat vide se lit « pas trouvé dans ce qui a été parcouru », jamais « n'existe pas ».
- **Une mesure absente n'est jamais zéro.** Elle s'affiche comme absente, avec la raison.
- **Un lien déduit porte sa note.** `HIGH`, `MEDIUM` ou `LOW`, avec les éléments qui la fondent.

## Kafka pour vos agents IA

Argos Explorer peut fournir la même analyse à un assistant IA par MCP : liste des topics, SQL, suivi de clé, retard, files de rebut, prévisions. Il s'adresse aux équipes qui veulent l'aide d'un agent sans lui confier un cluster.

- **Désactivé par défaut, en lecture seule une fois activé.** 41 outils lisent. Le seul qui écrit, le rejeu de rebuts, n'est même pas annoncé tant que la lecture seule n'est pas levée.
- **Encadré.** Jeton d'accès ou OAuth 2.1, TLS exigé, limites de débit, périmètre de topics, secrets et données personnelles masqués, journal d'audit en ajout seul.
- **Honnête avec le modèle aussi.** Chaque réponse nomme ce qui n'a pas été lu : une lecture partielle ne peut pas passer pour une absence.

Démarrez-le avec `docker compose -f docker-compose.yml -f compose/mcp.yml up -d`, puis lisez [`docs/mcp-skills.md`](docs/mcp-skills.md) et [`docs/mcp-enterprise-auth.md`](docs/mcp-enterprise-auth.md).

## Sous le capot

```mermaid
flowchart LR
    Kafka["Votre cluster Kafka<br/>2.1+ ou 4.x KRaft"] --> EXP
    SR["Schema Registry<br/>(facultatif)"] --> EXP
    subgraph EXP["Argos Explorer · un seul JAR · :8080"]
        direction TB
        UI["Interface React"] --- API["API Spring Boot"]
        API --- FLINK["Flink SQL embarqué<br/>et lecteur Kafka direct"]
        API --- MCP["Serveur MCP (désactivé par défaut)"]
    end
    EXP -- "/actuator/prometheus" --> PROM["Prometheus"]
    EXP -. "facultatif" .-> TFM["Prévisions TimesFM<br/>+ PostgreSQL"]
    EXP -. "facultatif" .-> LLM["LLM, hébergé ou local"]
    AGENT["Agent IA"] -- "MCP en lecture seule" --> EXP
```

| Couche | Technologies |
|---|---|
| **Backend** | Java 21, Spring Boot 4.2, Spring AI 2.1 (MCP), Micrometer |
| **Kafka et SQL** | Apache Flink 2.4 embarqué, `kafka-clients` 4.4, client Confluent Schema Registry, Avro |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS, Monaco Editor, Three.js |
| **Facultatif** | TimesFM 2.5 sur CPU, PostgreSQL, huit fournisseurs LLM dont un `llama.cpp` local |

**Ce qu'il laisse à d'autres.** Argos Explorer ne stocke pas de métriques et ne route pas d'alertes : il expose des séries, Prometheus et Alertmanager font le reste. Il n'exécute pas non plus de jobs `INSERT INTO` continus ; ce choix est expliqué dans [`INSERT-SCOPE.md`](INSERT-SCOPE.md).

## Configurer et étendre

| Pour ajouter | Utilisez |
|---|---|
| Avro et Schema Registry | `compose/schema-registry.yml` |
| Le serveur MCP | `compose/mcp.yml` |
| Les prévisions (PostgreSQL + TimesFM, CPU seul) | `compose/timesfm.yml` |
| Un modèle local et l'assistant SQL | `compose/llama-cpp.yml` |

Chaque fichier se superpose à `docker-compose.yml`. Pour choisir une démo complète dans un menu, lancez `./demo-menu.sh` (`demo-menu.cmd` sous Windows). Sécurité du broker, limites et réglages de production sont dans [`docs/DOCKERHUB-OPERATIONS.md`](docs/DOCKERHUB-OPERATIONS.md).

<details>
<summary><strong>Construire depuis les sources</strong></summary>

```bash
./mvnw verify                                  # tests Java, ESLint et Vitest : le contrôle complet
docker compose -f compose/dev.yml up -d        # rechargement à chaud : Kafka, backend, Vite
```

</details>

## Feuille de route

| Statut | Capacité |
|---|---|
| **Disponible** | Tout ce qui est décrit ci-dessus |
| **En cours** | Signaler comme indisponible une métrique gérée dont la source disparaît ; mesures sur la prochaine génération de TimesFM |
| **Planifié** | Tâches MCP pour les analyses longues, avec un stockage persistant borné ([`docs/mcp-enterprise.md`](docs/mcp-enterprise.md)) |
| **À l'étude** | Jobs Flink continus par HTTP ; politiques par utilisateur pour l'écriture MCP |

## Documentation

| Je veux… | À lire |
|---|---|
| Découvrir toutes les fonctions | [`docs/FEATURES.md`](docs/FEATURES.md) |
| Écrire des requêtes | [`docs/QUERY-EXAMPLES.md`](docs/QUERY-EXAMPLES.md) · [`docs/SCHEMA-REGISTRY.md`](docs/SCHEMA-REGISTRY.md) |
| Organiser et visualiser les topics | [`docs/TOPIC-HIERARCHY.md`](docs/TOPIC-HIERARCHY.md) · [`docs/STRATA-3D.md`](docs/STRATA-3D.md) |
| Prévoir une métrique | [`docs/forecasts.md`](docs/forecasts.md) · [`docs/metrics-demo-scenarios.md`](docs/metrics-demo-scenarios.md) |
| Choisir un modèle | [`docs/LLM-PROVIDERS.md`](docs/LLM-PROVIDERS.md) |
| Connecter un agent | [`docs/mcp-skills.md`](docs/mcp-skills.md) · [`docs/mcp-enterprise.md`](docs/mcp-enterprise.md) |
| Comprendre la conception | [`docs/architecture.md`](docs/architecture.md) |
| L'exploiter en production | [`docs/DOCKERHUB.md`](docs/DOCKERHUB.md) · [`SECURITY.md`](SECURITY.md) · [`CHANGELOG.md`](CHANGELOG.md) |

## Contribuer

Les contributions sont bienvenues : commencez par [`CONTRIBUTING.md`](CONTRIBUTING.md) et le [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), et lancez `./mvnw verify` avant d'ouvrir une pull request.

## Licence et statut

Développement actif, dernière version `v2.34.0`, images `linux/amd64` et `linux/arm64`. [GNU Affero General Public License v3.0 ou ultérieure](LICENSE). Argos Explorer s'appelait Kafka SQL Explorer : le dépôt, les images `kafkaexplorer` et les réglages `explorer.*` gardent ce nom.

---

Argos Explorer fonctionne seul. C'est aussi l'outil d'observation Kafka de la [suite ARGOS](https://github.com/devdownin/Argos), où Argos Supervisor lit le cluster par son serveur MCP.
