# Sécurité

## Signaler un problème

Si tu trouves une faille de sécurité dans 3-2-1 action, **n’ouvre pas d’issue publique**. Utilise plutôt le signalement privé de GitHub : onglet **Security** du dépôt, puis **Report a vulnerability**.

Décris ce que tu as trouvé, comment le reproduire et ce qu’un attaquant pourrait faire. Je réponds dès que possible. C’est un projet personnel, sans délai garanti.

## Comment l’outil est protégé

- **Local seulement** : l’outil parle à ton IA par stdio, sans ouvrir de port réseau. Le mode HTTP facultatif (`npm run mcp:http`) écoute par défaut seulement sur ton ordinateur (127.0.0.1) ; ne change pas `MCP_HTTP_HOST` sans protéger l’accès.
- **Pas de commande libre** : l’outil lance FFmpeg, Piper, Whisper et ComfyUI avec des arguments séparés, jamais une ligne de commande construite à partir du texte de l’IA.
- **Entrées vérifiées** : noms de voix limités à des lettres, chiffres, `-` et `_` ; URL réseau privées, URL non HTTPS et fichiers trop gros refusés.
- **Rien n’est écrasé** : un fichier de sortie existant n’est jamais remplacé.
- **Aucun secret dans le dépôt** : les clés facultatives (fal.ai, Gemini) vont dans `.env`, qui n’est jamais publié ni affiché par l’outil.
- **Clonage de voix** : clone seulement ta voix, ou celle d’une personne qui t’a donné sa permission.

## Ce que l’outil ne protège pas

Une IA branchée sur l’outil peut être trompée par une instruction cachée dans une image, une page web ou un fichier. Garde l’approbation des actions activée dans ton application d’IA, et ne donne pas à l’outil de dossier de sortie qui contient des fichiers importants.
