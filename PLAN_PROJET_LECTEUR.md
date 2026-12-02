# Projet libre — Lecteur audio à effets (Web Audio API)

Ce document décrit le projet construit au-dessus de *Guitar Practice Cloud* (TP1 à TP3) : un lecteur de musique de type Spotify, enrichi d'une chaîne d'effets et de visualisations réalisés uniquement avec les **API natives du web pour le son** (Web Audio API, Media Session API, `AudioWorklet`, `OfflineAudioContext`, `MediaRecorder`, Canvas).

## 1. Point de départ

Ce qui existe déjà et que l'on garde :

- **Backend** Express + MongoDB : authentification JWT, upload multipart (`POST /api/tracks`), liste paginée, lecture protégée (`GET /api/tracks/:id/audio`) et suppression.
- **Frontend** Angular 22 (composants standalone, signals) : les pages de connexion, d'inscription, de profil et de pistes. La lecture se fait aujourd'hui avec un `Blob` téléchargé et un élément `<audio controls>` placé dans `tracks-page`.
- **Tests** : Vitest (`ng test`) côté frontend et `node --test` côté backend, tous deux sans MongoDB.

Comme l'audio est un `Blob` qui vient du même domaine, il peut être branché sur un `AudioContext` avec `createMediaElementSource()` sans aucun problème de CORS.

## 2. Architecture cible

```
<audio> (deck A) ─┐
                  ├─► inputBus (Gain) ─► [effet 1] ─► [effet 2] ─► … ─► masterGain ─► analyser ─► destination
<audio> (deck B) ─┘      (fondu enchaîné)        chaîne d'effets réordonnable
```

Frontend, dans `frontend-starter/src/app/` :

| Élément | Rôle |
|---|---|
| `shared/audio/audio-engine.service.ts` | Service unique dans l'application. Il possède l'`AudioContext`, créé à la première action de l'utilisateur, ainsi que les deux decks, le bus d'entrée, la chaîne d'effets, le gain principal et l'`AnalyserNode`. Il expose son état avec des signals. |
| `shared/audio/effects/effect.ts` | Interface commune à tous les effets : `{ id, name, input, output, params, bypass, dispose() }`, plus une fabrique `create(ctx: BaseAudioContext)` pour pouvoir reconstruire la chaîne dans un `OfflineAudioContext` lors de l'export. |
| `shared/audio/effects/*.effect.ts` | Un fichier par effet. Chacun est un objet TypeScript pur et ne dépend d'aucun composant. |
| `shared/services/player.service.ts` | La file d'attente, le morceau en cours, lecture et pause, suivant et précédent, aléatoire, répétition, et le chargement du Blob (avec révocation des `ObjectURL`). |
| `components/player-bar/` | La barre de lecture fixe, placée dans `AppComponent` pour que la lecture continue quand on change de page. |
| `components/effects-rack/` | Le « pédalier » : liste des effets, activation et désactivation, réglages, ordre. |
| `components/visualizer/` | Les dessins sur `<canvas>` à partir de l'`AnalyserNode`. |
| `shared/testing/fake-audio-context.ts` | Une fausse version de l'`AudioContext` pour les tests, car jsdom ne fournit pas la Web Audio API. |

Backend : de nouveaux modèles `Preset` et `Playlist`, sur le même modèle de propriété que `Track` (`ownerId` et filtre systématique sur `req.auth.sub`).

## 3. Méthode de travail (sous-agents)

Chaque fonctionnalité passe par le même cycle :

1. **Sous-agent d'implémentation** (effort réduit, il exécute sans délibérer). Il reçoit la fiche de la fonctionnalité (fichiers, comportement attendu, critères d'acceptation) et l'implémente sans écrire de tests.
2. **Sous-agent de test**, lancé une fois l'implémentation terminée. Il lit le code produit, écrit les tests unitaires de la fiche (Vitest ou `node --test`), lance **toutes** les suites ainsi que `npm run build`, et rapporte les échecs avec leur cause. Il ne corrige pas le code de production : il signale.
3. **Revue par Claude** dans la session principale : lecture du diff, correction des défauts signalés, puis relance des tests et du build.
4. **Commit** d'une fonctionnalité à la fois, après accord, et mise à jour de `RAPPORT_IA_MODELE.md`.

Une fonctionnalité n'est validée que si les tests passent, si `npm run build` réussit, et si ses critères d'acceptation sont vérifiés.

## 4. Fonctionnalités

### Phase 0 — Préparation

**F0. Nettoyage et outillage de test**
- Aligner `@angular/animations` sur la version 22, comme le reste d'Angular.
- Ajouter `.DS_Store` et `backend/data/` au `.gitignore`.
- Créer `shared/testing/fake-audio-context.ts` : de faux nœuds (`GainNode`, `BiquadFilterNode`, `AnalyserNode`, `DelayNode`, etc.) qui enregistrent les appels à `connect`/`disconnect` et les valeurs de leurs `AudioParam`.
- *Acceptation :* `npm install`, `ng test` et `ng build` passent, et le faux `AudioContext` est utilisable dans un test.

### Phase 1 — Le socle du lecteur

**F1. Moteur audio (`AudioEngineService`)**
- Créer l'`AudioContext` seulement à la première lecture, ou le relancer avec `resume()`, à cause de la politique d'autoplay des navigateurs.
- Brancher les deux decks (`<audio>` créés dans le code) avec `createMediaElementSource`, chacun avec son `GainNode`, vers `inputBus`, puis la chaîne d'effets, puis `masterGain`, l'`analyser` et enfin `destination`.
- Méthodes : `setEffects(effects[])` (qui reconnecte toute la chaîne), `setVolume(0..1)` et `get analyser`.
- *Tests :* la chaîne vide relie `inputBus` à `masterGain`, la chaîne de 2 effets est reliée dans l'ordre, et le volume est bien appliqué au `masterGain`.

**F2. File d'attente et barre de lecture fixe**
- `PlayerService` : `queue`, `currentIndex` et `isPlaying` sous forme de signals, avec `playTrack`, `enqueue`, `next`, `previous` (qui revient au début du morceau s'il a été joué plus de 3 s), `seek`, `toggleShuffle` et `cycleRepeat` (aucune, toutes, une seule).
- Charger le morceau avec `TrackService.audio(id)`, créer l'`ObjectURL`, et révoquer l'ancien.
- `PlayerBarComponent` dans `AppComponent`, visible seulement si l'utilisateur est connecté : titre, lecture/pause, précédent/suivant, barre de position et durée, volume, aléatoire, répétition.
- Dans `tracks-page`, remplacer le lecteur `<audio controls>` par deux boutons « Lire » et « Ajouter à la file ».
- *Tests :* l'ordre de la file, `next` à la fin selon chaque mode de répétition, l'aléatoire qui ne rejoue pas le morceau en cours, la révocation de l'`ObjectURL` précédent.

**F3. Raccourcis clavier et Media Session**
- Clavier : espace pour lecture/pause, ←/→ pour reculer ou avancer de 5 s, ↑/↓ pour le volume, N et P pour suivant et précédent. Les raccourcis sont ignorés quand le focus est dans un champ de saisie.
- `navigator.mediaSession` : les métadonnées et les actions `play`, `pause`, `nexttrack`, `previoustrack` et `seekto`.
- *Tests :* chaque touche appelle la bonne méthode, et les raccourcis sont ignorés dans un `<input>`.

### Phase 2 — Effets et visualisation (le cœur du projet)

**F4. Égaliseur 10 bandes**
- 10 `BiquadFilterNode` : `lowshelf` à 31 Hz, `peaking` de 62 Hz à 8 kHz, `highshelf` à 16 kHz, chacun réglable de −12 à +12 dB.
- Des presets d'égalisation : Plat, Basses+, Voix, Rock, Électro.
- *Tests :* les fréquences et types des filtres, le gain limité à ±12 dB, et l'application d'un preset.

**F5. Visualiseur**
- Un spectre en barres (`getByteFrequencyData`), un oscilloscope (`getByteTimeDomainData`) et un vu-mètre.
- Le dessin se fait avec `requestAnimationFrame`, qui est arrêté quand le composant est détruit ou que la lecture est en pause.
- *Tests :* la conversion des données de l'analyseur en hauteurs de barres (fonction pure), et l'arrêt de la boucle d'animation à la destruction.

**F6. Pédalier et premiers effets**
- `EffectsRackComponent` : ajouter, retirer, activer ou désactiver, et réordonner les effets par glisser-déposer (CDK déjà installé), avec un réglage dry/wet pour chacun.
- Effets : **compresseur** (`DynamicsCompressorNode`), **delay/écho** (`DelayNode` avec une boucle de rétroaction), **distorsion** (`WaveShaperNode` avec une courbe calculée).
- *Tests :* le mode désactivé (le signal passe sans traitement), le mélange dry/wet, la courbe de distorsion (symétrique et bornée à [−1, 1]), et le feedback du delay limité à 0,95 maximum.

**F7. Réverbération**
- `ConvolverNode` avec des réponses impulsionnelles **générées en JS** (bruit décroissant de façon exponentielle) : Salle, Cathédrale, Plate, Petite pièce. Aucun fichier externe n'est nécessaire.
- *Tests :* la durée et le nombre de canaux de la réponse générée, et la décroissance de son enveloppe.

**F8. Effets de modulation**
- Un LFO (`OscillatorNode` relié à un `GainNode`) qui pilote un `AudioParam` : **chorus**, **flanger** (pilotent un `DelayNode`), **phaser** (une série de filtres `allpass`) et **tremolo** (pilote un `GainNode`).
- *Tests :* le LFO est relié au bon `AudioParam`, et la vitesse et la profondeur sont appliquées.

**F9. Spatialisation et son « 8D »**
- Un `StereoPannerNode` pour la balance, et un `PannerNode` en HRTF dont la position tourne autour de l'auditeur, avec une vitesse réglable.
- *Tests :* le calcul de la position sur le cercle (fonction pure), et la balance limitée à [−1, 1].

**F10. Vitesse, hauteur du son et presets d'ambiance**
- `playbackRate` entre 0,5 et 1,5, avec `preservesPitch` activable.
- Des presets qui combinent plusieurs effets : **Slowed + Reverb**, **Nightcore**, **Lo-fi**, **Concert**, **Radio**.
- *Tests :* appliquer un preset produit la bonne chaîne d'effets avec les bons réglages.

**F11. Effets avancés avec `AudioWorklet`**
- Un **bitcrusher** codé dans un processeur `AudioWorklet` : réduction de la résolution en bits et de la fréquence d'échantillonnage.
- Un **suppresseur de voix** (karaoké) : `ChannelSplitter`, puis inversion de phase L−R, puis `ChannelMerger`, avec un filtre pour garder les basses.
- *Tests :* l'algorithme de quantification du bitcrusher (fonction pure, extraite du processeur), et le câblage du karaoké.

### Refonte de l'interface (« studio sombre »), avant la suite de la phase 2

Une maquette validée (bibliothèque, vue « En cours de lecture » avec un panneau FX, et un Studio avec des pédales à potentiomètres) sert de référence. Le style est sombre : fond #0E1013, surfaces #171A1F/#1F232A, une seule couleur d'accent ambre #F5A524, Space Grotesk pour les titres et Inter pour le texte, des icônes SVG en ligne, des cibles d'au moins 44 px et des contrastes WCAG AA. Le nom de l'application est défini à un seul endroit (`APP_NAME`).

**UI1. Thème sombre, icônes et coque d'application**
- Des variables CSS pour les couleurs, les espacements, les rayons et la typographie, et un restyle des contrôles natifs (boutons, champs, curseurs, listes, cases). Les notifications Material passent aussi en sombre.
- Un composant `app-icon`, qui affiche des icônes SVG en ligne à partir d'un nom.
- Une coque d'application : un menu latéral (Bibliothèque, Studio, Profil), le contenu au centre et la barre de lecture en bas. Les pages de connexion, d'inscription et de profil prennent le nouveau thème.
- *Tests :* les icônes, la navigation active (`aria-current`) et la coque selon l'état connecté ou non.

**UI2. Bibliothèque**
- La liste des morceaux en tableau accessible, avec une recherche locale, un bouton « Tout lire » et des actions en icônes.
- L'import passe dans une fenêtre `<dialog>` native, en gardant la validation et la progression.
- *Tests :* le filtrage, « Tout lire » qui appelle `playQueue`, l'ouverture et la fermeture de la fenêtre avec le focus, et l'import inchangé.

**UI3. Barre de lecture, vue « En cours de lecture » et panneau FX**
- Une barre de lecture avec des icônes et un bouton FX qui indique le nombre d'effets actifs.
- Une vue « En cours de lecture » avec une grande pochette, le visualiseur et les étiquettes des effets actifs.
- Un panneau FX latéral avec une mini-courbe de l'égaliseur et la chaîne d'effets (activer ou désactiver), qui s'ouvre et se ferme au clavier avec Échap.
- *Tests :* le compteur d'effets, l'ouverture et la fermeture du panneau, et la navigation vers la vue.

**UI4. Studio**
- La page Effets devient Studio. On y trouve le parcours du signal, l'égaliseur affiché en courbe (points à déplacer à la souris et au clavier, `role="slider"`) et le pédalier en grille de pédales.
- Chaque pédale a un voyant, 3 potentiomètres (`app-knob`, réglable par glisser ou au clavier, `role="slider"`) et un interrupteur. Sous la grille, un panneau affiche les réglages détaillés de la pédale sélectionnée.
- *Tests :* le potentiomètre (valeurs, bornes, clavier, `aria-valuetext`), la courbe (calcul du tracé, clavier) et la sélection d'une pédale.

### Refonte UX v2 (« effets partout »)

Une seconde maquette a été validée (page « Améliorations UX (v2) ») :
- sur ordinateur : un fond lumineux animé, des panneaux en verre dépoli, des lueurs, des animations au survol, des pochettes générées et un câble de signal animé dans le Studio ;
- sur mobile : une barre d'onglets en bas, un mini-lecteur et un menu « ⋯ ».

Toutes les animations respectent `prefers-reduced-motion`.

**UX1. Effets globaux**
- Un fond ambiant animé qui réagit aux basses, et des variables pour le verre dépoli, les lueurs et les dégradés.
- Les transitions entre pages avec la View Transitions API (native), et des pochettes générées (`app-cover`).
- Un système de notifications unifié, avec une action possible (par exemple « Lire »).

**UX2. Mobile**
- Une barre d'onglets en bas, un mini-lecteur et une vue « En cours de lecture » plein écran (Pochette / Visuels / File).
- Des lignes de bibliothèque lisibles, et un menu « ⋯ » en panneau qui monte du bas.

**UX3. Bibliothèque bureau v2**
- « Écoutés récemment » (historique local), un clic sur la ligne pour lire, un tri et la durée des morceaux.
- Le glisser-déposer de fichiers sur la page, avec une file d'imports.
- Des barres d'égaliseur animées sur le morceau en cours, et une forme d'onde lumineuse comme barre de progression.

**UX4. Studio en onglets**
- Les onglets Ambiances, Égaliseur, Pédalier et Mes réglages.
- Un interrupteur global « Effets activés » pour comparer avec et sans effets, et Annuler/Rétablir.
- Des vu-mètres, un câble de signal animé et des pédales en relief.

### Phase 3 — Données sauvegardées dans le navigateur (IndexedDB)

`frontend-starter/AGENTS.md` interdit de modifier `backend/`. Les presets et les playlists sont donc stockés dans le navigateur avec **IndexedDB**, une API native. Chaque enregistrement porte l'identifiant de l'utilisateur connecté, pour que plusieurs comptes puissent partager un même navigateur. Contrepartie : les données ne suivent pas le compte d'un appareil à l'autre. L'export et l'import en fichier JSON compensent en partie.

**F12. Presets sauvegardés (« Mes réglages »)**
- Un accès générique à IndexedDB (`IndexedDbService` : ouverture de la base, versions, magasins `presets` et `playlists` indexés par propriétaire), et un dépôt en mémoire pour les tests.
- `PresetService` : enregistre la configuration actuelle (vitesse, hauteur, égaliseur, pédalier), l'applique, la renomme, la supprime, l'exporte et l'importe en JSON, et applique automatiquement le preset lié au morceau en cours.
- *Tests :* le service sur un dépôt en mémoire, la validation à l'import, l'isolation par utilisateur et l'interface.

**F13. Playlists**
- `PlaylistService` (IndexedDB) : création, renommage, suppression, ajout et retrait de morceaux, réordonnancement et lecture de toute la playlist.
- Une page `/playlists`, et l'ajout d'un morceau à une playlist depuis la bibliothèque. Les morceaux supprimés de la bibliothèque sont signalés ou retirés.
- *Tests :* le service, l'isolation par utilisateur et l'interface.

### Phase 4 — Fonctionnalités avancées (bonus)

**F14. Forme d'onde cliquable**
- `decodeAudioData` puis le calcul des pics, dessinés sur un `<canvas>` sur lequel on clique pour se déplacer dans le morceau, comme sur SoundCloud.
- *Tests :* le calcul des pics (fonction pure).

**F15. Fondu enchaîné entre les morceaux**
- Utiliser les decks A et B avec des rampes de gain (`linearRampToValueAtTime`), sur une durée réglable de 0 à 12 s.
- *Tests :* les rampes sont programmées aux bons instants, et les decks alternent bien.

**F16. Boucle A-B**
- Placer les marqueurs A et B, puis revenir automatiquement à A quand la lecture atteint B, pour travailler un passage.
- *Tests :* la logique de bouclage, et le cas où B est placé avant A.

**F17. Détection du BPM**
- Utiliser un `OfflineAudioContext` avec un filtre passe-bas, puis détecter les pics et calculer un histogramme des intervalles entre eux.
- *Tests :* sur un signal synthétique à 120 BPM, on doit obtenir 120 ± 2.

**F18. Export du morceau avec ses effets**
- Reconstruire la chaîne dans un `OfflineAudioContext` (grâce à `create(ctx)`), calculer le rendu, l'encoder en WAV en JS pur, puis le télécharger.
- *Tests :* l'en-tête WAV (RIFF, fréquence d'échantillonnage, canaux) et l'encodage en PCM 16 bits.

**F19. Tags ID3 (titre, artiste, pochette)**
- Lire les tags ID3v2 en JS pur avec `DataView` (frames `TIT2`, `TPE1` et `APIC`), pour afficher la pochette dans la barre de lecture et dans la Media Session.
- *Tests :* l'analyse d'un en-tête ID3 construit à la main dans le test.

## 5. Ordre de réalisation et périmètre minimal

| Priorité | Fonctionnalités | Résultat |
|---|---|---|
| Indispensable | F0 → F6 | Un lecteur complet avec un égaliseur, un visualiseur et un pédalier de 3 effets. **Version présentable.** |
| Recommandé | F7 → F10, F12 | Réverbération, modulation, son 8D, presets d'ambiance, sauvegarde côté serveur. |
| Bonus | F11, F13 → F19 | Selon le temps restant. |

## 6. Critères transverses

- Toute la partie audio repose sur des API natives : aucune bibliothèque audio (Tone.js, Howler, wavesurfer, etc.).
- Tous les nœuds sont libérés avec `disconnect()` quand on change la chaîne ou que l'on quitte l'application, et les `ObjectURL` sont révoqués.
- Les effets sont accessibles au clavier, les réglages ont une étiquette, et l'état s'affiche aussi en texte.
- Les journaux ne contiennent ni token ni donnée personnelle.
- Chaque fonctionnalité est documentée dans `RAPPORT_IA_MODELE.md` : objectif, modifications, vérifications.
