# Spécifications Techniques Détaillées : Module de Visualisation Temps Réel « Aqueduc Bioluminescent » pour `kafkaexplorer`

Ce document définit l'architecture, les contrats de données, le moteur de rendu GPU et les contraintes d'intégration nécessaires pour ajouter la vue **Aqueduc Bioluminescent** (ainsi qu'une architecture extensible à d'autres rendus comme le *Disque Sismographique*) au projet `kafkaexplorer`.

---

## 1. Architecture Globale & Intégration

Pour garantir un rendu fluide à **60 FPS** tout en préservant les performances du cluster Kafka cible, le module adopte une architecture découplée en trois couches : **Collecte non-intrusive**, **Agrégation/Normalisation** et **Rendu GPU**.

```text
[ Cluster Kafka (Brokers / AdminClient / JMX) ]
                      │
                      ▼ (Polling contrôlé : 500ms - 1000ms)
┌───────────────────────────────────────────────────────────┐
│  1. Telemetry Collector Service (Backend / Core Java-Go)  │
│  - AdminClient (Offsets, ISR, Partitions, ConsumerGroups) │
│  - Calcul du delta (msg/s, lag, backpressure index)       │
└───────────────────────────────────────────────────────────┘
                      │
                      ▼ (WebSocket binaire / SSE compressé)
┌───────────────────────────────────────────────────────────┐
│  2. State Store & Physics Engine (Frontend / WebView)     │
│  - Interpolation temporelle (lerp) entre deux ticks       │
│  - Calcul de densité fluide & file d'attente virtuelle    │
└───────────────────────────────────────────────────────────┘
                      │
                      ▼ (Uniforms & Instanced Buffers)
┌───────────────────────────────────────────────────────────┐
│  3. GPU Rendering Engine (Three.js / WebGL2 / WebGPU)     │
│  - Scène isométrique, Shaders GLSL (Bioluminescence)      │
│  - Système de particules GPU (jusqu'à 50 000 particules)  │
└───────────────────────────────────────────────────────────┘
```

### Stratégie d'intégration dans `kafkaexplorer`
*   **Si `kafkaexplorer` est une application Web (React/Vue/Angular) :** Le module est intégré sous forme de composant autonome (`<KafkaAqueductCanvas/>`) encapsulant le contexte WebGL2.
*   **Si `kafkaexplorer` est une application Desktop (ex. JavaFX, Electron, Tauri) :** Le moteur de rendu est embarqué via un composant `WebView` (ou Chromium Embedded) avec accélération matérielle activée, communiquant avec le cœur applicatif via un pont WebSocket local (`ws://localhost:<port>/stream/telemetry`).

---

## 2. Collecte de Métriques & Contrat de Données

**Règle d'or :** Le module ne doit **jamais** consommer les payloads réels des messages pour animer le flux (cela saturerait le réseau et le CPU). L'animation est pilotée exclusivement par les **métadonnées d'offsets** et les **métriques de débit**.

### 2.1 Sources de données Kafka
1.  **Topologie (rafraîchissement toutes les 30s ou sur événement) :** `AdminClient.describeTopics()`, `describeCluster()`, `listConsumerGroups()`.
2.  **Télémétrie temps réel (tick toutes les 500ms à 1000ms) :**
    *   `listOffsets(OffsetSpec.latest())` : permet de calculer le débit d'ingestion (`producer_rate = (offset_t - offset_{t-1}) / \Delta t`).
    *   `listConsumerGroupOffsets()` : permet de calculer le `consumer_lag` et le débit de consommation (`consumer_rate`).
    *   **DLQ (Dead Letter Queue) :** Détectée par convention de nommage configurable (ex: `*.dlq`, `*-dlt`, `*_errors`) ou mapping explicite dans la configuration du cluster.

### 2.2 Schéma du Payload WebSocket (Tick Temps Réel)

```json
{
  "timestamp": 1733865420500,
  "cluster": {
    "throughputBytesPerSec": 3435973836,
    "activeBrokers": 64,
    "totalPartitions": 512
  },
  "topics": [
    {
      "name": "payment.transactions",
      "dlqTopic": "payment.transactions.dlq",
      "dlqRateMsgPerSec": 12.5,
      "partitions": [
        {
          "id": 0,
          "leaderBrokerId": 3,
          "isrCount": 3,
          "replicaCount": 3,
          "producerRateMsgPerSec": 45200,
          "avgBatchSizeBytes": 131072,
          "compactionActive": false,
          "consumers": [
            {
              "groupId": "fraud-detection",
              "lagOffsets": 24500,
              "lagDelayMs": 1840,
              "consumeRateMsgPerSec": 38000,
              "status": "BACKPRESSURE"
            }
          ]
        }
      ]
    }
  ]
}
```

---

## 3. Mapping Métriques Kafka $\rightarrow$ Encodage Visuel

Chaque élément visuel de l'Aqueduc Bioluminescent est déterminé mathématiquement par les données du payload.

| Concept Kafka | Représentation 3D / Visuelle | Formule / Comportement dynamique |
| :--- | :--- | :--- |
| **Topic** | Canal principal en verre translucide | Regroupe visuellement ses sous-canaux de partitions. |
| **Partition** | Couloir individuel dans l'aqueduc | Largeur proportionnelle à $\log(\text{avgThroughput})$ ou fixe avec scroll. |
| **Messages / Batchs** | Particules lumineuses / bulles | **Densité d'émission** $\propto$ `producerRateMsgPerSec`. **Taille de particule** $\propto$ `avgBatchSizeBytes`. |
| **Consumer Group** | Écluse mécanique + Turbine rotative | **Vitesse de rotation** de la turbine $\propto$ `consumeRateMsgPerSec`. |
| **Consumer Lag & Backpressure** | Accumulation de fluide contre l'écluse | **Niveau d'accumulation** $\propto \min(1.0, \text{lagOffsets} / \text{seuilCritique})$. Transition de couleur du shader : Cyan (`#00F0FF`) $\rightarrow$ Ambre (`#FF9900`) $\rightarrow$ Orange incandescent (`#FF3300`). |
| **Dead Letter Queue (DLQ)** | Déversoir latéral supérieur | S'illumine en **Rouge Cramoisi (`#FF0044`)** dès que `dlqRateMsgPerSec > 0`. Particules déviées hors du flux principal. |
| **Replicas / ISR** | Conduit fantôme sous le canal principal | Opacité pleine si `isrCount === replicaCount`. Clignotement d'alerte ambre si `isrCount < replicaCount` (Under-Replicated Partition). |

---

## 4. Spécifications du Moteur de Rendu 3D (WebGL2 / Three.js)

### 4.1 Caméra et Scène
*   **Projection :** Caméra Orthographique (vue isométrique stricte à $35.264^\circ$ en X, $45^\circ$ en Y) avec option de bascule en Perspective libre pour l'exploration.
*   **Éclairage & Post-Processing :**
    *   Fond sombre profond (`#060B14`) avec grille spatiale subtile.
    *   **UnrealBloomPass** (seuil de luminance : `0.6`, intensité : `0.85`, rayon : `0.4`) pour créer l'effet bioluminescent néon sans éblouir les labels HUD.

### 4.2 Système de Particules GPU (Performance Critique)
Pour afficher des dizaines de milliers de messages sans bloquer le thread principal JavaScript :
*   Utiliser un **`THREE.InstancedMesh`** ou un **`THREE.BufferGeometry`** avec `ShaderMaterial` personnalisé.
*   **Calcul de position dans le Vertex Shader :** Chaque particule possède un attribut `aProgress` ($0.0 \rightarrow 1.0$), `aLaneIndex`, `aSpeed` et `aSeed`.
*   **Simulation du Backpressure dans le Shader :**
    *   Un uniforme `uBackpressure[MAX_PARTITIONS]` (entre `0.0` et `1.0`) définit la zone de congestion en fin de canal (ex: de `0.6` à `1.0`).
    *   Lorsque `aProgress > (1.0 - uBackpressure * 0.4)`, la vitesse de la particule ralentit drastiquement, sa turbulence sinusoïdale augmente, et sa couleur est interpolée (`mix()`) vers l'ambre incandescent.

### 4.3 Rendu des Canaux et Effet Verre
*   Matériau `MeshPhysicalMaterial` (mode léger) ou shader Fresnel personnalisé : bords lumineux cyan/bleu à faible opacité (`0.15` au centre, `0.65` sur les arêtes) pour laisser voir le fluide interne sans surcharger le GPU.

### 4.4 Architecture Extensible (Multi-Vues)
Définir une interface commune `IKafkaVisualizerRenderer` permettant de basculer à chaud entre **Aqueduc Bioluminescent** et **Disque Sismographique Radial** :

```typescript
interface IKafkaVisualizerRenderer {
  mount(container: HTMLElement): void;
  updateTopology(topology: ClusterTopology): void;
  pushTelemetryTick(tick: TelemetryTick): void;
  setCameraMode(mode: 'ISOMETRIC' | 'FREE' | 'TOP_DOWN'): void;
  onSelectEntity(callback: (entity: SelectedPartition | SelectedConsumer) => void): void;
  dispose(): void;
}
```

---

## 5. Interactions Utilisateur & HUD

*   **Navigation :** Pan (clic gauche), Zoom fluide (molette), Rotation libre (clic droit / Shift+clic).
*   **Raycasting & Inspection :**
    *   **Survol d'une partition :** Met en surbrillance le canal et affiche un tooltip flottant (Leader Broker, Offsets, Lag exact, ISR).
    *   **Clic sur une écluse (Consumer Group) :** Ouvre un panneau latéral (drawer) de `kafkaexplorer` permettant de voir les membres du groupe, le lag par partition, ou de déclencher une action existante (ex: *Reset Offsets*).
    *   **Clic sur le déversoir DLQ :** Ouvre directement l'explorateur de messages standard de `kafkaexplorer` pré-filtré sur le topic DLQ correspondant.
*   **Contrôles de lecture :**
    *   Bouton **Pause / Play** (fige le flux visuel pour analyser un pic).
    *   Filtre de recherche rapide (isole 1 à 5 topics spécifiques pour éviter la surcharge sur les clusters de +500 topics).

---

## 6. Contraintes de Performance & Dégradation Gracieuse

| Contrainte | Cible | Mécanisme de protection |
| :--- | :--- | :--- |
| **Framerate** | 60 FPS constants | Budget max de 16ms/frame. Réduction automatique du nombre de particules si FPS < 45 pendant 3s. |
| **Scalabilité Topics** | Clusters jusqu'à 1000+ topics | **Mode Top-N par défaut :** Affiche les 5 topics les plus actifs (ou sélectionnés par l'utilisateur). Pagination/sélection via la sidebar. |
| **Impact Cluster Kafka** | < 1% CPU Broker | Cache côté backend, requêtes `AdminClient` mutualisées si plusieurs clients observent le même cluster, intervalle de polling configurable (défaut : 1000ms). |
| **Mode Faible Ressource** | Laptops sans GPU dédié | Option « Performance Mode » désactivant le Bloom post-processing et remplaçant les particules 3D par des textures de flux 2D animées. |

---

## 7. Plan d'Implémentation (Roadmap)

1.  **Phase 1 — Backend & Contrat (1 semaine) :** Implémenter le service de polling `AdminClient`, le calcul des deltas (`msg/s`, `lag`) et le endpoint WebSocket avec un mode **Mock/Simulateur** intégré (permettant de développer le frontend sans cluster Kafka actif).
2.  **Phase 2 — Moteur 3D Core (2 semaines) :** Mettre en place la scène Three.js isométrique, la génération procédurale des canaux (Topics/Partitions) et le système de particules GPU de base.
3.  **Phase 3 — Shaders & Physique de Lag (1 semaine) :** Développer les shaders de bioluminescence, l'accumulation de backpressure (Cyan $\rightarrow$ Ambre), les turbines rotatives et le déversoir DLQ.
4.  **Phase 4 — Intégration UX & Polish (1 semaine) :** Connecter le raycasting aux panneaux existants de `kafkaexplorer`, ajouter le HUD (métriques globales, filtres Top-N) et réaliser les tests de charge GPU.