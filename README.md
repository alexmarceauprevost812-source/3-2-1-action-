<p align="center">
  <img src="docs/logo-sorcier.png" alt="Logo de 3-2-1-action : un sorcier encapuchonné aux yeux blancs, style néon orange" width="160">
</p>

# 3, 2, 1… Action !

> ✅ **Testé avec Claude et Kimi Work : créer une image, l’animer, la voix et le montage — gratuit et 100 % local.** Se branche aussi dans Kimi Code, ChatGPT Codex et Cursor avec `npm run installer`.

**Outil MCP pour les IA compatibles — pas une application.** Il permet à une IA de transformer une image en vraie vidéo, de lui donner une voix et de monter un petit film, directement depuis une conversation.

<p align="center">
  <img src="docs/demo-camionneur.gif" alt="Démo : un camionneur en dessin animé salue de la main, puis prend son volant à deux mains" width="300">
  &nbsp;&nbsp;
  <img src="docs/demo-sorcier-matrix.gif" alt="Démo : le chapeau du sorcier se fond en capuchon, avec une pluie de 0 et de 1 qui tombe derrière lui" width="300">
  <br><em>Faits avec 3-2-1-action depuis un chat, pour 0 $, sur ma propre carte graphique.<br>À gauche : deux clips enchaînés, et une voix qui dit « Ça conduit mieux à deux mains ! ». À droite : une animation avec une pluie Matrix ajoutée derrière le personnage.</em>
</p>

## 🎬 Démo : « Une journée de gamer », un film d’une minute fait depuis le chat

<p align="center">
  <img src="docs/demo/une-journee-de-gamer.gif" alt="Démo accélérée : un extraterrestre gamer violet joue à la manette, se fâche, gagne, boit un soda, bâille, fait un pouce, un signe de paix et salue" width="240">
  <br><em>Version accélérée (×4). Le vrai film dure 1 min 20, en 640 × 640.</em>
</p>

Ce film a été **réalisé par Claude directement depuis le chat**, avec 3-2-1 action, l’outil créé par Alex Marceau Prevost et Claude. Tout a été calculé sur une RTX 5060 de 8 Go, pour **0 $**.

| Étape | Ce qui s’est passé | Temps réel |
| --- | --- | --- |
| 1. Images clés | 11 poses du personnage (manette, colère, victoire, soda…) | ~3 min |
| 2. Aperçus | les 12 plans, arrêtés au milieu du calcul | ~19 min |
| 3. Ajuster le tir | Claude repère sur la planche 2 plans ratés et les corrige | ~3 min 30 |
| 4. Film final | les 12 plans reprennent au point de leur aperçu, puis montage avec titre et générique | ~42 min |
| **Total** | **1 minute de film** | **~1 h 10** |

**Ajuster le tir, en images.** Une ligne par plan, du début à la fin. À gauche, la première planche : le plan 5 part dans un bras bizarre et le plan 6 dans une flamme orange. À droite, après correction de ces deux plans seulement :

<p align="center">
  <img src="docs/demo/planche-avant-correction.jpg" alt="Planche des aperçus avant correction, 12 lignes de 6 images" width="240">
  &nbsp;&nbsp;
  <img src="docs/demo/planche-apres-correction.jpg" alt="Planche des aperçus après correction des plans 5 et 6" width="240">
</p>

<p align="center">
  <img src="docs/demo/credits.jpg" alt="Les trois écrans de crédits du film : ouverture, comment il a été fait, générique" width="720">
</p>

## 🎯 Ajuster le tir : l'idée qui rend l'outil spécial

**Ajuster le tir** est une idée d'Alex Marceau Prevost, construite avec Claude dans 3-2-1 action et publiée le **12 décembre 2026**.

L'IA regarde un **aperçu au milieu du calcul vidéo** et juge elle-même le résultat sur une planche d'images. Si le plan est bon, elle **reprend le calcul au même point**, sans refaire une seule étape. S'il est raté, elle corrige seulement ce plan-là. Dans un film de 12 plans, seuls les plans ratés sont refaits.

À notre connaissance, aucun autre outil open source n'automatisait ce cycle de bout en bout à cette date. Des outils proches existent : aperçus en direct (WanGP, SwarmUI), relecture puis nouveau rendu complet (OpenDaemon ComfyUI MCP), brouillon puis version finale (Luma Ray3). La technique de base, couper l'échantillonnage avec `KSamplerAdvanced` et garder le bruit restant, est une méthode ComfyUI connue. Ce qui est nouveau ici, c'est que **l'agent IA fait tout le cycle lui-même**, plan par plan, sur une carte de 8 Go. Tu connais un outil qui le faisait avant ? Ouvre une issue, on corrigera cette page.

**L'historique daté, public sur GitHub :**

| Date et heure (heure de l'Est) | Étape |
| --- | --- |
| 12 déc. 2026, 01 h 32 | [Tir d'essai, graine au choix, arrêter le calcul (#37)](https://github.com/alexmarceauprevost812-source/3-2-1-action-/commit/66db5a18d246f5406d202d683a34d47d62fb7c20) |
| 12 déc. 2026, **02 h 37** | [**Aperçu au milieu du vrai calcul, puis reprise au même point (#38)**](https://github.com/alexmarceauprevost812-source/3-2-1-action-/commit/8498a0c49df38ea4983af0c53dc700c3f6cf46a2) |
| 12 déc. 2026, 04 h 20 | [Aperçu avec image de fin, planche de vérification (#39)](https://github.com/alexmarceauprevost812-source/3-2-1-action-/commit/e6ea52b41b71aecd111fdbaf13b2bd9696b2f598) |
| 12 déc. 2026, 04 h 26 | [Ajuster le tir sur un film complet, plan par plan](https://github.com/alexmarceauprevost812-source/3-2-1-action-/commit/55eff99c113831846d8095f9b60541855bea82f3) |

**Est-ce que ça fait gagner du temps ?** Mesures sur une RTX 5060 de 8 Go :

| | Temps |
| --- | --- |
| Clip de 5 s calculé d'un coup | ~212 s |
| Aperçu (arrêt au milieu du calcul) | ~95 s |
| Suite après un aperçu accepté | ~150 s |

- Plan bon du premier coup : 95 + 150 = 245 s, soit environ **15 % de plus** qu'un calcul direct.
- Plan raté : on perd seulement 95 s au lieu de 212 s.
- **L'aperçu devient rentable dès qu'environ 1 plan sur 5 est raté.** Dans le film de démo, c'était 2 plans sur 12.

## 💸 100 % gratuit, 100 % local

3-2-1-action fait des vidéos complètes (image animée, voix, musique, montage) **sans abonnement ni clé API**. Tout est calculé par ta propre carte graphique.

| | 3-2-1-action | Outils vidéo IA en ligne |
| --- | --- | --- |
| Coût par vidéo | **0 $** | à la seconde ou au crédit |
| Tes images et ta voix | **restent sur ton ordi** | envoyées dans le cloud |
| Fonctionne hors ligne | **oui** (après l’installation) | non |
| Compatible avec | Claude, ChatGPT, Kimi (MCP) | leur propre site |

**Ce qu’il faut :** Windows 11, une carte NVIDIA de 8 Go (testé sur une RTX 5060), environ 40 Go d’espace libre et ComfyUI. Une carte plus puissante fait les mêmes films, juste plus vite : voir [Matériel nécessaire](#matériel-nécessaire).
**Option payante facultative :** fal.ai, si tu n’as pas de carte graphique (`VIDEO_BACKEND=fal`).
**Exception pour l’instant :** `regarder_video` et `questionner_video` passent par Google Gemini et demandent une clé `GEMINI_API_KEY`. Une version locale est prévue.

Les modèles utilisés sont sous licence libre : Wan 2.2 (Apache 2.0), Z-Image-Turbo (Apache 2.0), Piper (GPL-3.0), Whisper (MIT), Qwen3-TTS (Apache 2.0). Chaque voix Piper a sa propre licence : voir [Licences et crédits](docs/LICENCES-ET-CREDITS.md).

## 🚀 Installation en une phrase

Colle cette phrase dans une IA qui a accès à ton ordinateur (Claude, l’app Kimi, ChatGPT Codex, Cursor…) :

```text
Installe l’outil 3-2-1-action en suivant https://github.com/alexmarceauprevost812-source/3-2-1-action-/blob/main/INSTALL-IA.md
```

L’IA suit les étapes de [`INSTALL-IA.md`](INSTALL-IA.md) et **te demande la permission avant chaque étape** : téléchargement, installation, modèles, configuration. Rien n’est changé sans ton « oui ». Tu préfères le faire toi-même ? Voir le [kit d’installation](#-kit-dinstallation).

## Outils exposés

| Outil | Fonction |
| --- | --- |
| `creer_image` | Crée une image à partir d’une description (personnage, décor…), gratuitement sur ta carte graphique avec **Z-Image-Turbo** (Alibaba, Apache 2.0). Formats carré, vertical ou horizontal, ou une taille exacte (`largeur` + `hauteur`). Jusqu’à 4 essais d’un coup (`nombre`) et fond transparent pour un logo ou une icône (`fond_transparent`). L’image revient dans le chat, prête à animer. |
| `retoucher_image` | Repart d’une image existante et la redessine en partie (même modèle, même carte graphique) : garder un personnage et changer une couleur, un accessoire, l’ambiance. `force` règle à quel point l’image change. |
| `animer_image` | Génère une vidéo de 5 secondes par défaut à partir d’une image et d’une description de mouvement, gratuitement avec l’IA locale (ou fal.ai en option). Durées acceptées : 3 à 15 secondes. Avec `image_fin_path`, la vidéo finit exactement sur l’image de ton choix. Si le calcul dépasse 50 secondes, il répond avec un numéro de suivi au lieu de faire attendre l’IA. |
| `regarder_video` | Produit un résumé, une chronologie, les mouvements, les changements de scène, les sons et les incertitudes. |
| `questionner_video` | Répond à une question précise sur une vidéo ou un moment donné. |
| `lancer_animation` | Démarre une animation locale en arrière-plan et répond tout de suite avec un numéro. |
| `recuperer_video` | Va chercher la vidéo d’un numéro donné par `lancer_animation` ou `animer_image`. Si elle n’est pas prête, il donne le temps écoulé, le temps qui reste et un pourcentage estimé. Le numéro marche même si l’outil a redémarré. |
| `faire_parler` | Lit un texte avec une voix locale gratuite (Piper) et, si on donne une vidéo, colle la voix dessus au bon moment. |
| `faire_parler_personnage` | Fait parler un personnage : à partir d’**une image** et d’une voix (ta vraie voix ou un texte lu par Piper), l’IA locale anime la tête et **la bouche au rythme des mots** (talkinghead, gratuit). Le visage doit être de face. |
| `lister_voix` | Liste les voix installées dans le dossier `voix/` et leurs locuteurs. |
| `transcrire` | Écoute un son ou une vidéo avec **Whisper** (local, gratuit) : texte, moment de chaque phrase, fichier `.srt`, et sous-titres incrustés si on veut. |
| `enregistrer_voix` | Enregistre ta vraie voix au micro (décompte 3, 2, 1… action !), coupe les silences et la transcrit. |
| `lister_micros` | Donne la liste des micros de l’ordinateur. |
| `cloner_voix` | **Clone ta voix** à partir de 3 à 15 secondes d’enregistrement (Qwen3-TTS, local, gratuit), puis lui fait dire n’importe quel texte. Ta voix ou celle d’une personne qui a dit oui, seulement. |
| `extraire_image` | Sort une image d’une vidéo (la dernière par défaut). Sert à **enchaîner les clips** : la fin d’une scène devient le début de la suivante. Gratuit avec FFmpeg, rien à télécharger. |
| `faire_film` | Fait un film complet en un seul appel : tu donnes les plans (une image clé et une description par plan), l’outil calcule tous les clips puis monte le film (voix, musique, titre, générique). Un seul numéro de suivi pour tout le film. |
| `monter_film` | Colle plusieurs scènes bout à bout (même taille, même cadence) et place les répliques au bon moment, avec voix, hauteur, vitesse et volume au choix. Options : `sous_titres` (les répliques écrites en bas de l’image), `fluide` (48 images/s), `musique` (musique de fond avec étiquette), fondus, `titre` et `generique`. |
| `verifier_configuration` | Indique quels services sont configurés, sans révéler de clé. |

L’outil accepte un **chemin local absolu** ou une **URL HTTPS publique**. Pour une image locale, le fichier est transmis au service de génération. Pour une vidéo, le fichier complet est transmis au modèle multimodal : l’outil ne remplace pas la vidéo par quelques captures.

## Mode local gratuit (par défaut)

Par défaut, `animer_image` ne paie rien : il envoie l’image à **ComfyUI**, qui fait tourner un modèle vidéo libre sur **ta propre carte graphique**. La vidéo terminée est enregistrée dans `Vidéos/3-2-1-action` **et renvoyée directement dans la réponse de l’outil**, pour qu’elle revienne dans le chat de l’IA.

```
Toi (chat) → IA → outil MCP 3-2-1-action → ComfyUI → ta carte graphique → vidéo MP4 → retour dans le chat
```

1. Installe ComfyUI et un modèle image-vers-vidéo libre (LTX-Video, Wan…).
2. Prépare `workflows/animation-locale.json` en suivant `workflows/README.md`.
3. Demande une vidéo depuis le chat. Pas besoin d’ouvrir ComfyUI : voir **Démarrage automatique** plus bas.

Un workflow prêt à l’emploi pour **Wan 2.2 5B** (image vers vidéo, 480 × 832, testé sur une RTX 5060 de 8 Go) est fourni dans `workflows/animation-locale.json`.

**Formats** : `format` vaut `vertical` (480 × 832, par défaut), `horizontal` (832 × 480, idéal pour deux personnages côte à côte) ou `carre` (640 × 640). Pour un film, garde le même format pour toutes les scènes et donne la même taille à `monter_film`.

**Image de début + image de fin** : donne aussi `image_fin_path` à `animer_image` ou `lancer_animation`, et l’IA invente le mouvement entre les deux images. Pratique quand l’IA « oublie » de finir l’action (le chapeau qui doit vraiment tomber, le personnage qui doit vraiment se retourner). Les deux images doivent avoir le même cadrage. Ça utilise `workflows/animation-debut-fin.json` (voir `workflows/README.md`, section « Début + fin »).

**Mode brouillon** : ajoute `brouillon: true` à `animer_image` ou `lancer_animation` pour un essai rapide (environ 1 min 15 au lieu de 3 min 30). La vidéo garde la vraie taille (sinon le modèle fait des taches), mais dure 3 secondes au plus et se calcule avec moins d’étapes : le mouvement va un peu plus vite, et ça suffit pour voir si l’action marche avant de lancer la vraie version.

**Scènes longues, sans coupure** : une vidéo locale dure 15 secondes au plus. Pour aller plus loin, enchaîne les clips :
1. anime l’image de départ (clip 1) ;
2. `extraire_image` sort la dernière image du clip 1 ;
3. anime cette image (clip 2), avec le même format et la suite de l’action dans le prompt ;
4. recommence, puis colle tout avec `monter_film`.
Chaque clip repart exactement là où le précédent finit : idéal pour un film d’une minute.

**Faire un film (images clés)** : pour une action précise ou un film d’une minute, la méthode qui marche le mieux est celle des images clés. On crée une image par étape de 5 secondes avec `creer_image` (même `graine`, même description du personnage, seule la pose change), puis chaque clip va d’une image clé à la suivante avec `image_path` + `image_fin_path`. Le mouvement est forcé et les clips se suivent sans saut ; `monter_film` colle le tout. Pour coller deux vidéos différentes, un clip de raccord va de la dernière image de l’une à la première image de l’autre. Elle a besoin du nœud « début + fin » de ComfyUI (voir `workflows/README.md`) ; sans lui, on enchaîne les clips avec `extraire_image`. L’outil `faire_film` fait tout ça d’un coup : on lui donne la liste des images clés avec leur description, et il rend le film monté. La méthode complète est dans `skills/3-2-1-action/SKILL.md`, que les IA suivent toutes seules.

**Sous-titres et film fluide** : dans `monter_film`, `sous_titres: true` écrit chaque réplique en bas de l’image pendant qu’elle est dite (texte blanc, contour noir). Pour une réplique en texte, le sous-titre est le texte lui-même ; pour un son fourni (`audio_path`), donne `sous_titre`, sinon Whisper l’écoute et l’écrit. `fluide: true` double la cadence (24 → 48 images/s) : FFmpeg invente les images intermédiaires, sans modèle à télécharger.

**Fondus, titre et générique** : toujours dans `monter_film`. `transition_secondes` met un fondu enchaîné entre les scènes (chaque fondu raccourcit le film de sa durée), `fondu_debut_secondes` et `fondu_fin_secondes` ouvrent et ferment le film au noir, `titre` affiche un titre (et une petite ligne dessous) pendant les premières secondes, et `generique` ajoute un écran noir à la fin avec tes lignes, par exemple « Un film de … ».

**Musique de fond** : dans `monter_film`, `musique` ajoute un fichier de musique que tu possèdes (`audio_path`), avec son `volume` (0.3 par défaut, pour entendre les voix), un fondu au début et à la fin, et une boucle si la chanson est plus courte que le film. Avec `titre` (et `artiste`), une petite étiquette s’affiche dans un coin, comme sur les réseaux sociaux : le titre défile s’il est long, et `pochette_path` y ajoute l’image de la pochette. L’outil ne télécharge aucune musique ni aucune pochette : il utilise seulement tes fichiers. Afficher le titre ne donne pas le droit d’utiliser une chanson ; pour publier un film, prends une musique libre de droits ou la tienne.

**Mode parallèle** : `lancer_animation` démarre la vidéo et répond tout de suite avec un numéro ; `recuperer_video` va la chercher quand elle est prête. Idéal pour les clips de 4 secondes et plus, ou pour enchaîner plusieurs scènes.

**Suivi des vidéos (pensé pour Kimi et les IA pressées)** : une vidéo de 5 secondes prend 2 à 4 minutes, mais certaines IA abandonnent un outil qui ne répond pas après environ une minute. Alors :
- `animer_image` attend au plus 50 secondes (`ANIMER_ATTENTE_MAX_S`). Si la vidéo n’est pas prête, il répond avec `statut: en_cours`, un numéro et `prochaine_action` ;
- `recuperer_video` indique où en est la vidéo (en calcul ou en attente dans la file, temps écoulé, temps qui reste, pourcentage estimé) et redit à l’IA quoi faire ensuite ;
- les numéros sont gardés sur le disque (`Vidéos/3-2-1-action/.taches`) : même si l’IA relance l’outil en plein calcul, la vidéo se retrouve.
- une vidéo calculée ne se perd pas : si l’outil s’arrête pendant qu’une vidéo se calcule (ou avant qu’elle soit récupérée), il laisse ComfyUI en marche ; au redémarrage, l’outil reprend ce ComfyUI et l’éteindra plus tard, quand il n’y aura plus de travail ;
- `monter_film` fait pareil pour les longs montages : au-delà de 50 secondes, il répond avec un numéro, et `recuperer_video` va chercher le film.

**Démarrage automatique** : comme Tor dans un navigateur, l’outil lance ComfyUI **tout seul, caché en arrière-plan**, quand une vidéo est demandée et que ComfyUI ne répond pas. Il trouve l’installation de Comfy Desktop sans réglage, attend qu’elle soit prête (30 à 60 s la première fois), puis fait la vidéo.
- Il l’arrête après 20 minutes sans travail (jamais pendant un calcul), ou quand l’IA ferme l’outil, pour libérer la carte graphique.
- Un ComfyUI que **tu** as ouvert à la main n’est jamais arrêté.
- Réglages dans `.env` : `COMFYUI_DEMARRAGE_AUTO` (oui/non), `COMFYUI_ARRET_INACTIF_MIN` (0 = jamais), `COMFYUI_DEMARRAGE_MAX_S`, et `COMFYUI_PYTHON` / `COMFYUI_MAIN` / `COMFYUI_ARGS` pour une autre installation de ComfyUI.
- `verifier_configuration` montre ce qui a été trouvé (`demarrage_auto_comfyui`).

**Brancher dans l’application Claude (Windows)** : `npm run installer` (voir « Connexion aux IA »), ou `node scripts/brancher-claude.cjs`, puis redémarrer Claude. `node scripts/verifier-claude.cjs` aide au diagnostic.

Pour utiliser fal.ai à la place (payant), mets `VIDEO_BACKEND=fal` et `FAL_KEY` dans `.env`.

## Voix et montage (gratuit, sur ton ordinateur)

`faire_parler`, `lister_voix` et `monter_film` n’utilisent aucun service payant : les voix sont faites par **Piper** et le montage par **FFmpeg**, tous deux sur ta machine.

1. Installe Piper : `python -m pip install piper-tts`
2. Installe FFmpeg (Windows) : `winget install Gyan.FFmpeg`, puis rouvre le terminal.
3. Crée le dossier `voix/` à la racine du projet et mets-y des voix françaises de Piper (fichiers `.onnx` **et** `.onnx.json` du même nom), par exemple `fr_FR-siwis-medium`, `fr_FR-tom-medium`, `fr_FR-gilles-low` ou `fr_FR-upmc-medium`, téléchargées depuis le dépôt Hugging Face `rhasspy/piper-voices`.
4. Dans un chat, demande `lister_voix` : chaque voix apparaît sous son nom court (`siwis`, `tom`, `gilles`, `upmc`…).

Exemple de demande : « Monte un film avec ces 3 scènes ; le reporter dit “Attention !” avec la voix gilles à 0,3 seconde, puis le hacker répond avec la voix tom, un peu plus grave. » Le film terminé est enregistré dans `Vidéos/3-2-1-action` et revient dans le chat.

Les voix ne sont pas incluses dans le dépôt (`voix/` est ignoré par Git) : chacun télécharge celles qu’il veut.

## Whisper : ta voix et les sous-titres (gratuit, sur ton ordinateur)

1. Installe Whisper : `python -m pip install faster-whisper` (le modèle choisi se télécharge tout seul la première fois).
2. Demande `lister_micros` pour voir tes micros ; mets le bon dans `MICRO=` du `.env` si ce n’est pas le premier.
3. Exemples de demandes :
   - « Enregistre ma voix 8 secondes » → bips 3, 2, 1, tu parles, tu reçois le `.wav` et le texte.
   - « Mets ma voix sur le lutin, plus aiguë » → `monter_film` avec `audio_path` = ton enregistrement et `hauteur: 1.3`.
   - « Mets des sous-titres sur ce film » → `transcrire` avec `sous_titres_sur_video: true`.

Whisper essaie la carte graphique et passe au processeur si elle ne marche pas. Réglages dans `.env` : `WHISPER_MODELE` (`small` par défaut, `medium` ou `large-v3` plus précis), `WHISPER_LANGUE`, `WHISPER_APPAREIL`.

## Cloner ta voix (gratuit, sur ton ordinateur)

Avec `cloner_voix`, ton personnage parle **avec ta voix** sans que tu t’enregistres à chaque réplique. Le modèle est **Qwen3-TTS** (Alibaba, licence Apache 2.0) : il apprend une voix en quelques secondes et parle français.

1. Installe-le une fois (environnement Python séparé, PyTorch pour RTX 50xx) :
   `powershell -ExecutionPolicy Bypass -File scripts\installer-clonage.ps1`
2. `npm run build`, puis redémarre Claude.
3. Mets un enregistrement clair de ta voix (3 à 15 s, sans musique) dans `sons\`, par exemple `voix-alex-blague.wav`.
4. Demande : « Clone ma voix avec voix-alex-blague et fais-lui dire : Joyeux Noël tout le monde ! »
   → un `.wav` à mettre sur un personnage avec `faire_parler_personnage` (`audio_path`) ou `monter_film`.

- Whisper trouve tout seul le texte de ton enregistrement : ça rend la voix plus ressemblante.
- `qualite: "rapide"` (modèle 0.6B, léger) par défaut, `qualite: "qualite"` (1.7B, ~8 Go de carte) pour mieux.
- Le premier essai télécharge le modèle (environ 2,5 Go en rapide, 4,5 Go en qualité).

> ⚠️ Clone seulement **ta propre voix**, ou celle d’une personne qui t’a donné sa permission. Ne t’en sers jamais pour te faire passer pour quelqu’un.

## 🧰 Kit d’installation

### Ce qu’il faut

| | |
| --- | --- |
| Système | Windows 11 (testé), macOS et Linux pour la voix et le montage |
| Logiciels | [Node.js](https://nodejs.org) 22 LTS ou plus, [Git](https://git-scm.com), [Comfy Desktop](https://www.comfy.org/download) |
| Une IA compatible MCP | Claude (application de bureau), Kimi, ChatGPT Codex ou Cursor |

### Matériel nécessaire

L’outil est gratuit, mais c’est **ton ordinateur** qui fait le calcul. Voici le kit minimum, celui sur lequel tout a été construit et testé :

| | Kit minimum (testé) | Kit plus puissant |
| --- | --- | --- |
| Carte graphique | **NVIDIA avec 8 Go de mémoire vidéo** (RTX 5060) | NVIDIA avec 12 à 24 Go |
| Mémoire vive | 32 Go | 32 Go ou plus |
| Espace disque libre | environ **40 Go**, sur un SSD (ComfyUI ≈ 10 Go, modèle vidéo ≈ 18 Go, modèle d’images ≈ 12 Go) | pareil |
| Ce que ça change | tout fonctionne | **les mêmes films, juste plus vite** |

Un ordinateur plus puissant ne débloque rien de plus : l’outil fait exactement les mêmes images et les mêmes films. Il attend seulement moins longtemps.

Temps mesurés sur le kit minimum (RTX 5060, 8 Go) :

| | Temps |
| --- | --- |
| Créer une image | environ 20 secondes |
| Clip de 5 secondes | environ 3 min 30 |
| Brouillon (3 secondes) | environ 1 min 30 |
| Film d’une minute (11 clips + montage) | environ 40 minutes, sans rien toucher |
| Voix, montage, sous-titres, musique | quelques secondes à quelques minutes |

À savoir :
- **Sans carte graphique NVIDIA**, la voix (Piper), le montage, les sous-titres, la musique et `extraire_image` marchent quand même, sur n’importe quel ordinateur récent. Seules les images et les animations ont besoin de la carte (ou du mode payant fal.ai).
- Pas testé : moins de 8 Go de mémoire vidéo, 16 Go de mémoire vive, les cartes AMD ou Intel, et les Mac pour la vidéo. Ça ne veut pas dire que ça ne marche pas, seulement que personne ne l’a encore essayé.
- Les options facultatives prennent un peu plus de place : Whisper (≈ 0,5 Go) et le clonage de voix (plusieurs Go).

### Option 1 — Ton IA l’installe pour toi

Colle cette phrase dans une IA qui a accès à ton ordinateur :

```text
Installe l’outil 3-2-1-action en suivant https://github.com/alexmarceauprevost812-source/3-2-1-action-/blob/main/INSTALL-IA.md
```

Elle te demande la permission avant chaque étape.

### Option 2 — À la main, en 5 étapes

Dans PowerShell :

**1. Télécharger l’outil**
```powershell
cd $HOME
git clone https://github.com/alexmarceauprevost812-source/3-2-1-action-.git
cd 3-2-1-action-
```

**2. Installer et compiler**
```powershell
npm ci
npm run build
```

**3. Créer les réglages** (mode local gratuit par défaut, aucune clé à mettre)
```powershell
Copy-Item .env.example .env
```

**4. Installer le moteur vidéo** : installe [Comfy Desktop](https://www.comfy.org/download), puis ouvre `workflows/animation-locale.json` dedans une fois pour qu’il télécharge les modèles manquants (Wan 2.2 5B). Pour faire parler les personnages, suis la section « Personnage qui parle » de [`workflows/README.md`](workflows/README.md). Tu n’auras plus besoin d’ouvrir Comfy Desktop ensuite : l’outil le démarre tout seul.

**5. Brancher tes IA**
```powershell
npm run installer
```
Il trouve tes IA et demande « oui / non » pour chacune (voir [Connexion aux IA](#connexion-aux-ia)). Redémarre ensuite les IA branchées.

**Vérifier :** demande à ton IA *« Vérifie la configuration de 3-2-1-action »*. Tu dois voir `"moteur_video": "local"` et `"demarrage_auto_comfyui": { "actif": true }`.

### Options (gratuites, sur ton ordinateur)

| Pour… | Commande |
| --- | --- |
| Les voix et le montage (Piper + FFmpeg) | voir [Voix et montage](#voix-et-montage-gratuit-sur-ton-ordinateur) |
| Transcrire ta voix et les sous-titres (Whisper) | `python -m pip install faster-whisper` |
| Cloner ta voix (Qwen3-TTS) | `powershell -ExecutionPolicy Bypass -File scripts\installer-clonage.ps1` |

### Mettre à jour

```powershell
cd $HOME\3-2-1-action-
git pull
npm ci
npm run build
```

Puis arrête l’ancienne version de l’outil : ton IA la relance toute seule avec le nouveau code (sinon, redémarre l’IA).
```powershell
Get-CimInstance Win32_Process -Filter "name='node.exe'" | Where-Object CommandLine -like '*3-2-1-action*' | ForEach-Object { Stop-Process -Id $_.ProcessId }
```

> Fermer la fenêtre de l’IA ne suffit pas toujours : certaines applications gardent l’outil ouvert en arrière-plan.

> **Nouvel outil ajouté** (par exemple `creer_image`) ? Arrêter l’outil ne suffit pas : l’IA garde en mémoire la liste des outils de son démarrage. Ferme l’IA **au complet** (Gestionnaire des tâches → Fin de tâche sur toutes ses lignes), rouvre-la, puis ouvre une **nouvelle conversation**.

### Désinstaller

`npm run installer` a gardé une copie de chaque fichier modifié (`.sauvegarde-<date>`) : remets-la à la place, ou enlève l’entrée `3-2-1-action` de la configuration MCP de ton IA, puis supprime le dossier `3-2-1-action-`.

### Réglages (`.env`)

Ne publie jamais ton fichier `.env`.

- `VIDEO_BACKEND` : `local` (gratuit, par défaut) ou `fal` (payant).
- `COMFYUI_URL`, `COMFYUI_WORKFLOW` : adresse de ComfyUI et workflow exporté.
- `COMFYUI_DEMARRAGE_AUTO`, `COMFYUI_ARRET_INACTIF_MIN`, `COMFYUI_DEMARRAGE_MAX_S` : démarrage automatique de ComfyUI (voir [Mode local gratuit](#mode-local-gratuit-par-défaut)).
- `COMFYUI_PYTHON`, `COMFYUI_MAIN`, `COMFYUI_ARGS` : pour une installation de ComfyUI autre que Comfy Desktop.
- `COMFYUI_DOSSIER_ENTREE` : dossier `input` de ComfyUI, pour effacer l’image envoyée après chaque vidéo (facultatif).
- `ANIMER_ATTENTE_MAX_S` : combien de secondes `animer_image` attend la vidéo avant de répondre avec un numéro de suivi (50 par défaut ; `0` = attendre jusqu’à la fin).
- `SORTIE_VIDEOS` : dossier où les vidéos et les films sont gardés (par défaut `Vidéos/3-2-1-action`).
- `PIPER_PYTHON`, `PIPER_VOIX` : Python qui a Piper, et voix par défaut.
- `FFMPEG` : chemin de FFmpeg si la commande `ffmpeg` n’est pas trouvée.
- `FAL_KEY`, `FAL_VIDEO_MODEL` : animation payante avec fal.ai (mode `fal` seulement).
- `GEMINI_API_KEY`, `GEMINI_VIDEO_MODEL` : analyse vidéo et audio avec Google Gemini.

Les services payants sont facultatifs. Sans clé, l’outil le dit et ne fabrique jamais de faux résultat.

## Connexion aux IA

Après `npm run build`, l’installateur trouve les IA de ton ordinateur et y branche l’outil :

```bash
npm run installer
```

- Il reconnaît **Claude** (application de bureau), **Kimi Code** (terminal et app Kimi Code, `~/.kimi-code/mcp.json`), **Kimi Work** (mode Work de l’app Kimi, `%APPDATA%\kimi-desktop\…\home\mcp.json`), **ChatGPT Codex** (`~/.codex/config.toml`) et **Cursor**.
- Il demande **« oui / non » pour chaque IA**, garde les autres serveurs MCP déjà là et fait une **sauvegarde** de chaque fichier avant de le modifier.
- `npm run installer -- --liste` montre le plan sans rien changer.
- `npm run installer -- --pour kimi,claude` branche directement les IA nommées (c’est ce que fait une IA après ton « oui »).
- À la fin, il démarre l’outil et vérifie qu’il répond.
- Il écrit aussi le dossier de sortie en entier, et pour **Kimi** il désactive l’image et la vidéo dans la réponse (Kimi les refuse avec « invalid request ») : l’IA reçoit alors seulement le chemin du fichier.

Redémarre ensuite l’IA branchée.

### Kimi (plugin)

Le dépôt contient aussi un paquet de plugin `kimi.plugin.json`, une compétence et une commande, pour l’installer comme plugin Kimi.

### Autres clients MCP locaux

```bash
npm run config:mcp
```

Cette commande affiche la configuration avec les chemins absolus de ta machine, à coller dans la configuration MCP de ton client. Le serveur stdio se lance avec `npm run mcp`.

### ChatGPT et connecteurs MCP distants

Un transport HTTP MCP sans état est inclus :

```bash
npm run mcp:http
```

Le point d’accès local est `http://127.0.0.1:3100/mcp`. Pour un connecteur distant, il faut le déployer derrière une adresse HTTPS sécurisée et ajouter l’authentification adaptée à ton environnement. **N’expose pas directement ce serveur local sur Internet.** La disponibilité des connecteurs dépend du produit, de l’offre et des réglages de l’IA utilisée.

## Vérification

```bash
npm run check
```

Les tests ouvrent une vraie connexion MCP stdio, vérifient la liste des outils, simulent ComfyUI et testent le montage avec FFmpeg (ce test est sauté si FFmpeg n’est pas installé). Ils ne lancent aucune génération payante.

## Limites connues

Mesuré sur une RTX 5060 de 8 Go, en décembre 2026 :

- **Lent, mais gratuit** : environ 3 min 30 par clip de 5 secondes, et **environ 1 h 10 pour un film d’une minute** (12 plans, aperçus et corrections compris). Une carte plus puissante va plus vite.
- **8 Go de carte graphique au minimum** pour la vidéo. Une IA locale (Ollama) et ComfyUI ne doivent pas calculer en même temps sur une carte de 8 Go.
- **Le modèle vidéo (Wan 2.2 TI2V 5B) a ses défauts** : un personnage peut se déformer, un objet inattendu peut apparaître (une flamme, un bras en trop), un détail peut changer de couleur (un œil jaune). C’est pour ça qu’existe « Ajuster le tir » : l’aperçu permet de repérer ces plans et de les corriger avant le calcul final.
- **Les aperçus coûtent environ 15 % de temps en plus** quand le plan est bon du premier coup. Ils deviennent rentables dès qu’environ 1 plan sur 5 est raté.
- **Testé surtout sur Windows 11** avec Claude, Kimi Work et un modèle local. Branché dans ChatGPT Codex, mais pas encore testé jusqu’au bout dans Codex.
- **Le site chatgpt.com ne peut pas utiliser l’outil** : il ne voit pas les serveurs qui tournent seulement sur ton ordinateur.

Autres limites :

- La fluidité, la cohérence du sujet et la qualité dépendent du modèle choisi et de l’image source. Le projet ne garantit ni 60 FPS ni un résultat cinématographique parfait.
- L’analyse est une perception automatique de la vidéo et de l’audio, pas une expérience humaine de cinéma.
- Les URL réseau privées, les URL non HTTPS et les fichiers trop volumineux sont refusés.
- Un fichier de sortie existant n’est jamais écrasé.

## Auteur

Créé par **Alex Marceau Prevost** ([@alexmarceauprevost812-source](https://github.com/alexmarceauprevost812-source)).

## Sécurité

Pour signaler un problème de sécurité, lis [SECURITY.md](SECURITY.md).

## Licence

MIT — Copyright (c) 2026 Alex Marceau Prevost. Tu peux utiliser, modifier et partager l’outil, à condition de garder cette mention.

Les modèles, les voix et les programmes utilisés par l’outil ont leurs propres licences : voir [Licences et crédits](docs/LICENCES-ET-CREDITS.md).
