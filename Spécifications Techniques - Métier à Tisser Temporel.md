# Spécifications Techniques Détaillées : Module de Visualisation Temps Réel « Métier à Tisser Temporel » pour `kafkaexplorer`

Ce document définit l'architecture, les contrats de données, le moteur de rendu GPU et les contraintes d'intégration nécessaires pour ajouter la vue **Métier à Tisser Temporel (Temporal Tapestry Stream)** au projet `kafkaexplorer`.

Conçue pour rendre tangibles l'**ordonnancement strict par partition**, la **compaction de logs (*Log Compaction*)** et les **ondes de rééquilibrage (*Consumer Rebalancing*)**, cette représentation transforme un cluster Kafka en une machine textile générative où chaque flux de données tisse une toile continue.

---

## 1. Architecture Globale & Intégration

Le module s'intègre dans l'architecture multi-vues de `kafkaexplorer` en implémentant l'interface commune `IKafkaVisualizerRenderer`. Il repose sur une collecte non-intrusive couplée à un moteur de physique de cordes/tissu exécuté sur GPU.

```text
[ Cluster Kafka (Brokers / AdminClient / Schema Registry) ]
                      │
                      ▼ (Polling : 500ms - 1000ms + Events Rebalance)
┌───────────────────────────────────────────────────────────┐
│  1. Telemetry & Compaction Collector (Backend / Core)     │
│  - Offsets, Consumer Group States (Stable / Rebalancing)  │
│  - Métriques JMX de Log Compaction (dirty ratio)          │
└───────────────────────────────────────────────────────────┘
                      │
                      ▼ (WebSocket JSON / Binaire)
┌───────────────────────────────────────────────────────────┐
│  2. Tension & Tapestry State Engine (Frontend)            │
│  - Calcul de tension des fils (Lag -> Fréquence/Amplitude)│
│  - Historique de tissage pour le rouleau de compaction    │
└───────────────────────────────────────────────────────────┘
                      │
                      ▼ (Uniforms & Procedural Cloth Texture)
┌───────────────────────────────────────────────────────────┐
│  3. GPU Rendering Engine (Three.js / WebGL2)              │
│  - Fils de chaîne (Instanced Splines + Vertex Vibration)  │
│  - Navettes lumineuses (Shuttles) & Lisses (Heddles)      │
│  - Rouleau de toile (Shader de compaction procédural)     │
└───────────────────────────────────────────────────────────┘
```

---

## 2. Collecte de Métriques & Contrat de Données

En plus des métriques d'offsets classiques, le Métier à Tisser exploite l'état des *Consumer Groups* et les statistiques de nettoyage de logs (*Log Cleaner*).

### 2.1 Sources de données Kafka
1.  **Topologie & Partitions :** `AdminClient.describeTopics()` (inclut la configuration `cleanup.policy` : `delete` vs `compact`).
2.  **État des Consumer Groups :** `AdminClient.describeConsumerGroups()` pour détecter les transitions d'état (`STABLE`, `PREPARING_REBALANCE`, `COMPLETING_REBALANCE`) et l'assignation exacte des partitions aux membres.
3.  **Télémétrie temps réel (tick toutes les 500ms à 1000ms) :**
    *   Débit d'ingestion (`producerRateMsgPerSec`) et débit de consommation (`consumeRateMsgPerSec`).
    *   `lagOffsets` et `lagDelayMs` par partition.
    *   **Ratio de compaction (optionnel via JMX) :** `kafka.log:type=LogCleanerManager,name=max-dirty-percent` ou estimation par comparaison `earliest` vs `latest` offset.

### 2.2 Schéma du Payload WebSocket (Tick Temps Réel)

```json
{
  "timestamp": 1733865420500,
  "cluster": {
    "throughputBytesPerSec": 4080218931,
    "compactionRatio": 4.2,
    "rebalancingActive": true
  },
  "topics": [
    {
      "name": "payment.transactions",
      "cleanupPolicy": "compact",
      "schemaType": "AVRO",
      "partitions": [
        {
          "id": 0,
          "producerRateMsgPerSec": 18500,
          "consumerGroupId": "billing-engine",
          "consumerState": "REBALANCING",
          "lagOffsets": 42500,
          "lagDelayMs": 2300,
          "compactionActive": true
        }
      ]
    }
  ]
}
```

---

## 3. Mapping Métriques Kafka $\rightarrow$ Encodage Visuel

Chaque composant mécanique et textile du métier à tisser traduit directement un concept Kafka :

| Concept Kafka | Élément du Métier à Tisser | Comportement & Encodage Dynamique |
| :--- | :--- | :--- |
| **Topic** | Bande de couleur / Nappe de fils | Regroupe ses partitions sous une teinte néon distincte (ex: Cyan, Violet, Ambre, Rouge). |
| **Partition** | Fil de chaîne (*Warp Thread*) | Tendu horizontalement du peigne d'ingestion jusqu'au rouleau de toile. |
| **Messages / Ingestion** | Navettes lumineuses (*Data Shuttles*) | Traversent le peigne d'ingestion (*Weft Ingestion Reed*). Fréquence et étincelles $\propto$ `producerRateMsgPerSec`. |
| **Consumer Group** | Cadre de lisses (*Heddles*) | Cadre vertical métallique traversé par les fils. Monte et descend en cadence selon `consumeRateMsgPerSec`. |
| **Consumer Lag** | Tension & Vibration du fil | Un fil sans lag est parfaitement droit. Lorsque `lagOffsets` augmente, le fil entre en vibration sinusoïdale (amplitude et couleur chaude $\propto \text{lag}$). |
| **Rebalancing** | Onde de choc transversale | Lors d'un état `REBALANCING`, les fils se détachent visuellement d'un cadre et se reconnectent avec une onde lumineuse qui parcourt la nappe. |
| **Log Compaction** | Rouleau de toile (*Compacted Cloth Beam*) | À l'extrémité gauche, les fils s'entrelacent en une toile dense. Plus le ratio de compaction est élevé, plus la trame se resserre et brille par points clés (*key states*). |
| **Rétention (`retention.ms`)** | Enroulement sur le cylindre | La toile s'enroule continuellement sur le rouleau final, matérialisant l'historique conservé avant expiration. |

---

## 4. Spécifications du Moteur de Rendu 3D (WebGL2 / Three.js)

### 4.1 Rendu des Fils de Chaîne (Vibration GPU)
Pour animer des centaines de fils tendus à **60 FPS** sans surcharge CPU :
*   Utiliser des géométries tubulaires légères ou des rubans (`InstancedMesh`) subdivisés en 32 segments le long de l'axe $X$.
*   **Vertex Shader de tension :**
    *   La déformation verticale $y(x, t)$ d'un fil de longueur $L$ est calculée selon une équation d'onde stationnaire amortie aux extrémités (cadres de lisses) :
        $$y(x, t) = A \cdot \sin\left(\frac{n \pi x}{L}\right) \cdot \sin(\omega t + \phi)$$
    *   Où l'amplitude $A$ et la pulsation $\omega$ sont pilotées par l'uniforme `uPartitionLag[i]`.

### 4.2 Rendu du Rouleau de Compaction (Procedural Weaving Shader)
*   Un cylindre en rotation lente (`MeshStandardMaterial` étendu ou `ShaderMaterial` custom) recouvert d'une texture procédurale de tissage croisé (*cross-hatch weave*).
*   **Effet de compaction :** Un décalage UV continu simule l'enroulement. Les zones de topics en `cleanup.policy=compact` affichent des nœuds lumineux persistants (représentant les dernières valeurs par clé), tandis que les topics en `delete` s'estompent progressivement.

### 4.3 Navettes & Étincelles d'Ingestion
*   Les navettes (*Shuttles*) sont rendues via un petit `InstancedMesh` se déplaçant à haute vitesse le long du peigne d'ingestion, accompagné d'un système de particules GPU léger générant des micro-étincelles lors des pics de débit.

---

## 5. Interactions Utilisateur & HUD

*   **Survol d'un fil (Partition) :** Isole visuellement le fil et sa bande sur le rouleau de toile, et affiche un tooltip (Partition ID, Lag, État du consommateur, Politique de nettoyage).
*   **Clic sur un cadre de lisses (Consumer Group) :** Ouvre le panneau de gestion du *Consumer Group* dans `kafkaexplorer` (liste des membres, historique des *rebalances*).
*   **Clic sur le rouleau de compaction :** Affiche les statistiques de rétention, la taille sur disque et le ratio de compaction du topic.
*   **Mode « Focus Rebalance » :** Bouton permettant de mettre en évidence uniquement les groupes instables ou en cours de rééquilibrage.

---

## 6. Contraintes de Performance & Dégradation Gracieuse

| Contrainte | Cible | Mécanisme de protection |
| :--- | :--- | :--- |
| **Framerate** | 60 FPS constants | Calcul des vibrations 100% dans le Vertex Shader. |
| **Scalabilité** | Jusqu'à 256 fils visibles | Regroupement par topic (1 nappe = 1 topic de 4 à 8 fils représentatifs) au-delà de 64 partitions actives. |
| **Lisibilité** | Zéro surcharge visuelle | Limite de 6 topics affichés simultanément en mode détaillé (sélection Top-N par défaut). |
| **Mode Faible Ressource** | GPU intégré | Désactivation des étincelles d'ingestion et du *Bloom*, remplacement des fils 3D par des `THREE.Line` anti-aliasées. |

---

## 7. Plan d'Implémentation (Roadmap)

1.  **Phase 1 — Extension Backend (3 jours) :** Ajouter la détection des états de *Rebalancing* (`describeConsumerGroups`) et les métriques `cleanup.policy` au `Telemetry Collector Service`.
2.  **Phase 2 — Structure du Métier & Fils (1 semaine) :** Modéliser la scène isométrique (peigne d'ingestion, cadres de lisses, rouleau) et implémenter le Vertex Shader de vibration des fils.
3.  **Phase 3 — Tissu Procédural & Navettes (1 semaine) :** Développer le shader de tissage/compaction sur le rouleau et animer les navettes d'ingestion.
4.  **Phase 4 — Intégration UX & Transitions (4 jours) :** Connecter les événements de clic/survol aux vues natives de `kafkaexplorer` et tester la bascule fluide avec les vues *Aqueduc* et *Topographie*.