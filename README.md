# 3, 2, 1… Action !

**Outil MCP pour les IA compatibles — pas une application.** Il permet à une IA de transformer une image en vraie vidéo et d’analyser une vidéo complète avec son audio, directement depuis une conversation.

## Outils exposés

| Outil | Fonction |
| --- | --- |
| `animer_image` | Génère une vidéo de 5 secondes par défaut à partir d’une image et d’une description de mouvement, gratuitement avec l’IA locale (ou fal.ai en option). Durées acceptées : 3 à 15 secondes. |
| `regarder_video` | Produit un résumé, une chronologie, les mouvements, les changements de scène, les sons et les incertitudes. |
| `questionner_video` | Répond à une question précise sur une vidéo ou un moment donné. |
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

**Mode parallèle** : `lancer_animation` démarre la vidéo et répond tout de suite avec un numéro ; `recuperer_video` va la chercher quand elle est prête. Idéal pour les clips de 4 secondes et plus, ou pour enchaîner plusieurs scènes.

**Brancher dans l’application Claude (Windows)** : `node scripts/brancher-claude.cjs`, puis redémarrer Claude. `node scripts/verifier-claude.cjs` aide au diagnostic.

Pour utiliser fal.ai à la place (payant), mets `VIDEO_BACKEND=fal` et `FAL_KEY` dans `.env`.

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

Les tests ouvrent une vraie connexion MCP stdio, vérifient la liste des outils et appellent le diagnostic. Ils ne lancent aucune génération payante.

## Limites

- La fluidité, la cohérence du sujet et la qualité dépendent du modèle choisi et de l’image source. Le projet ne garantit ni 60 FPS ni un résultat cinématographique parfait.
- L’analyse est une perception automatique de la vidéo et de l’audio, pas une expérience humaine de cinéma.
- Les URL réseau privées, les URL non HTTPS et les fichiers trop volumineux sont refusés.
- Un fichier de sortie existant n’est jamais écrasé.

## Licence

MIT
