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
| `__ETAPES__` | Champ `steps` du sampler : 20, ou 12 en mode brouillon (facultatif) |

3. Menu **Workflow → Export (API)**. Enregistre le fichier ici sous le nom `animation-locale.json`.
4. Le workflow doit finir par un nœud qui **enregistre la vidéo** (MP4 de préférence).

Vérifie ensuite avec l’outil `verifier_configuration`, puis demande une vidéo depuis le chat.

## Carte graphique de 8 Go

Garde une résolution modeste (environ 512 à 768 px de large) et 5 secondes. Si ComfyUI manque de mémoire, baisse d’abord la résolution, puis la durée.

## Début + fin (`animation-debut-fin.json`)

Ce workflow est le même que `animation-locale.json` (Wan 2.2 5B), mais il reçoit **deux images** : celle du début et celle de la fin. Il utilise le nœud communautaire **Wan22FirstLastFrameToVideoLatent** (stduhpf, licence GPL-3.0), à installer une seule fois :

1. Dans ComfyUI, ouvre **Manager → Custom Nodes Manager**, cherche `Wan22FirstLastFrameToVideoLatent` et installe-le.
   Sinon, dans le dossier `custom_nodes` de ComfyUI :
   `git clone https://github.com/stduhpf/ComfyUI--Wan22FirstLastFrameToVideoLatent.git`
2. Redémarre ComfyUI.
3. C’est tout : aucun nouveau modèle à télécharger, il réutilise `wan2.2_ti2v_5B_fp16.safetensors`, `wan2.2_vae.safetensors` et `umt5_xxl_fp8_e4m3fn_scaled.safetensors`.

Marqueur en plus : `__IMAGE_FIN__` (champ `image` du deuxième nœud **Load Image**). Pour utiliser un autre fichier, mets `COMFYUI_WORKFLOW_DEBUT_FIN` dans `.env`.

## Personnage qui parle (`parler-talkinghead.json`)

Utilisé par l’outil `faire_parler_personnage`. Il anime la tête et la bouche d’une image au rythme d’une voix, avec **talkinghead** (Ampixa, licence Apache 2.0) et ses nœuds ComfyUI (voidash/ComfyUI-talkinghead, Apache 2.0). Il est léger (environ 1 à 2 Go de mémoire vidéo).

1. Dans le dossier `custom_nodes` de ComfyUI :
   `git clone https://github.com/voidash/ComfyUI-talkinghead.git`
2. Installe ses dépendances **avec le Python de ComfyUI** :
   `<python de ComfyUI> -m pip install -r ComfyUI-talkinghead/requirements.txt`
3. Redémarre ComfyUI. Au premier rendu, les poids (environ 170 Mo) sont téléchargés depuis Hugging Face.

Conseils : une image avec un visage **de face**, les deux yeux et toute la bouche visibles, bouche fermée. Ça ne fonctionne pas sur un personnage sans visage (silhouette dans une capuche). Les vidéos sortent à 25 images par seconde.

Marqueurs : `__IMAGE__`, `__AUDIO__`, `__EMOTION__`, `__MOUVEMENT__`, `__SEED__`.

## Créer une image (`image-zimage-turbo.json`)

Utilisé par l’outil `creer_image`. Modèle : **Z-Image-Turbo** (Tongyi-MAI / Alibaba, licence Apache 2.0), 8 étapes seulement.

1. Dans Comfy Desktop : **Modèles** → cherche « Z-Image-Turbo : texte vers image » → **Télécharger les ressources et ouvrir** (environ 12 Go si tu as déjà l’encodeur `qwen_3_4b`).
2. Fichiers attendus : `z_image_turbo_bf16.safetensors` (diffusion_models), `qwen_3_4b.safetensors` (text_encoders), `ae.safetensors` (vae).
3. C’est tout : le workflow est déjà prêt dans ce dossier.

Marqueurs : `__PROMPT__`, `__LARGEUR__`, `__HAUTEUR__`, `__SEED__`. Pour un autre modèle d’image, mets `COMFYUI_WORKFLOW_IMAGE` dans `.env`.

Options de `creer_image` (aucun modèle de plus à télécharger) :

- `nombre` : jusqu’à 4 essais d’un coup, chacun avec sa graine (graine, graine+1…).
- `largeur` + `hauteur` : taille finale exacte, par exemple 256 × 256 pour une icône. Le modèle dessine en grand aux mêmes proportions, puis l’image est ramenée à la bonne taille.
- `fond_transparent` : enlève le fond uni autour du sujet (PNG transparent). Une zone de la même couleur enfermée dans le sujet est gardée.

## Retoucher une image (`image-zimage-retouche.json`)

Utilisé par l’outil `retoucher_image`. Mêmes modèles que `creer_image` : rien à télécharger de plus. L’image de départ est envoyée à ComfyUI, puis redessinée en partie ; `force` (0.1 à 1) règle à quel point elle change.

Ce n’est pas une retouche au pixel près : toute l’image est redessinée, donc de petits détails peuvent bouger.

Marqueurs : `__PROMPT__`, `__IMAGE__`, `__LARGEUR__`, `__HAUTEUR__`, `__FORCE__`, `__SEED__`. Pour un autre workflow, mets `COMFYUI_WORKFLOW_RETOUCHE` dans `.env`.

## Ajuster le tir : aperçu puis suite (`animation-apercu.json`)

Utilisé par `lancer_animation` avec `apercu=true`, puis par `continuer_animation`. Mêmes modèles que l’animation normale : rien à télécharger.

Le calcul de 20 étapes est coupé en deux envois :

1. **Aperçu** : les étapes 0 à N (N = `apercu_etape`, 6 par défaut), puis un seul pas « débruitage complet » qui montre ce que la vidéo va devenir. La vidéo d’aperçu est floue, mais c’est le vrai début du vrai calcul.
2. **Suite** (`continuer_animation`) : les étapes N à 20. Le début est exactement le même nœud, avec les mêmes entrées : ComfyUI le reprend de sa mémoire au lieu de le refaire, tant qu’aucun autre calcul n’est passé entre les deux.

Si le mouvement de l’aperçu est mauvais, `arreter_calcul` l’abandonne : on a dépensé environ la moitié du temps d’une vidéo au lieu de tout.

Ce workflow utilise le sampler `euler` (et non `uni_pc`) : avec lui, couper le calcul en deux donne le même résultat qu’un calcul d’un seul coup.

Marqueurs : ceux de l’animation, plus `__ETAPE_APERCU__` et `__ETAPE_APERCU_FIN__`. Les nœuds 71 à 74 sont la branche aperçu, 80 à 83 la branche suite ; l’outil enlève celle qui ne sert pas. Pour un autre workflow, mets `COMFYUI_WORKFLOW_APERCU` dans `.env`.

L’aperçu marche aussi avec une image de fin (`animation-apercu-debut-fin.json`, même nœud communautaire que « Début + fin ») : c’est la façon la plus sûre d’imposer un geste précis, et l’aperçu montre le chemin que la vidéo prend entre les deux images.
