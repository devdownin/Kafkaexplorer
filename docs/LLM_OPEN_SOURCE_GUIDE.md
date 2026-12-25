# Configuration & Usage — Open Source LLM for Kafka Explorer

Ce guide explique comment configurer et exploiter des modèles d'IA **Open Source** et **légers** pour l'analyse de flux Kafka (Process Mining).

> **Ce n'est pas le défaut livré.** Depuis la bascule vers OpenRouter, une installation qui ne
> configure rien parle à une passerelle hébergée : les digests de messages quittent la machine.
> Ce guide décrit l'option qui garde tout chez vous, et c'est aussi celle qui demande le plus de
> soin — la fenêtre de contexte, en particulier, est le réglage que l'on rate en silence (voir le
> dépannage plus bas). Le tour d'horizon des fournisseurs, lui, est dans le
> [guide des fournisseurs LLM](LLM-PROVIDERS.md).

---

## 🏗️ Architecture d'Inférence Locale

Kafka Explorer communique avec vos modèles locaux via une API compatible OpenAI. Vous pouvez utiliser plusieurs moteurs d'inférence :

1.  **llama.cpp** (Recommandé) : `llama-server`, un seul binaire, tourne sur Windows/Mac/Linux, CPU ou GPU.
2.  **vLLM** : Idéal pour les serveurs Linux avec GPU.
3.  **LM Studio** : Interface graphique simple pour explorer les modèles GGUF.

### Exemple avec llama.cpp

1.  **Installez llama.cpp** : [github.com/ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp#quick-start)
    (`brew install llama.cpp`, `winget install llama.cpp`, ou une archive des releases).
2.  **Servez un modèle adapté** — un dépôt GGUF de Hugging Face, téléchargé au premier lancement.
    Pas sur le port par défaut de `llama-server`, 8080, qui est celui de l'application :
    ```bash
    llama-server -hf unsloth/gemma-4-E4B-it-GGUF:Q4_K_M --alias gemma-4-e4b-it --port 8083 -c 16384 --parallel 1
    ```
    `./setup-llm.sh` (ou `setup-llm.ps1`) fait cette étape et la suivante.
3.  **Configurez l'application** (`src/main/resources/application.yml`) :
    ```yaml
    claude:
      provider: LLAMA_CPP
      base-url: http://localhost:8083/v1
      model: gemma-4-e4b-it
    ```

    `LLAMA_CPP` et non `OPENAI_COMPATIBLE` : les deux parlent le même dialecte et passent par le même
    client, mais `claude.structured-output` vaut `AUTO`, qui n'envoie un schéma que là où le support
    est connu — et une passerelle anonyme ne l'est pas. Écrire `OPENAI_COMPATIBLE` devant un llama.cpp
    éteint donc la sortie contrainte, en silence, sur la catégorie de modèle qui en a le plus besoin
    (voir le point 2 ci-dessous). Gardez `OPENAI_COMPATIBLE` pour vLLM, LM Studio ou une passerelle
    dont vous n'avez pas établi le comportement.

---

## 🧠 Modèles recommandés

*Revu le 2026-12-25. Tous sont sous licence Apache 2.0.*

**Par défaut, sur CPU** (16 Go de RAM, sans GPU) :

| Usage | Modèle (Q4_K_M) |
| :--- | :--- |
| Explorer (Process Mining, assistant SQL) | **Gemma 4 E4B**, le modèle livré par défaut |
| Agent qui appelle les outils MCP | **Qwen3.5-4B** (~3 Go) |
| Les deux avec un seul serveur | **Qwen3.5-4B**, après l'avoir mesuré sur votre machine |

**En option, avec un GPU de 8 Go** : **Qwen3.5-9B** (5,68 Go) pour les deux usages.

Parmi eux, seul Gemma 4 E4B a été mesuré sur les bancs de ce dépôt : 96 % de réponses justes sur les 50 cas de
l'assistant, et au moins aussi bien que `qwen2.5-coder:7b` sur le Process Mining. Qwen3.5 est
recommandé d'après les scores publiés par son éditeur et reste à mesurer ici. Les sources, la commande
de lancement et les limites sont dans le [guide des fournisseurs](LLM-PROVIDERS.md#recommended-lightweight-models).

--- | :--- | :--- |
| **Qwen 2.5-Coder 7B** | ~5 Go | **Le champion.** Suivi de schéma JSON parfait, excellente logique de code. |
| **Llama 3.2 3B** | ~2 Go | **Ultra-rapide.** Parfait pour le mode LIVE (SSE) sur de petites configurations. |
| **DeepSeek-R1-Distill-Qwen-7B** | ~5 Go | **Raisonnement (CoT).** Le meilleur pour expliquer les anomalies complexes. |

---

## 🛠️ Optimisations pour les Petits Modèles

Les petits modèles (1B à 7B) sont plus sensibles à la structure des prompts. Kafka Explorer a été optimisé pour :

1.  **Prompts Concis** : Réduction du bruit pour focaliser l'attention du modèle.
2.  **Sortie JSON contrainte, pas seulement demandée** : un schéma JSON voyage avec la requête
    (`output_config.format` chez Anthropic, `response_format: {type: json_schema}` sur le chemin
    compatible OpenAI), de sorte que le décodeur ne *peut* pas produire autre chose. C'est sur un
    petit modèle que cela compte le plus, lui qui est bien plus enclin à broder autour du JSON
    demandé. `claude.structured-output` vaut `AUTO` par défaut : actif là où le support est connu
    (Anthropic, llama.cpp, OpenRouter), laissé de côté sur une passerelle `OPENAI_COMPATIBLE`
    quelconque, dont certaines répondent 400 à un `response_format` qu'elles ne connaissent pas —
    et le client se dégrade tout seul, avec un réessai sans schéma, plutôt que de vous annoncer une
    panne. Ce refus est retenu **par modèle** et non par point d'accès, ce qui n'a l'air de rien
    tant qu'un fournisseur sert un modèle : sur une passerelle qui en route des centaines, un seul
    modèle sans schéma désactivait la contrainte pour tous les suivants. La
    consigne "Return ONLY JSON" reste dans le prompt, et le nettoyage des balises markdown reste
    en filet : c'est ce qui rattrape les chemins où aucun schéma ne s'applique.
3.  **Mapping Prévue** : L'ÉTAPE 2 (Validation Schéma) est cruciale. En validant manuellement le mapping, vous facilitez énormément le travail du LLM lors de la reconstruction du flowchart (ÉTAPE 3).

---

## 🕵️ Dépannage (Troubleshooting)

### Le modèle répond avec du texte avant/après le JSON
Si vous utilisez un modèle très petit (ex: Llama 3.2 1B), il peut arriver qu'il "discute".
- **Solution** : Kafka Explorer nettoie automatiquement les balises markdown (```json ... ```), mais privilégiez les versions "Instruct" ou "Coder" des modèles.

### Latence élevée en mode LIVE
- **Solution** : Utilisez un modèle quantizé (Q4_K_M ou Q8_0) ou réduisez la `snapshot-window-size` dans la configuration.

### L'analyse ignore des messages qu'elle a pourtant reçus
C'est le défaut le plus silencieux de cette page, et il n'a rien à voir avec le modèle : **le
prompt ne tient pas dans sa fenêtre de contexte**. Un serveur local donne au modèle la fenêtre avec
laquelle il a été lancé (`-c` pour `llama-server`, **divisée par son nombre de slots
`--parallel`**), la requête compatible OpenAI envoie `model`, `messages`, `max_tokens`,
`temperature` et `stream` — rien qui puisse changer cette fenêtre — et
`process-mining.prompt-char-budget` vaut 120 000 caractères, soit ~30 000 jetons. Ce qui ne tient
pas est refusé ou coupé, selon le serveur et ses réglages ; et là où c'est coupé, l'analyse répond
depuis une fraction de ce qu'on lui a donné, sans que rien ne dise laquelle.

- **Solution** : posez les deux moitiés ensemble, comme le fait `compose/llama-cpp.yml` —
  `LLAMA_CPP_CONTEXT=16384` côté serveur (`-c 16384 --parallel 1` ; vLLM : `--max-model-len`)
  et `PROCESS_MINING_PROMPT_CHAR_BUDGET=16000` côté application. En élargir une seule n'apporte
  rien, ou ne tient de nouveau plus. Le coût d'une fenêtre plus large est le cache KV : ~2 Go pour un
  7B à 16k.
- **Vérification** : `usage.prompt_tokens` dans la réponse dit combien de jetons ont *réellement*
  été lus ; l'application le compare à ce qu'elle a envoyé et le signale quand l'écart est trop grand.

### Le modèle répond 200, sans réponse

Un petit modèle de raisonnement peut dépenser toute son enveloppe de sortie à délibérer et
n'arriver jamais à la réponse : il revient un 200, un corps bien formé et aucun contenu. Mesuré
sur un modèle gratuit utilisé pendant une session ici : 3 562 des 7 089 jetons de sortie sont
partis en raisonnement sur les exécutions qui ont, elles, **abouti**.

L'application distingue désormais trois réponses plutôt qu'une, parce qu'elles n'autorisent pas
la même affirmation :

- `finish_reason: "length"` — le fournisseur dit que le plafond a été atteint. Le message le dit
  et nomme `claude.max-tokens`.
- des jetons générés sans contenu, sans que le fournisseur dise pourquoi — le même symptôme sans
  la confirmation, rapporté comme le décompte qu'il est. Une passerelle qui omet la raison ne
  doit pas être paraphrasée en une raison.
- ni l'un ni l'autre — l'ancien libellé tient, et il faut aller regarder l'endpoint.

- **Solution** : augmentez `CLAUDE_MAX_TOKENS` (4096 par défaut, et il plafonne la réponse JSON
  entière), ou choisissez un modèle qui ne réfléchit pas avant de répondre. Le décompte des
  jetons de raisonnement s'affiche à côté de chaque exécution : c'est lui qui montre le budget
  se faire manger *avant* qu'une exécution échoue.

Même distinction du côté du **profilage** : une exécution qui n'a pas eu lieu — clé absente,
endpoint injoignable, réponse illisible — est désormais rapportée comme telle, avec sa cause, au
lieu de revenir en « aucun topic profilé », qui est la réponse d'un profilage ayant bien tourné
sur des topics vides. Les deux envoient à des endroits opposés : le cluster, ou le modèle.

---

## 🚀 Usages Spécialisés du LLM Local

L'utilisation d'un LLM spécialisé en local permet de transformer l'exploration technique (SQL) en une véritable intelligence métier. Voici les cas d'usage implémentés :

### 1. Profilage Sémantique Automatisé (`FieldProfilingService`)
Le LLM analyse des échantillons de messages pour "comprendre" la donnée sans intervention humaine :
*   **Détection d'Identifiants de Corrélation** : Repérage des champs pivots (`order_id`, `saga_id`, etc.) présents sur plusieurs topics pour reconstruire le cycle de vie d'un objet métier.
*   **Classification Temporelle** : Distinction entre les timestamps techniques et les dates métiers critiques (`expected_delivery`, `payment_date`).
*   **Unification des Statuts** : Cartographie sémantique des états (ex: mapper `STATE='OK'` et `STATUS='SUCCESS'` vers un état canonique).

### 2. Reconstruction de Processus (Process Mining)
Le LLM transforme des séquences de messages techniques en flux métier lisibles :
*   **Génération de Flowcharts Mermaid** : Production automatique de diagrammes `flowchart TD` visualisant les services, topics et décisions.
*   **Mode LIVE (Streaming)** : Analyse de fenêtres glissantes de messages via SSE pour détecter des changements de structure de flux en temps réel.
*   **Identification des "Angles Morts"** : Signalement des topics ou services manquants pour avoir une vision complète du processus.

### 3. Détection d'Anomalies Complexes
Le LLM est capable d'identifier des problèmes que le SQL traditionnel détecte difficilement :
*   **SEQUENCE** : Événements arrivant dans le mauvais ordre ou étapes sautées.
*   **TEMPORAL** : Délais anormaux entre deux étapes corrélées (latence métier).
*   **STRUCTURAL** : Valeurs aberrantes ou champs manquants dans des payloads JSON/XML imbriqués.
*   **BUSINESS** : Violations de règles métier (ex: passage direct de "Commande créée" à "Livrée" sans "Paiement").

### 4. Aide à la Remédiation (`ksqlSuggestion`)
Pour chaque anomalie détectée, le LLM propose une **requête qui la ferait apparaître** — le champ
s'appelle `ksqlSuggestion` et l'interface l'affiche sous « KSQL / Flink SQL Suggestion ». C'est une
piste à lire, pas une commande à exécuter : le moteur embarqué ici est **Flink SQL**, sa liste
blanche n'accepte que `SELECT`, `EXPLAIN` et `CREATE TABLE`, et un `CREATE STREAM` — syntaxe
ksqlDB — y serait refusé. Transposez-la avant de la lancer dans l'éditeur.

---
*Astuce : sans GPU, gardez **Gemma 4 E4B** en Q4_K_M, le modèle par défaut de `compose/llama-cpp.yml`. Avant d'en changer, comparez les candidats sur votre machine avec `bin/llm-eval.sh`.*
