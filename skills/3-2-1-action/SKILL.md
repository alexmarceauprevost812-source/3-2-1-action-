---
name: 3-2-1-action
description: Crée une image, l’anime en vraie vidéo fluide, monte un film de plusieurs clips, regarde une vidéo complète avec son audio ou répond à une question temporelle sur une vidéo. À utiliser quand la demande concerne image-vers-vidéo, mouvement, animation, cinéma, chronologie ou compréhension vidéo.
---

# 3, 2, 1… Action !

Utilise directement les outils MCP `3-2-1-action`. Ne crée pas de diaporama et ne prétends jamais avoir généré ou regardé une vidéo sans avoir reçu un résultat réussi de l’outil.

## Avant la première utilisation

Appelle `verifier_configuration` si une demande échoue ou si l’utilisateur veut vérifier l’installation. Ne demande jamais la valeur d’une clé API dans le chat : indique seulement la variable d’environnement à configurer.

## Animer une image

1. Résous l’image jointe vers son chemin local absolu. Une URL HTTPS publique est aussi acceptée.
2. Transforme la demande en description précise du sujet, des actions, du mouvement de caméra, du rythme et de l’ambiance. Ne change pas l’intention de l’utilisateur.
3. Appelle `animer_image` avec `image_path` ou `image_url`, jamais les deux. Utilise `duree: 5` sauf demande contraire.
4. Si l’utilisateur demande un fichier local, fournis un `output_path` absolu se terminant par `.mp4` et qui n’existe pas déjà.
5. En mode local, la génération prend plusieurs minutes : préviens l’utilisateur. La vidéo revient dans la réponse de l’outil et une copie est gardée dans `Vidéos/3-2-1-action`. Si ComfyUI est éteint, l’outil le démarre tout seul (30 à 60 s de plus la première fois).
6. Après succès, donne l’URL ou le fichier réellement retourné. Ne promets pas un nombre d’images par seconde non mesuré.
7. Limite du modèle local : il anime bien 1 à 4 sujets assez gros. Une image pleine de petits sujets (une grille de 60 emojis, une foule) fond en taches après 2 secondes. Dans ce cas, préviens l’utilisateur et propose d’animer un sujet ou un petit groupe à la fois (image recadrée), puis d’assembler les clips.

## Vidéos longues : lancer puis récupérer

- Pour 4 secondes et plus, utilise `lancer_animation` (ou `faire_parler_personnage`) : la réponse donne un `numero` et `temps_estime_secondes`.
- Appelle ensuite `recuperer_video` avec ce `numero` et `attente_secondes: 100`. Tant que `statut` vaut `en_cours`, rappelle-le simplement (suis `prochaine_action`). Une vidéo de 5 s prend souvent 2 à 4 minutes : c’est normal.
- Ne relance jamais la même vidéo pour « vérifier », et n’annonce pas de résultat avant `statut: termine`. Le numéro reste valide même si l’outil redémarre.

## Brouillon rapide

Avant un clip important (une action précise, un film), propose un brouillon : `brouillon: true` donne une vidéo de 3 s au plus, en pleine taille, en environ 1 min 15 au lieu de 3 min 30. Si le mouvement plaît, relance sans brouillon pour la vraie version.

## Scènes longues : enchaîner les clips

Un clip local dure 15 s au plus. Pour une scène plus longue sans coupure :
1. Anime l’image de départ (clip 1).
2. `extraire_image` avec `video_path` = clip 1 (moment « fin » par défaut) donne la dernière image.
3. Anime cette image (clip 2), avec le **même format**, en décrivant la suite de l’action.
4. Recommence au besoin, puis colle les clips dans l’ordre avec `monter_film`.
N’utilise pas l’image de départ originale pour le clip 2 : le personnage sauterait en arrière.

## Faire un film (méthode des images clés)

Quand l’utilisateur demande un film ou une action précise (« il prend le bâton », « elle ouvre la porte »), n’enchaîne pas seulement des clips au hasard : le modèle bouge peu et dérive. Suis cette méthode, testée sur un film d’une minute :

1. **Plan** : découpe l’histoire en étapes de 5 secondes et annonce-le à l’utilisateur (une ligne par étape).
2. **Images clés** : crée une image par étape avec `creer_image`, en gardant la **même `graine`**, le même `format` et la même description du personnage et du décor. Change seulement la pose ou l’action. Montre-les à l’utilisateur avant d’animer.
3. **Brouillon** (facultatif) : pour une action risquée, teste-la d’abord avec `brouillon: true`.
4. **Clips** : pour chaque paire d’images clés, appelle `lancer_animation` avec `image_path` = image clé N et `image_fin_path` = image clé N+1. Le mouvement est forcé et chaque clip finit exactement où le suivant commence. Tu peux lancer tous les clips à la suite : ils attendent dans la file, puis récupère-les un par un avec `recuperer_video`.
5. **Pauses** : pour un moment calme, utilise la même image en début et en fin.
6. **Montage** : colle les clips dans l’ordre avec `monter_film` (même `largeur`, `hauteur_video` et `images_par_seconde` que les clips), ajoute les répliques, et donne un `output_path`. Ajoute `sous_titres: true` si l’utilisateur veut lire les répliques à l’écran, et `fluide: true` pour un mouvement plus doux (48 images/s).

**Raccourci : `faire_film`.** Une fois les images clés créées et montrées à l’utilisateur, fais les étapes 4 à 6 d’un seul appel : `faire_film` avec `plans: [{ image_path, prompt }, …]` (une entrée par image clé, dans l’ordre), le `format`, puis les options de montage (`repliques`, `musique`, `titre`, `generique`, `fluide`, `output_path`). L’outil répond tout de suite avec un `numero` : rappelle `recuperer_video` avec ce numéro tant que `statut` vaut `en_cours` (la réponse dit quel clip est en calcul). Préviens l’utilisateur du temps : environ 3 min 30 par clip. Garde les étapes à la main seulement si l’utilisateur veut voir et corriger chaque clip.

**Ajuster le tir sur un film : `faire_film` avec `apercu: true`.** Pour un film de plusieurs plans, c’est la façon la plus sûre. Chaque plan ne calcule d’abord que son début ; `recuperer_video` rend ensuite UNE planche (une ligne d’images par plan, ligne 1 = plan 1). Regarde chaque ligne : si un plan est raté (mauvais bras, mauvais geste, visage caché), appelle `continuer_film` avec `corrections: [{ plan, prompt }]` : seuls ces plans refont leur aperçu et la planche revient. Quand tout est bon, `continuer_film` sans corrections finit tous les plans à partir de leur aperçu et monte le film. Un plan raté coûte alors un aperçu (environ 1 min 40) au lieu d’un clip complet.

Prérequis : `image_fin_path` a besoin du nœud ComfyUI `Wan22FirstLastFrameToVideoLatent` (voir `workflows/README.md`, section « Début + fin »). Si le premier clip échoue en disant que ce nœud manque, ne relance pas les autres : explique à l’utilisateur comment l’installer et demande-lui la permission. S’il ne veut pas, prends le chemin de secours : enchaîne les clips avec `extraire_image` (section précédente), sans image de fin, en décrivant bien l’action de chaque clip.

Conseils :
- Deux images clés trop différentes (une explosion, puis une pose calme) donnent un clip où des objets disparaissent : ajoute une image clé entre les deux.
- **Coller deux vidéos différentes** : sors la dernière image de la première (`extraire_image`) et la première image de la deuxième (`moment: "debut"`), puis fais un clip de raccord avec `image_path` et `image_fin_path`. Colle les trois avec `monter_film`.
- Si la première vidéo finit sur un écran noir, coupe ce bout avec `garder_secondes` et prends l’image de raccord juste avant.
- Ajoute « static camera » au prompt quand le cadrage ne doit pas bouger, et mets dans `negative_prompt` ce qui ne doit pas apparaître (glitch, text, extra hands).
- Un film long peut être trop gros pour revenir dans la réponse de `monter_film` : il est quand même enregistré à `output_path`. Donne ce chemin à l’utilisateur.
- Finitions : `titre: { texte, sous_titre }` au début, `generique: { lignes: [...] }` à la fin, `fondu_debut_secondes` / `fondu_fin_secondes` (1 seconde suffit) et `transition_secondes` (0.5) entre des scènes qui ne s’enchaînent pas. N’utilise pas `transition_secondes` entre des clips faits avec des images clés : ils se suivent déjà sans coupure, et chaque fondu raccourcit le film.
- Musique de fond : `monter_film` avec `musique: { audio_path, titre, artiste, pochette_path }`. Utilise seulement un fichier que l’utilisateur a déjà sur son ordinateur : ne télécharge jamais une chanson ou une pochette pour lui. S’il veut publier le film, rappelle-lui en une phrase qu’afficher le titre ne donne pas les droits, et propose une musique libre de droits.
- Un long montage (film d’une minute, mode fluide) peut répondre `statut: en_cours` avec un `numero` : appelle `recuperer_video` avec ce numéro, sans relancer `monter_film`.

## Créer une image

- Quand l’utilisateur n’a pas d’image (un personnage, un décor), appelle `creer_image` avec une description précise (sujet, décor, style, lumière). L’anglais donne souvent de meilleurs résultats.
- Choisis le `format` selon la suite : `horizontal` pour un film en écran large, `vertical` pour un téléphone, `carre` sinon.
- Pour un personnage qui doit parler avec `faire_parler_personnage`, demande un visage de face, bouche fermée et bien visible.
- Pour l’animer ensuite, passe le `fichier_local` retourné comme `image_path` à `animer_image` ou `lancer_animation`.

## Regarder ou questionner une vidéo

- Pour une analyse générale, appelle `regarder_video` avec `video_path` ou `video_url`.
- Pour une question précise ou un segment temporel, appelle `questionner_video` avec la question et exactement une source.
- Présente la chronologie et les incertitudes retournées. Ne transforme pas une hypothèse du modèle en fait observé.
- L’outil envoie la vidéo au modèle multimodal ; il ne prétend pas créer une expérience humaine de cinéma.

## Voix réelle et transcription (Whisper)

- `enregistrer_voix` démarre l’enregistrement dès l’appel : dis d’abord à l’utilisateur de se préparer (bips 3, 2, 1 puis il parle). Choisis `secondes` un peu plus long que la réplique ; les silences sont coupés.
- Vérifie la transcription renvoyée avec ce que l’utilisateur voulait dire avant de monter le film.
- Pour sa vraie voix sur un personnage, utilise `monter_film` avec `repliques[].audio_path` et `hauteur` (1.3 lutin, 0.85 plus grave).
- `transcrire` donne le début et la fin de chaque phrase : sers-t’en pour placer les répliques et la musique, ou pour incruster des sous-titres.

## Limites et sécurité

- Le mode local (par défaut) est gratuit ; le mode fal.ai et l’analyse Gemini passent par des services externes et peuvent entraîner des frais.
- Ne lis que les fichiers multimédias fournis ou explicitement choisis par l’utilisateur.
- N’écrase jamais un fichier existant.
- Si une clé manque, explique la configuration nécessaire et ne fabrique pas de résultat de démonstration.
