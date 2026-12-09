# 3, 2, 1… Action !

**Outil MCP pour les IA compatibles — pas une application.** Il permet à une IA de transformer une image en vraie vidéo et d’analyser une vidéo complète avec son audio, directement depuis une conversation.

## Outils exposés

| Outil | Fonction |
| --- | --- |
| `animer_image` | Génère une vidéo de 5 secondes par défaut à partir d’une image et d’une description de mouvement, gratuitement avec l’IA locale (ou fal.ai en option). Durées acceptées : 3 à 15 secondes. |
| `regarder_video` | Produit un résumé, une chronologie, les mouvements, les changements de scène, les sons et les incertitudes. |
| `questionner_video` | Répond à une question précise sur une vidéo ou un moment donné. |
| `lancer_animation` | Démarre une animation locale en arrière-plan et répond tout de suite avec un numéro. |
| `recuperer_video` | Va chercher la vidéo d’un numéro donné par `lancer_animation` (ou dit qu’elle n’est pas prête). |
| `faire_parler` | Lit un texte avec une voix locale gratuite (Piper) et, si on donne une vidéo, colle la voix dessus au bon moment. |
| `lister_voix` | Liste les voix installées dans le dossier `voix/` et leurs locuteurs. |
| `monter_film` | Colle plusieurs scènes bout à bout (même taille, même cadence) et place les répliques au bon moment, avec voix, hauteur, vitesse et volume au choix. |
| `verifier_configuration` | Indique quels services sont configurés, sans révéler de clé. |

L’outil accepte un **chemin local absolu** ou une **URL HTTPS publique**. Pour une image locale, le fichier est transmis au service de génération. Pour une vidéo, le fichier complet est transmis au modèle multimodal : l’outil ne remplace pas la vidéo par quelques captures.

## Mode local gratuit (par défaut)

Par défaut, `animer_image` ne paie rien : il envoie l’image à **ComfyUI**, qui fait tourner un modèle vidéo libre sur **ta propre carte graphique**. La vidéo terminée est enregistrée dans `Vidéos/3-2-1-action` **et renvoyée directement dans la réponse de l’outil**, pour qu’elle revienne dans le chat de l’IA.

```
Toi (chat) → IA → outil MCP 3-2-1-action → ComfyUI → ta carte graphique → vidéo MP4 → retour dans le chat
```

1. Installe ComfyUI et un modèle image-vers-vidéo libre (LTX-Video, Wan…).
2. Prépare `workflows/animation-locale.json` en suivant `workflows/README.md`.
3. Lance ComfyUI, puis demande une vidéo depuis le chat.

Un workflow prêt à l’emploi pour **Wan 2.2 5B** (image vers vidéo, 480 × 832, testé sur une RTX 5060 de 8 Go) est fourni dans `workflows/animation-locale.json`.

**Formats** : `format` vaut `vertical` (480 × 832, par défaut), `horizontal` (832 × 480, idéal pour deux personnages côte à côte) ou `carre` (640 × 640). Pour un film, garde le même format pour toutes les scènes et donne la même taille à `monter_film`.

**Mode parallèle** : `lancer_animation` démarre la vidéo et répond tout de suite avec un numéro ; `recuperer_video` va la chercher quand elle est prête. Idéal pour les clips de 4 secondes et plus, ou pour enchaîner plusieurs scènes.

**Brancher dans l’application Claude (Windows)** : `node scripts/brancher-claude.cjs`, puis redémarrer Claude. `node scripts/verifier-claude.cjs` aide au diagnostic.

Pour utiliser fal.ai à la place (payant), mets `VIDEO_BACKEND=fal` et `FAL_KEY` dans `.env`.

## Voix et montage (gratuit, sur ton ordinateur)

`faire_parler`, `lister_voix` et `monter_film` n’utilisent aucun service payant : les voix sont faites par **Piper** et le montage par **FFmpeg**, tous deux sur ta machine.

1. Installe Piper : `python -m pip install piper-tts`
2. Installe FFmpeg (Windows) : `winget install Gyan.FFmpeg`, puis rouvre le terminal.
3. Crée le dossier `voix/` à la racine du projet et mets-y des voix françaises de Piper (fichiers `.onnx` **et** `.onnx.json` du même nom), par exemple `fr_FR-siwis-medium`, `fr_FR-tom-medium`, `fr_FR-gilles-low` ou `fr_FR-upmc-medium`, téléchargées depuis le dépôt Hugging Face `rhasspy/piper-voices`.
4. Dans un chat, demande `lister_voix` : chaque voix apparaît sous son nom court (`siwis`, `tom`, `gilles`, `upmc`…).

Exemple de demande : « Monte un film avec ces 3 scènes ; le reporter dit “Attention !” avec la voix gilles à 0,3 seconde, puis le hacker répond avec la voix tom, un peu plus grave. » Le film terminé est enregistré dans `Vidéos/3-2-1-action` et revient dans le chat.

Les voix ne sont pas incluses dans le dépôt (`voix/` est ignoré par Git) : chacun télécharge celles qu’il veut.

## Installation

Prérequis : Node.js 20.19 ou plus récent.

```bash
git clone https://github.com/alexmarceauprevost812-source/3-2-1-action-.git
cd 3-2-1-action-
npm ci
npm run build
```

Copie ensuite `.env.example` vers `.env` et renseigne les clés dans ton environnement local. Ne publie jamais ce fichier `.env`.

- `VIDEO_BACKEND` : `local` (gratuit, par défaut) ou `fal` (payant).
- `COMFYUI_URL`, `COMFYUI_WORKFLOW` : adresse de ComfyUI et workflow exporté.
- `FAL_KEY` : animation image-vers-vidéo avec fal.ai (mode `fal` seulement).
- `GEMINI_API_KEY` : analyse vidéo et audio avec Google Gemini.
- `FAL_VIDEO_MODEL` et `GEMINI_VIDEO_MODEL` : modèles remplaçables sans modifier le code.
- `COMFYUI_DOSSIER_ENTREE` : dossier `input` de ComfyUI, pour effacer l’image envoyée après chaque vidéo (facultatif).
- `SORTIE_VIDEOS` : dossier où les vidéos et les films sont gardés (par défaut `Vidéos/3-2-1-action`).
- `PIPER_PYTHON`, `PIPER_VOIX` : Python qui a Piper, et voix par défaut.
- `FFMPEG` : chemin de FFmpeg si la commande `ffmpeg` n’est pas trouvée.

Ces services externes peuvent entraîner des frais. Sans clé, l’outil le signale et ne fabrique pas de faux résultat.

## Connexion aux IA

### Kimi

Le dépôt contient un paquet de plugin `kimi.plugin.json`, une compétence et une commande. Après installation du plugin, les demandes en langage naturel sont dirigées vers les outils MCP.

### Claude et autres clients MCP locaux

Après `npm run build`, lance :

```bash
npm run config:mcp
```

Cette commande affiche la configuration avec les chemins absolus de ta machine. Ajoute le serveur affiché dans la configuration MCP du client, puis remplace les deux indications par tes clés dans les variables d’environnement. Ne colle pas les clés dans une conversation.

Le serveur stdio se lance avec :

```bash
npm run mcp
```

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

## Limites

- La fluidité, la cohérence du sujet et la qualité dépendent du modèle choisi et de l’image source. Le projet ne garantit ni 60 FPS ni un résultat cinématographique parfait.
- L’analyse est une perception automatique de la vidéo et de l’audio, pas une expérience humaine de cinéma.
- Les URL réseau privées, les URL non HTTPS et les fichiers trop volumineux sont refusés.
- Un fichier de sortie existant n’est jamais écrasé.

## Licence

MIT
