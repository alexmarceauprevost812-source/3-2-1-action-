# Rapport REA — 2e opinion sur les descriptions des outils

Date : 12 décembre 2026 — branche `test` (à jour avec `main`, commit `22b115e`).
Cette étape ne fait que lire : aucun fichier de l'outil n'a été modifié.

## 1. Qui a répondu, au juste

- Le serveur MCP `rea` est bien branché dans Claude Code (même commande que dans Codex). Mais `rea` (paquet `rea-agents`) est un outil de **rétro-ingénierie** : il n'a aucune fonction pour poser une question à un modèle.
- La question a donc été posée directement au modèle local **`qwen35-heretic`** (2,5 Go), par Ollama. Réponse en 168 secondes. *Correction : ce rapport disait que ComfyUI était fermé. En fait, Comfy Desktop était ouvert sur le port 8189 ; seul le port 8188 avait été vérifié.*
- À savoir : l'Ollama qui tourne sur l'ordinateur (port 11434) ne voit **aucun modèle**. Son journal dit qu'il lit `C:\Users\Alexm\.ollama\models` (vide), alors que les modèles sont dans `D:\ollama\models`. Pour ce test, un deuxième Ollama temporaire a été démarré sur le port 11435 avec le bon dossier, puis arrêté. Aucun réglage n'a été changé.

## 2. La question posée

Le modèle a reçu le nom et la description exacte des 22 outils de `src/server.ts`, plus les paramètres de `faire_film`, `continuer_film` et `recuperer_video`. Il n'a **pas** reçu les paramètres des autres outils, ni `SKILL.md`.

> Tu es un nouvel utilisateur. Avec seulement ces descriptions, explique comment tu ferais un film de 3 plans avec aperçus et corrections. Qu'est-ce qui n'est pas clair, contradictoire ou manquant ?

## 3. La réponse de REA (qwen35-heretic), telle quelle

> Voici la procédure pour réaliser un film de 3 plans avec aperçus et corrections, basée strictement sur les descriptions fournies :
>
> ### Étapes de réalisation
>
> 1.  **Génération des images clés (Préparation)**
>     *   Utiliser `creer_image` pour générer les 3 images clés.
>     *   *Paramètres :* Définir la `largeur` et `hauteur` selon le format désiré (ex: 832x480), définir le `nombre` (1 par image), et s'assurer que la `graine` (seed) est identique pour garder le même personnage.
>
> 2.  **Lancement du film avec aperçus**
>     *   Utiliser `faire_film`.
>     *   *Paramètres :*
>         *   `plans` : Liste de 3 éléments. Chaque élément contient `image_path` (chemin de l'image générée), `prompt` (description du mouvement), `duree` (ex: 5s), et `negative_prompt`.
>         *   `format` : Ex: `horizontal 832×480`.
>         *   `enchainer` : `oui` (par défaut).
>         *   `aperçu` : `oui`.
>         *   `apercu_etape` : `6` (ou une valeur adaptée pour correspondre à la durée totale).
>     *   *Résultat attendu :* L'outil répondra avec un `numero` et indiquera que le film est en cours de calcul.
>
> 3.  **Récupération des aperçus**
>     *   Utiliser `recuperer_video` avec le `numero` reçu.
>     *   *Paramètres :* `attente_secondes` (ex: 100).
>     *   *Condition :* Attendre que la réponse indique `statut = apercus_prets`.
>
> 4.  **Vérification et correction (si nécessaire)**
>     *   Si un plan est satisfaisant : Passer directement à l'étape 5.
>     *   Si un plan est raté : Utiliser `continuer_film`.
>     *   *Paramètres :*
>         *   `numero` : Le numéro du film.
>         *   `corrections` : Liste contenant uniquement le plan raté. Chaque item de la liste doit avoir `plan` (ex: 2), `prompt` (nouvelle description), `negative_prompt`, et éventuellement `graine`.
>
> 5.  **Finalisation du film**
>     *   Si tous les plans sont bons (ou après les corrections), lancer une dernière fois `recuperer_video` avec le même `numero`.
>     *   Attendre que `statut` change de `en_cours` à `prêt` (ou similaire) et récupérer le film final.
>
> ---
>
> ### Ce qui n'est pas clair, contradictoire ou manquant
>
> Voici les points problématiques identifiés dans les descriptions :
>
> 1.  **Contradiction sur le paramètre `duree` dans `faire_film`**
>     *   Le texte dit : `duree (3 à 15 s, 5 par défaut)`.
>     *   Cependant, dans la section `Paramètres de faire_film`, il est écrit : `Compte environ 3 min 30 par clip de 5 secondes.`
>     *   *Problème :* Si `duree` est de 5 secondes, comment peut-on avoir 3 minutes 30 pour un seul clip ? Cela suggère soit que le calcul inclut le montage interne, soit qu'il y a une erreur de cohérence entre la définition de la durée et l'estimation de temps. De plus, si `duree` est configurable (3-15s), l'estimation de temps de 3min30 ne s'applique qu'à la valeur par défaut de 5s.
>
> 2.  **Absence de définition de la `graine` (seed) dans les paramètres de `faire_film`**
>     *   Le texte mentionne dans la section `Paramètres de faire_film` : `graine (graine du nouvel aperçu, facultatif)` uniquement dans la section `continuer_film`.
>     *   *Problème :* Dans la section `faire_film`, bien que le prompt indique "même graine, même personnage", le paramètre `graine` n'est pas listé dans la liste des options `plans`. Comment l'utilisateur peut-il spécifier une graine spécifique pour la génération initiale si elle n'est pas dans les paramètres ?
>
> 3.  **Incohérence sur le fonctionnement de `apercu_etape`**
>     *   Le texte dit : `apercu_etape (2 à 18) : Étape sur 20 où les aperçus sont pris (6 par défaut).`
>     *   *Problème :* L'utilisateur ne sait pas comment calculer ou interpréter cette "étape sur 20". Est-ce une progression temporelle (ex: à la 6e seconde sur 20 secondes de calcul) ? Est-ce une progression de frames ? La relation entre cette valeur et la durée réelle du calcul (3 min 30 par clip) n'est pas expliquée.
>
> 4.  **Contradiction sur le paramètre `format`**
>     *   Le texte dit : `format : vertical 480×832, horizontal 832×480 ou carre 640×640.`
>     *   *Problème :* Les dimensions sont présentées sous forme de "largeur x hauteur" ou "hauteur x largeur" de manière confuse.
>         *   Vertical est souvent défini comme Hauteur > Largeur. Ici, 480x832 (Hauteur x Largeur) ou 832x480 (Largeur x Hauteur) ?
>         *   Horizontal est souvent Largeur > Hauteur. Ici, 832x480.
>         *   Carré est 640x640.
>     *   Il manque une clarification sur l'ordre des nombres (Largeur x Hauteur vs Hauteur x Largeur) pour éviter les erreurs de montage.
>
> 5.  **Manque de précision sur le comportement de `continuer_film` avec `corrections`**
>     *   Le texte dit : `Avec corrections : seuls les plans corrigés refont leur aperçu, puis la planche revient avec tous les plans.`
>     *   *Problème :* Si je corrige le plan 2, le plan 1 est-il recalculé ? Le texte dit "tous les plans sont bons, chacun reprend au point de son aperçu (rien n'est refait pour rien)" dans la section `continuer_film` sans corrections. Mais si je fais des corrections, est-ce que le plan 1 est recalculé si j'ai seulement corrigé le plan 2 ? La logique de dépendance (si le plan 2 change, le plan 3 doit aussi se recalculer car ils sont "enchainés") n'est pas explicitement décrite dans la section `continuer_film`.
>
> 6.  **Ambiguïté sur le paramètre `image_finale_path`**
>     *   Le texte dit : `image_finale_path : Image sur laquelle le dernier plan doit finir (facultatif).`
>     *   *Problème :* Si `enchainer` est `oui` (par défaut), chaque plan finit déjà sur l'image du plan suivant. Pourquoi ce paramètre existe-t-il s'il est facultatif ? Est-ce que ce paramètre sert à forcer une image spécifique qui n'est pas celle du plan suivant ? Sa logique n'est pas claire.
>
> 7.  **Incohérence dans la gestion des erreurs et des retours d'état**
>     *   Le texte dit pour `faire_film` : `Répond tout de suite avec un numéro : appelle ensuite recuperer_video... tant que statut = en_cours`.
>     *   Le texte dit pour `animer_image` : `Si le calcul dépasse environ 50 secondes, la réponse donne statut = en_cours`.
>     *   *Problème :* Il n'y a pas de définition unifiée de ce que signifie `statut = en_cours`. Est-ce que cela signifie "calcul en cours" ou "attente de récupération" ? Dans `recuperer_video`, il est dit "Si elle est prête, la vidéo revient dans la réponse. Sinon la réponse donne statut = en_cours". Cela crée une boucle où l'état `en_cours` est utilisé pour déclencher l'appel, mais la réponse elle-même peut contenir l'état `en_cours`. La structure de la réponse (JSON ou texte) n'est pas décrite, ce qui rend difficile la détection automatique de l'état.
>
> 8.  **Manque de précision sur la gestion des fichiers temporaires**
>     *   Les outils mentionnent souvent "gratuitement sur la carte graphique", "rien à télécharger", "sur l'ordinateur".
>     *   *Problème :* Où sont stockés les fichiers intermédiaires (les clips de 5s générés par `faire_film` avant le montage) ? Si `faire_film` calcule les clips un par un, comment assure-t-il que le fichier de sortie final est assemblé correctement si l'un des clips intermédiaires est supprimé ou modifié ? La persistance des fichiers générés pendant le montage n'est pas garantie par le texte.

## 4. Classement, après vérification dans le code

D'abord **la démarche** du modèle (ses étapes 1 à 5). Elle contient deux erreurs, et ce sont les résultats les plus utiles du test :

| Ce que le modèle a fait | Ce que fait le code | Classement |
|---|---|---|
| Quand tous les plans sont bons, il saute `continuer_film` et rappelle `recuperer_video`. | Il faut `continuer_film` sans corrections pour finir (`film.ts`, lignes 332-359). Après la planche, le numéro n'est plus connu de `recuperer_video` (`suivi-montage.ts`, ligne 69) : l'appel tombe sur « Aucune vidéo numéro … : elle a déjà été récupérée… ou elle est trop vieille » (`local.ts`, ligne 902). Ce message ne parle pas de `continuer_film`. | **Vraie et utile** (erreur du modèle, mais elle montre un vrai piège) |
| Après une correction, il attend le film final. | Après une correction, la planche revient ; il faut encore un `continuer_film` sans corrections. | **Vraie et utile** (même piège) |
| Il écrit le statut final « prêt (ou similaire) ». | Le statut final est `termine` ; les autres sont `en_cours` et `apercus_prets`. Aucune description ne donne la liste. | **Vraie et utile** |

Ensuite ses **8 remarques** :

| # | Remarque de REA | Vérification dans le code | Classement |
|---|---|---|---|
| 1 | `duree` 5 s contredit « 3 min 30 par clip ». | Faux : 5 s est la durée du clip, 3 min 30 est le temps de calcul. Pas de contradiction. | **Fausse** |
| 2 | Pas de `graine` par plan dans `faire_film`. | Exact : le type `Plan` n'a pas de graine (`film.ts`, lignes 28-35), chaque plan reçoit une graine au hasard (`local.ts`, ligne 360). Seules les corrections acceptent une graine. | **À discuter** (vrai, mais c'est une nouvelle option, pas une erreur de texte) |
| 3 | `apercu_etape` : « étape sur 20 » n'est pas expliqué. | Exact pour `faire_film` : la description dit seulement « Étape sur 20 où les aperçus sont pris ». L'explication complète (plus tôt = plus rapide mais plus flou, temps mesurés) existe, mais seulement dans `lancer_animation`. Le modèle a d'ailleurs cru que ça dépendait de la durée du film. | **Vraie et utile** |
| 4 | L'ordre largeur × hauteur des formats est confus. | Faux : c'est largeur × hauteur partout (`local.ts`, lignes 59-62), et le texte est juste. | **Fausse** |
| 5 | Si je corrige le plan 2, les plans voisins sont-ils recalculés ? | Non : seuls les plans corrigés refont leur aperçu (`film.ts`, lignes 305-319). Une correction change le texte, jamais l'image clé, donc les raccords ne bougent pas. Mais la description ne le dit pas, et elle ne dit pas non plus qu'on **ne peut pas** changer l'image d'un plan dans une correction. | **À discuter** (la crainte est fausse, le manque de texte est vrai) |
| 6 | À quoi sert `image_finale_path` si les plans s'enchaînent déjà ? | La description est juste : le dernier plan n'a pas de plan suivant, donc pas d'image de fin, sauf si on donne celle-là (`film.ts`, ligne 81). Ce qui manque : dire que sans elle, le dernier plan finit librement. | **À discuter** (petit ajout de texte) |
| 7 | `statut = en_cours` n'est pas défini de façon unique ; la forme de la réponse n'est pas décrite. | `en_cours` veut toujours dire « calcul pas fini », et les réponses sont du JSON : sur ce point le modèle se trompe. Mais il y a un vrai trou juste à côté : la description de `recuperer_video` ne nomme ni `faire_film` ni `continuer_film`, ni la planche, ni `apercus_prets`, et son paramètre `numero` dit « donné par lancer_animation, animer_image ou monter_film » (`server.ts`, lignes 542-544). | **Vraie et utile** en partie |
| 8 | Où sont les fichiers intermédiaires ? Risque si un clip est effacé. | Les clips sont gardés dans le dossier de sortie et leurs chemins reviennent dans la réponse finale (`film.ts`, ligne 149). Le risque décrit est inventé. | **Fausse** (on pourrait ajouter « les clips sont gardés », sans urgence) |

Bilan : 3 remarques fausses, 3 à discuter, 2 vraies et utiles, plus les erreurs de démarche, qui sont le résultat le plus parlant.

### Deux choses vues en vérifiant, que REA n'a pas dites

Elles viennent de la lecture du code, pas d'un essai réel :

- Si l'outil redémarre pendant les aperçus d'un film, le film semble bloqué : `recuperer_video` ne connaît plus le numéro (le suivi est en mémoire), et `continuer_film` répond « attends la planche avec recuperer_video ». Pourtant la description de `recuperer_video` dit que le numéro reste valide après un redémarrage.
- Dans `continuer_film` sans corrections, si la suite d'un plan échoue en cours de route, les plans déjà relancés ont perdu leur numéro d'aperçu : un deuxième essai échouerait sur eux.

## 5. Les 3 corrections recommandées

Les trois touchent surtout du texte dans `src/server.ts`. Rien n'est fait tant qu'Alex n'a pas dit oui.

1. **`recuperer_video` doit connaître les films.** Dans la description et dans le paramètre `numero`, ajouter `faire_film` et `continuer_film`, la planche (`statut = apercus_prets`) et la suite à donner. Et quand on redemande un film dont la planche a déjà été rendue, répondre « la planche est déjà rendue : appelle `continuer_film` » au lieu de « Aucune vidéo numéro… ».
2. **Dire la boucle au complet dans `faire_film` et `continuer_film`.** Une phrase dans la description principale de `faire_film` : avec `apercu=true`, le film n'est fini qu'après un `continuer_film` sans corrections. Dans `continuer_film` : après une correction, la planche revient et il faut rappeler `continuer_film` ; les images clés ne changent pas, donc les autres plans ne sont pas refaits ; le statut final est `termine`.
3. **Expliquer `apercu_etape` dans `faire_film`.** Reprendre la phrase de `lancer_animation` : étape de calcul sur 20, plus tôt = plus rapide mais plus flou, 6 par défaut, avec les temps mesurés.

À décider plus tard, à part : une `graine` facultative par plan dans `faire_film` (remarque 2), et les deux points de solidité ci-dessus.

## 6. Deuxième test, après les 3 corrections (12 décembre 2026)

### Conditions

- Même modèle (`qwen35-heretic`), même question, mêmes réglages. Cette fois avec l'Ollama normal (port 11434). Seules les descriptions ont changé.
- Les réponses d'un modèle changent d'une fois à l'autre. La question a donc été posée **3 fois avec les nouvelles descriptions**, et **3 fois de plus avec les anciennes** pour comparer.
- Comfy Desktop était **ouvert mais au repos** (port 8189 : file vide, aucun modèle chargé sur la carte). Il n'a pas été fermé, parce que c'est Alex qui l'avait ouvert.
- C'est un test de **lecture** : le modèle explique ce qu'il ferait, il n'appelle pas vraiment les outils.

### Avant et après : comment le modèle finit le film quand les plans sont bons

| Essai | Descriptions | Ce que le modèle fait | Bon ? |
|---|---|---|---|
| 1er test | anciennes | rappelle `recuperer_video` (le piège) | Non |
| avant 1 | anciennes | rappelle `recuperer_video` (le piège) | Non |
| avant 2 | anciennes | passe par `monter_film` | Non |
| avant 3 | anciennes | rappelle `recuperer_video` (le piège) | Non |
| après 1 | nouvelles | `continuer_film` sans corrections, puis `recuperer_video` jusqu'à `termine` | **Oui** |
| après 2 | nouvelles | relance `faire_film` au complet, sans aperçu | Non |
| après 3 | nouvelles | `continuer_film` sans corrections, puis `recuperer_video` jusqu'à `termine` | **Oui** |

**Avant : 0 sur 4. Après : 2 sur 3.** Le piège de départ (rappeler `recuperer_video` au lieu de `continuer_film`) est apparu 3 fois sur 4 avant, et 0 fois sur 3 après.

Extrait de « après 3 » :

> Si tous les plans sont bons (ou après les corrections), utiliser à nouveau `continuer_film` : `corrections` : Vide (ou absent). L'outil montera le film complet. Utiliser `recuperer_video` jusqu'à ce que le statut soit `termine`.

Extrait de « après 2 », l'essai raté :

> Si tous sont bons, lancer `faire_film` une dernière fois sans le paramètre `aperçu`.

### Ce qu'il faut en retenir

- Les corrections aident clairement, mais 3 essais, c'est peu : ce n'est pas une garantie.
- Dans l'essai raté, on obtiendrait quand même un film, mais tout serait recalculé avec d'autres graines : les aperçus approuvés ne serviraient à rien.
- Si une IA retombe dans le piège, `recuperer_video` lui répond maintenant `apercus_prets` et lui dit d'appeler `continuer_film`, au lieu de « Aucune vidéo numéro… ». Un test automatique le vérifie.
- Le statut `termine` est maintenant cité correctement dans les 3 essais.
- `apercu_etape` et `image_finale_path` reviennent encore dans les remarques des 3 essais. Ces nouvelles remarques n'ont pas été vérifiées une par une dans le code.
- Idée pour plus tard : ajouter dans `faire_film` « ne relance pas faire_film après les aperçus ».

### Bogue trouvé en lançant les tests

`npm run check` donnait 2 échecs sur 67, sans lien avec les 3 corrections :

1. **Vrai bogue Windows, déjà là avant.** Quand l'outil se fermait, ComfyUI se fermait avec lui, même avec une vidéo en calcul. Première correction (`detached: true`) : **elle a échoué au vrai test d’Alex** avec l’application Claude. Claude, l’outil et ComfyUI étaient encore dans un même job Windows. Deuxième essai : ComfyUI est lancé par WMI, hors de ce job (`src/relais-comfy.ts`). Un test automatique détruit un job de force : l’ancien code échoue, le nouveau passe. **Vrai test réussi le 12 décembre 2026 (08 h 48) :** ComfyUI lancé par l’outil, vidéo de 5 s en calcul, Alex quitte complètement l’application Claude à 24 %. Au retour, `recuperer_video` rend la vidéo finie (`test-survie-comfy-2.mp4`, 244 s de calcul). Avec la première correction, la même manœuvre faisait perdre la vidéo. **Corrigé et vérifié en conditions réelles.**
2. **Un test lançait le vrai ComfyUI de l'ordinateur.** Les tests `film` et `local` coupent maintenant le démarrage automatique.

Après correction : 67 tests réussis sur 67.

## 7. Les deux faiblesses repérées en lisant le code (corrigées le 12 décembre 2026)

1. **Film bloqué si l'outil redémarre pendant les aperçus.** Corrigé : l'état du film est déjà sur le disque (`.films/<numéro>.json`). `recuperer_video` relance maintenant le suivi là où il en était (aperçus, planche ou fin du film). L'état n'est effacé qu'une fois le film monté, plus au lancement de la fin.
2. **2e essai qui échoue si `continuer_film` casse en chemin.** Corrigé : chaque suite lancée est notée sur le disque tout de suite. Un 2e appel relance seulement les plans qui restent, et le message d'erreur le dit. Un 3e appel pendant le calcul ne lance pas un 2e montage.

Deux tests automatiques reproduisent ces cas avec un faux ComfyUI : ils échouent avec l'ancien code et passent avec le nouveau (70 tests au total). **Vrai test réussi le 12 décembre 2026 (09 h 14 à 09 h 25) :** film de 2 plans avec aperçus, Alex quitte Claude pendant les aperçus ; au retour, `recuperer_video` reprend le suivi et rend la planche. Puis `continuer_film`, Alex quitte Claude pendant la fin ; au retour, le film monté revient (`test-reprise-film.mp4`, 10 s). **Corrigé et vérifié en conditions réelles.**
