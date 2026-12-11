# Spécifications Techniques Détaillées : Module de Visualisation Temps Réel « Topographie Thermique 3D » pour `kafkaexplorer`

Ce document définit l'architecture, les contrats de données, le moteur de rendu GPU par textures de déplacement (*Vertex Displacement*) et les contraintes d'intégration nécessaires pour ajouter la vue **Topographie Thermique 3D (Joy Plot / Ridge Map)** au projet `kafkaexplorer`.

Conçue pour la **supervision macroscopique**, cette vue permet d'observer simultanément des centaines de partitions sur un même écran sans surcharge cognitive, en mettant en évidence les pics de charge (*throughput*) et la dérive de latence (*consumer lag*) sous forme de relief montagneux néon.

---

## 1. Architecture Globale & Intégration

Contrairement à l'Aqueduc Bioluminescent (orienté flux de particules instantané), la Topographie Thermique nécessite une **fenêtre glissante historique** (ex: les 60 dernières secondes ou 5 dernières minutes) pour faire défiler le relief vers l'horizon.

```text
[ Cluster Kafka (Brokers / AdminClient / JMX) ]
                      │
                      ▼ (Polling contrôlé : 500ms - 1000ms)
┌───────────────────────────────────────────────────────────┐
│  1. Telemetry Collector Service (Backend / Core)          │
│  - Agrégation multi-partitions (jusqu'à 512+ lignes)      │
│  - Buffer circulaire (Ring Buffer) pour l'historique      │
└───────────────────────────────────────────────────────────┘
                      │
                      ▼ (WebSocket binaire / Float32Array)
┌───────────────────────────────────────────────────────────┐
│  2. Ring Buffer & GPU Texture Manager (Frontend)          │
│  - Mise à jour d'une DataTexture 2D (Height + Heat)       │
│  - Décalage temporel (UV Scrolling) sans réallocation     │
└───────────────────────────────────────────────────────────┘
                      │
                      ▼ (Single Draw Call / Shaders GLSL)
┌───────────────────────────────────────────────────────────┐
│  3. GPU Rendering Engine (Three.js / WebGL2)              │
│  - Grille Wireframe + Occlusion sombre (effet Joy Plot)   │
│  - Vertex Displacement (Débit) & Fragment Heatmap (Lag)   │
└───────────────────────────────────────────────────────────┘
```

### Compatibilité Multi-Vues
Ce module implémente la même interface `IKafkaVisualizerRenderer` que l'Aqueduc Bioluminescent, permettant à l'utilisateur de basculer à chaud entre la vue macroscopique (**Topographie**) et la vue détaillée (**Aqueduc**) en cliquant sur un topic.

---

## 2. Collecte de Métriques & Contrat de Données

Pour supporter l'affichage simultané de **256 à 1 024 partitions**, le format JSON verbeux est complété par un mode compact (tableaux plats ou binaire WebSocket) afin de minimiser la bande passante et le *garbage collection* côté client.

### 2.1 Sources de données Kafka
1.  **Métadonnées de grille (au chargement / changement de topologie) :** Liste ordonnée des couples `(topic, partitionId)` définissant l'axe des lignes de crête (axe $Y$ de la texture / axe $Z$ de la scène).
2.  **Snapshot temporel (tick toutes les 500ms à 1000ms) :**
    *   `throughputMsgPerSec` (ou `bytesPerSec`) : détermine l'**altitude** du relief.
    *   `maxConsumerLag` (ou `lagDelayMs`) : détermine la **température thermique** (couleur projetée).
    *   `underReplicated` (booléen) : déclenche un marqueur d'anomalie sur la ligne de crête.

### 2.2 Schéma du Payload WebSocket (Format Compact)

```json
{
  "timestamp": 1733865420500,
  "windowSizeTicks": 120,
  "partitionIndex": [
    "payment.transactions:0",
    "payment.transactions:1",
    "telemetry.sensor.ingest:0"
  ],
  "metrics": {
    "throughputNormalized": [0.12, 0.85, 0.44],
    "throughputRawMsgSec": [1200, 85400, 44100],
    "lagHeatIndex": [0.0, 0.92, 0.15],
    "lagRawOffsets": [0, 48200, 1400],
    "isUnderReplicated": [0, 0, 1]
  }
}
```

---

## 3. Mapping Métriques Kafka $\rightarrow$ Encodage Visuel

La Topographie Thermique repose sur un encodage à trois dimensions spatiales plus la couleur :

| Dimension / Élément | Métrique Kafka | Formule / Comportement Visuel |
| :--- | :--- | :--- |
| **Axe $X$ (Largeur)** | Temps (Historique) | Fenêtre glissante de $T - N$ (gauche/horizon) à $T_0$ (droite/présent). |
| **Axe $Z$ (Profondeur)** | Partitions / Topics | Chaque ligne de crête (*ridge*) correspond à une partition, regroupée par topic avec un léger espacement visuel. |
| **Axe $Y$ (Altitude)** | Débit (`throughput`) | Hauteur normalisée logarithmiquement : $H = k \cdot \log(1 + \text{msg/s})$ pour éviter qu'un topic massif n'écrase les autres. |
| **Couleur Thermique** | Consumer Lag | Gradient continu projeté sur le relief : Bleu électrique (`#0066FF`, lag $= 0$) $\rightarrow$ Cyan (`#00F0FF`) $\rightarrow$ Violet (`#9900FF`) $\rightarrow$ Magenta critique (`#FF0066`, lag $\ge$ seuil). |
| **Lignes de Crête** | État ISR / Santé | Trait néon net sur la crête. Si `isUnderReplicated == 1`, la ligne pulse en ambre/rouge discontinu. |
| **Zone sous la crête** | Lisibilité (Occlusion) | Remplissage opaque très sombre (`#050810`) masquant les crêtes situées derrière, garantissant l'esthétique *Unknown Pleasures* et la lisibilité. |

---

## 4. Spécifications du Moteur de Rendu 3D (WebGL2 / Three.js)

### 4.1 Technique de Rendu : GPU DataTexture & Single Draw Call
Pour afficher 500 partitions $\times$ 120 points temporels ($60\,000$ sommets) à **60 FPS constants**, toute la déformation est déportée sur le GPU :
1.  **`THREE.DataTexture` (Format `RGBAFormat`, `FloatType` ou `UnsignedByteType`) :**
    *   Largeur = `windowSizeTicks` (ex: `128`).
    *   Hauteur = `maxPartitions` (ex: `512`).
    *   Canal **R** : Altitude normalisée (Débit).
    *   Canal **G** : Indice thermique (Consumer Lag).
    *   Canal **B** : Flag d'anomalie (Under-Replicated / DLQ).
2.  **Mise à jour circulaire :** À chaque tick WebSocket, seule une colonne de pixels de la texture est mise à jour (`gl.texSubImage2D`), et un uniforme `uTimeOffset` fait défiler les coordonnées UV horizontalement. Coût CPU : $< 0.2\text{ ms}$.

### 4.2 Géométrie et Shaders (Effet Ridge Map)
*   **Double passe ou géométrie ruban :** Chaque ligne de crête est un ruban vertical (*strip*) composé d'une bordure supérieure lumineuse (ligne néon) et d'une jupe inférieure opaque sombre (`depthWrite: true`) qui masque proprement les reliefs en arrière-plan.
*   **Vertex Shader :** Lit le canal `R` de la `DataTexture` à la coordonnée `(uv.x + uTimeOffset, uv.y)` et applique le déplacement sur `position.y` avec un lissage (interpolation bicubique ou spline simple) pour des montagnes organiques.
*   **Fragment Shader :**
    *   Calcule la couleur thermique à partir du canal `G` via une LUT (*Look-Up Table*) de dégradé néon.
    *   Ajoute un léger effet de grille de contour (*contour lines* topographiques) sur les pentes pour faciliter l'estimation visuelle de la hauteur des pics.
*   **Post-Processing :** `UnrealBloomPass` léger (seuil `0.7`, intensité `0.6`) ciblant uniquement les pics chauds (Magenta/Cyan) et les crêtes.

---

## 5. Interactions Utilisateur & HUD

*   **Tri & Regroupement Dynamique (Axe $Z$) :**
    *   Par nom de Topic (défaut).
    *   Par **Lag décroissant** (place immédiatement les partitions en souffrance au premier plan).
    *   Par **Débit décroissant** (met en évidence les *hot partitions* / *data skew*).
*   **Sonde Temporelle (Crosshair 3D) :**
    *   Le survol de la souris projette un plan de coupe lumineux vertical sur la montagne.
    *   Affiche un HUD latéral avec l'instant $T$, le nom du `topic:partition`, le débit exact et le lag à ce point précis.
*   **Zoom / Drill-down :**
    *   Double-clic sur une ligne de crête $\rightarrow$ Transition de caméra vers la vue **Aqueduc Bioluminescent** filtrée sur ce topic, ou ouverture de l'inspecteur de partition de `kafkaexplorer`.
*   **Échelle Logarithmique vs Linéaire :** Bouton de bascule rapide dans la barre d'outils pour comparer soit les ordres de grandeur (Log), soit les volumes absolus (Linéaire).

---

## 6. Contraintes de Performance & Dégradation Gracieuse

| Contrainte | Cible | Mécanisme de protection |
| :--- | :--- | :--- |
| **Framerate** | 60 FPS constants | Rendu en 1 à 2 *draw calls* maximum grâce à la `DataTexture`. |
| **Scalabilité** | Jusqu'à 1 024 partitions | Au-delà de 256 partitions, mode **Agrégation par Topic** par défaut (1 crête = 1 topic entier), dépliable par partition au clic. |
| **Mémoire GPU** | < 15 Mo VRAM | Une `DataTexture` $128 \times 512$ en `RGBA` pèse moins de $1\text{ Mo}$. |
| **Mode 2D Fallback** | Environnements sans WebGL2 | Rendu Canvas 2D simplifié dessinant les courbes empilées (*Ridgeline Plot* plat) avec le même code couleur thermique. |

---

## 7. Plan d'Implémentation (Roadmap)

1.  **Phase 1 — Ring Buffer & Endpoint Compact (4 jours) :** Étendre le `Telemetry Collector Service` pour maintenir l'historique glissant et exposer le flux compact multi-partitions.
2.  **Phase 2 — Pipeline `DataTexture` & Shaders (1 semaine) :** Implémenter la géométrie des rubans (*ridges*), le *Vertex Displacement* via texture GPU et le défilement UV fluide.
3.  **Phase 3 — Carte Thermique & Esthétique Néon (4 jours) :** Intégrer la LUT thermique (Bleu $\rightarrow$ Magenta), l'occlusion sombre et le Bloom sélectif.
4.  **Phase 4 — Sonde 3D, Tri & Drill-down (4 jours) :** Ajouter le raycasting sur le relief, les options de tri (par Lag / Débit) et la passerelle de navigation vers l'Aqueduc et les vues natives de `kafkaexplorer`.