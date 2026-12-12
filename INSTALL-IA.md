# Installer 3-2-1-action — instructions pour une IA

> **Ce fichier est écrit pour une IA** (Claude, Kimi, ChatGPT Codex, Cursor…) à qui l'utilisateur a dit :
> *« Installe l'outil 3-2-1-action en suivant INSTALL-IA.md »*.
> Humain ? Tu peux le lire aussi : ce sont les mêmes étapes.

## Règles à suivre (obligatoires)

1. **Demande la permission avant chaque étape qui change l'ordinateur.** Avant de télécharger, cloner, installer un logiciel, télécharger un modèle ou modifier un fichier de configuration, dis en une phrase ce que tu vas faire (et la taille si c'est un gros téléchargement), puis attends un « oui » clair. Un « oui » vaut pour cette étape seulement.
2. **Ne lis pas, n'affiche pas et ne modifie pas le contenu du fichier `.env`**, sauf pour le créer à partir de `.env.example` (étape 4). Ne demande jamais de clé API dans la conversation : le mode local n'en a pas besoin.
3. **Ne lance jamais `npm run installer` avec `--pour` sans que l'utilisateur ait choisi les IA** à brancher.
4. Si tu n'as **pas accès au terminal de l'ordinateur** (IA dans un site web seulement), ne fais pas semblant : dis-le, et donne les commandes de ce fichier à l'utilisateur pour qu'il les colle lui-même.
5. Si une étape échoue, arrête-toi, montre l'erreur et propose une solution. Ne contourne pas l'erreur en désactivant une sécurité.

## Ce qu'il faut

- Windows 11 (macOS et Linux marchent pour le montage et les voix, mais le mode vidéo local est testé sur Windows)
- Une carte graphique NVIDIA avec 8 Go de mémoire vidéo ou plus (kit minimum testé : RTX 5060 de 8 Go, 32 Go de mémoire vive). Une carte plus puissante fait les mêmes films, juste plus vite.
- Environ 40 Go d'espace libre sur un SSD (ComfyUI ≈ 10 Go, modèle vidéo ≈ 18 Go, modèle d'images ≈ 12 Go). Vérifie l'espace libre avant tout téléchargement et dis à l'utilisateur ce qui manque.
- Sans carte NVIDIA : la voix, le montage, les sous-titres et la musique marchent quand même ; dis-le à l'utilisateur plutôt que d'arrêter l'installation.
- Node.js 22 LTS ou plus récent, Git

## Étapes

### 1. Vérifier l'ordinateur (ne change rien)

Ces commandes lisent seulement ; elles n'installent et ne modifient rien.

```powershell
node --version
git --version
nvidia-smi --query-gpu=name,memory.total --format=csv
"{0:N0} Go de mémoire vive" -f ((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
Get-PSDrive C | ForEach-Object { "{0:N0} Go libres sur C:" -f ($_.Free / 1GB) }
```

Ensuite, **dis clairement à l'utilisateur ce que son ordinateur peut faire**, en mots simples, avant d'aller plus loin :

| Ce que tu vois | Ce que tu dis à l'utilisateur |
| --- | --- |
| Carte NVIDIA de 8 Go ou plus, et 40 Go libres | « Ton ordinateur peut tout faire : images, animations, voix et montage. » |
| Carte NVIDIA de 8 Go ou plus, mais moins de 40 Go libres | « Ton ordinateur est assez fort, mais il manque de place : il faut environ 40 Go libres. » Dis combien il en manque, et ne télécharge aucun modèle avant qu'il ait fait de la place. |
| Carte NVIDIA de moins de 8 Go | « Ça n'a pas été testé avec moins de 8 Go de mémoire vidéo. On peut essayer, mais les animations risquent d'échouer. La voix et le montage vont marcher. » Laisse-le choisir. |
| Pas de carte NVIDIA (`nvidia-smi` introuvable) | « Sans carte NVIDIA, l'outil fait quand même la voix, le montage, les sous-titres et la musique. Pour les images et les animations, il faut une carte NVIDIA, ou le mode payant fal.ai. » Demande-lui s'il veut l'installer pour ces fonctions-là. |

Un ordinateur plus puissant que le minimum ne change pas le résultat : il fait les mêmes films, juste plus vite. Ne promets jamais qu'une fonction marchera sur un matériel qui n'a pas été testé ; dis « on peut essayer ».

Si Node.js ou Git manquent, **demande la permission**, puis installe-les (sur Windows : `winget install OpenJS.NodeJS.LTS` et `winget install Git.Git`). Ferme et rouvre le terminal ensuite.

### 2. Télécharger l'outil — *demande la permission*

```powershell
cd $HOME
git clone https://github.com/alexmarceauprevost812-source/3-2-1-action-.git
cd 3-2-1-action-
```

Si le dossier existe déjà, ne l'écrase pas : fais plutôt `git pull` dedans.

### 3. Installer et compiler — *demande la permission*

```powershell
npm ci
npm run build
```

### 4. Créer le fichier de réglages

Seulement si `.env` n'existe pas encore :

```powershell
Copy-Item .env.example .env
```

Il est réglé par défaut sur le mode **local et gratuit** (`VIDEO_BACKEND=local`). Laisse `FAL_KEY` et `GEMINI_API_KEY` vides.

### 5. ComfyUI, le moteur vidéo — *demande la permission (gros téléchargement)*

1. Si ComfyUI n'est pas installé, fais installer **Comfy Desktop** depuis https://www.comfy.org/download (l'utilisateur clique lui-même sur l'installateur).
2. Modèles utilisés par les workflows fournis (dossier `workflows/`) : `wan2.2_ti2v_5B_fp16.safetensors`, `wan2.2_vae.safetensors`, `umt5_xxl_fp8_e4m3fn_scaled.safetensors`. Le plus simple : dans ComfyUI, ouvre `workflows/animation-locale.json` et laisse ComfyUI proposer le téléchargement des modèles manquants.
3. Pour faire parler les personnages : suis la section **Personnage qui parle** de `workflows/README.md`.

### 6. Voir quelles IA peuvent être branchées (ne change rien)

```powershell
npm run installer -- --liste
```

L'installateur reconnaît : `claude`, `kimi`, `kimi-work`, `codex`, `cursor`. Montre la liste à l'utilisateur et **demande-lui lesquelles brancher**.

### 7. Brancher les IA choisies — *seulement avec son « oui »*

```powershell
npm run installer -- --pour kimi,claude
```

(Remplace `kimi,claude` par son choix.) Pour chaque IA, l'installateur :
- garde tous les autres serveurs MCP déjà présents ;
- fait une **sauvegarde** du fichier avant de le modifier (`.sauvegarde-<date>`) ;
- refuse de toucher à un fichier de configuration illisible ;
- lance un test final de l'outil.

Lancé dans un terminal par l'utilisateur lui-même, `npm run installer` pose la question « oui / non » pour chaque IA.

### 8. Finir

Dis à l'utilisateur de **redémarrer les IA branchées**, puis de demander (pas besoin d'ouvrir Comfy Desktop : l'outil le démarre tout seul en arrière-plan) :
*« Vérifie la configuration de 3-2-1-action »*. Le résultat doit montrer `"moteur_video": "local"`.

## Options (facultatives, chacune demande la permission)

| Quoi | Comment |
| --- | --- |
| Voix Piper et montage | Section « Voix et montage » du `README.md` (Piper + FFmpeg) |
| Transcrire avec Whisper | `python -m pip install faster-whisper` |
| Cloner la voix de l'utilisateur | `powershell -ExecutionPolicy Bypass -File scripts\installer-clonage.ps1` |

## Annuler

Chaque fichier modifié a une copie `.sauvegarde-<date>` à côté. Pour annuler, remets la sauvegarde à la place du fichier, ou enlève l'entrée `3-2-1-action` de la configuration MCP de l'IA.
