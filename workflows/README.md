# Workflow pour l’IA locale (ComfyUI)

3-2-1-action ne contient pas de modèle vidéo : il pilote **ComfyUI**, qui fait tourner le modèle sur ta carte graphique. Le lien entre les deux, c’est un fichier de workflow.

## Préparer le fichier `animation-locale.json`

1. Dans ComfyUI, ouvre un workflow **image-vers-vidéo** qui fonctionne déjà (par exemple un modèle LTX-Video ou Wan). Lance-le une fois à la main pour vérifier qu’il produit bien une vidéo.
2. Remplace les valeurs par ces marqueurs, tels quels :

| Marqueur | Où le mettre |
| --- | --- |
| `__IMAGE__` | Champ `image` du nœud **Load Image** |
| `__PROMPT__` | Texte du prompt positif |
| `__NEGATIVE__` | Texte du prompt négatif (facultatif) |
| `__FRAMES__` | Nombre d’images / longueur (facultatif) |
| `__FPS__` | Images par seconde (facultatif) |
| `__SEED__` | Graine (facultatif) |
| `__LARGEUR__` | Largeur de la vidéo, selon `format` (facultatif) |
| `__HAUTEUR__` | Hauteur de la vidéo, selon `format` (facultatif) |

3. Menu **Workflow → Export (API)**. Enregistre le fichier ici sous le nom `animation-locale.json`.
4. Le workflow doit finir par un nœud qui **enregistre la vidéo** (MP4 de préférence).

Vérifie ensuite avec l’outil `verifier_configuration`, puis demande une vidéo depuis le chat.

## Carte graphique de 8 Go

Garde une résolution modeste (environ 512 à 768 px de large) et 5 secondes. Si ComfyUI manque de mémoire, baisse d’abord la résolution, puis la durée.
