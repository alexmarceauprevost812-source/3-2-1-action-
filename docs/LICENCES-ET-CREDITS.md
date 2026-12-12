# Licences et crédits

3-2-1 action est sous licence **MIT** (voir [LICENSE](../LICENSE)). L’outil ne contient ni modèle ni voix : il **appelle** des programmes et des modèles que tu installes toi-même. Chacun a sa propre licence, résumée ici. Vérifie toujours la licence d’origine avant un usage commercial ; ce résumé n’est pas un avis juridique.

## Modèles d’IA

| Composant | Rôle | Licence | Ce qu’il faut faire |
| --- | --- | --- | --- |
| Wan 2.2 TI2V 5B (Wan-AI / Alibaba) | vidéo | Apache 2.0 | Citer le modèle. Garder la licence si tu redistribues les poids. Wan ne revendique aucun droit sur les vidéos créées. |
| Z-Image-Turbo (Tongyi-MAI / Alibaba) | images | Apache 2.0 | Citer le modèle. Garder la licence si tu redistribues les poids. |
| Qwen3-TTS (Alibaba Qwen) | clonage de voix | Apache 2.0 | Citer le modèle. **Clone seulement ta voix, ou celle d’une personne qui t’a donné sa permission.** |
| Whisper (OpenAI), via faster-whisper | sous-titres, transcription | MIT | Garder la mention de copyright si tu le redistribues. |

## Programmes

| Composant | Licence | Remarque |
| --- | --- | --- |
| ComfyUI | GPL-3.0 | L’outil lui parle seulement par son API ; il ne l’embarque pas. |
| Piper (moteur de voix) | GPL-3.0 | `pip install piper-tts` installe aujourd’hui la version OHF-Voice/piper1-gpl. L’ancien dépôt rhasspy/piper (MIT) est archivé. L’outil lance Piper comme programme séparé ; les sons produits ne sont pas couverts par la GPL. |
| FFmpeg | LGPL 2.1+ ou GPL selon la version | La plupart des versions Windows « complètes » sont en GPL (à cause de libx264). L’outil ne l’embarque pas. |

## Voix françaises de Piper

Le projet Piper ne donne **aucune licence globale** sur les voix : chaque voix a la sienne, écrite dans son fichier `MODEL_CARD` sur Hugging Face (`rhasspy/piper-voices`). Garde ce fichier avec la voix.

| Voix | Licence | Usage commercial | Ce qu’il faut faire quand tu publies une vidéo |
| --- | --- | --- | --- |
| **fr_FR-siwis** (voix par défaut) | CC BY 4.0 (jeu de données SIWIS, Université d’Édimbourg) | oui | **Créditer la voix** dans la description ou le générique. |
| fr_FR-gilles | CC0 | oui | Rien d’obligatoire (un crédit fait plaisir). |
| fr_FR-upmc | CC BY-SA 4.0 | oui | Créditer la voix. Le partage à l’identique s’applique à ce qui est construit à partir des données ; l’effet sur les sons produits n’est pas tranché. |
| fr_FR-tom | AGPLv3 | à vérifier | Licence de logiciel ; son effet sur les sons produits n’est pas clair. **Déconseillée par défaut pour les vidéos publiques.** |

Attention : les fiches de siwis et upmc (qualité *medium*) disent aussi qu’elles ont été affinées à partir de la voix anglaise *lessac*. Le projet Piper demande de créditer aussi le jeu de données de la voix de base. Vérifie la fiche exacte du fichier que tu utilises.

**Exemple de crédit à mettre dans la description d’une vidéo :**

> Voix : Piper fr_FR-siwis-medium (jeu de données SIWIS, CC BY 4.0). Vidéo : Wan 2.2 (Apache 2.0). Images : Z-Image-Turbo (Apache 2.0). Fait avec 3-2-1 action.

## Musique

L’outil ne télécharge aucune musique. Utilise seulement une musique que tu possèdes ou dont la licence permet de l’associer à une vidéo, et indique sa source dans les crédits.

## Réseaux sociaux

- **Facebook et Instagram** demandent l’étiquette « IA » pour les vidéos qui ont l’air vraies (personne réelle, voix réaliste). Un dessin animé clairement stylisé n’en a pas besoin, mais cocher l’option IA ne coûte rien.
- **LinkedIn** : écris simplement « Vidéo générée par IA » dans le texte.

*Résumé fait en décembre 2026, d’après les fiches officielles des modèles et des voix.*
