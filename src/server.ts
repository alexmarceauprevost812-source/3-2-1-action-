// 3, 2, 1… Action ! — créé par Alex Marceau Prevost. Licence MIT (voir LICENSE).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { animateImage, type AnimationInput } from "./animation.js";
import { pathToFileURL } from "node:url";
import { config, configurationStatus } from "./config.js";
import { etatDemarrageAuto } from "./comfy-auto.js";
import { animateImageLocal, arreterCalcul, continuerAnimationLocal, fetchAnimationLocal, startAnimationLocal, startParoleLocal } from "./local.js";
import { publicError } from "./errors.js";
import { faireParler, listerVoix } from "./voix.js";
import { attendreMontage, estUnMontage, lancerMontage } from "./suivi-montage.js";
import { continuerFilm, filmEnVerification, lancerFilm, reprendreFilm } from "./film.js";
import { enregistrerVoix, listerMicros, transcrire } from "./ecoute.js";
import { clonerVoix } from "./clonage.js";
import { creerImage, retoucherImage } from "./image.js";
import { SIGNATURE } from "./signature.js";
import { extraireImage, plancheContact } from "./extraire.js";
import { analyzeVideo, type VideoAnalysisInput } from "./video.js";

/**
 * Booléen tolérant : certaines IA gardent une vieille liste d’outils en mémoire et envoient
 * « true » ou « oui » en texte au lieu d’un vrai booléen. On accepte les deux.
 */
const bool = () =>
  z.preprocess((v) => {
    if (typeof v !== "string") return v;
    const t = v.trim().toLowerCase();
    if (["true", "oui", "yes", "1"].includes(t)) return true;
    if (["false", "non", "no", "0"].includes(t)) return false;
    return v;
  }, z.boolean());

/** Même idée pour une graine : « 321 » en texte est accepté comme le nombre 321. */
const entierSouple = (min: number, max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v),
    z.number().int().min(min).max(max),
  );
const graineSouple = () =>
  z.preprocess(
    (v) => (typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v),
    z.number().int().min(0).max(2147483647),
  );

/** Même idée pour un objet ou une liste : une vieille liste d’outils l’envoie parfois en texte JSON. */
const jsonSouple = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => {
    if (typeof v !== "string") return v;
    const t = v.trim();
    if (!t.startsWith("{") && !t.startsWith("[")) return v;
    try {
      return JSON.parse(t);
    } catch {
      return v;
    }
  }, schema);

const imageSource = {
  image_path: z.string().optional().describe("Chemin absolu de l’image locale."),
  image_url: z.string().url().optional().describe("URL HTTPS publique de l’image."),
};

const imageFinSource = {
  image_fin_path: z.string().optional().describe("Facultatif (IA locale) : image où la vidéo doit finir exactement. L’IA invente le mouvement entre l’image de début et celle-ci. Garde le même cadrage et le même format que l’image de début."),
  image_fin_url: z.string().url().optional().describe("URL HTTPS publique de l’image de fin (facultatif, IA locale)."),
};

const videoSource = {
  video_path: z.string().optional().describe("Chemin absolu de la vidéo locale."),
  video_url: z.string().url().optional().describe("URL HTTPS publique de la vidéo."),
};

/** Options de montage partagées par monter_film et faire_film. */
const optionsMontage = {
  repliques: z
    .array(
      z.object({
        texte: z.string().max(1000).optional(),
        audio_path: z.string().optional(),
        voix: z.string().optional().describe("siwis, tom, gilles, upmc… (voir lister_voix)"),
        locuteur: z.number().int().min(0).max(20).optional(),
        debut_secondes: z.number().min(0).describe("Moment où la réplique commence dans le film."),
        hauteur: z.number().min(0.5).max(2).optional().describe("1 normal, 1.2 plus aigu, 0.85 plus grave."),
        vitesse: z.number().min(0.5).max(2).optional().describe("1 normal, 1.3 plus rapide."),
        volume: z.number().min(0).max(3).optional(),
        sous_titre: z.string().max(1000).optional().describe("Texte du sous-titre pour un son fourni (audio_path). Sans lui, Whisper l’écrit tout seul."),
      }),
    )
    .max(60)
    .optional(),
  sous_titres: bool().default(false).describe("Écrit les répliques en bas de l’image au moment où elles sont dites (texte blanc, contour noir)."),
  fluide: bool().default(false).describe("Double la cadence (24 → 48 images/s) en inventant les images intermédiaires avec FFmpeg : mouvement plus fluide."),
  transition_secondes: z.number().min(0).max(3).optional().describe("Fondu enchaîné entre les scènes (ex. 0.5). 0 = coupe franche. Chaque fondu raccourcit le film de sa durée : décale les répliques en conséquence."),
  fondu_debut_secondes: z.number().min(0).max(10).optional().describe("Le film s’ouvre depuis le noir."),
  fondu_fin_secondes: z.number().min(0).max(10).optional().describe("Le film se ferme au noir."),
  titre: jsonSouple(
    z.object({
      texte: z.string().max(120).describe("Titre du film, affiché au milieu de l’image au début."),
      sous_titre: z.string().max(160).optional().describe("Petite ligne sous le titre."),
      duree_secondes: z.number().min(1).max(15).optional().describe("3 secondes par défaut."),
    }),
  )
    .optional()
    .describe("Titre au début du film."),
  generique: jsonSouple(
    z.object({
      lignes: z.array(z.string().max(120)).min(1).max(12).describe("Lignes du générique, ex. [\"Un film de …\", \"Fait avec 3-2-1-action\"]."),
      duree_secondes: z.number().min(1).max(20).optional().describe("4 secondes par défaut."),
    }),
  )
    .optional()
    .describe("Générique de fin sur un écran noir ajouté après la dernière scène."),
  musique: jsonSouple(
    z.object({
      audio_path: z.string().describe("Chemin absolu du fichier de musique de l’utilisateur (.mp3, .wav, .m4a…)."),
      volume: z.number().min(0).max(2).optional().describe("0.3 par défaut (laisse entendre les voix) ; 1 = volume d’origine."),
      depart_secondes: z.number().min(0).optional().describe("Où commencer dans la chanson."),
      fondu_secondes: z.number().min(0).max(10).optional().describe("Fondu au début et à la fin (1.5 par défaut)."),
      titre: z.string().max(120).optional().describe("Titre de la chanson : affiche une petite étiquette dans un coin, qui défile si le texte est long."),
      artiste: z.string().max(120).optional().describe("Artiste, affiché après le titre."),
      pochette_path: z.string().optional().describe("Image de la pochette fournie par l’utilisateur (facultatif), affichée en petit carré dans l’étiquette."),
      coin: z.enum(["bas_gauche", "bas_droite", "haut_gauche", "haut_droite"]).optional().describe("Coin de l’étiquette (bas_gauche par défaut)."),
    }),
  )
    .optional()
    .describe("Musique de fond. La musique doit être un fichier que l’utilisateur possède ; l’outil ne télécharge rien."),
  output_path: z.string().optional(),
};

async function result(work: () => Promise<unknown>) {
  try {
    const value = await work();
    return {
      content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    };
  } catch (error) {
    return {
      isError: true,
      content: [{ type: "text" as const, text: publicError(error) }],
    };
  }
}

type SourceArgs = {
  image_path?: string;
  image_url?: string;
  video_path?: string;
  video_url?: string;
};

/** Les outils reçoivent image_path / video_path ; le code interne attend chemin / url. */
function toMedia(args: SourceArgs) {
  return {
    chemin: args.image_path ?? args.video_path,
    url: args.image_url ?? args.video_url,
  };
}

type LocalVideo = Extract<Awaited<ReturnType<typeof animateImageLocal>>, { pret: true }>["video"];

/** Met la vidéo dans la réponse de l’outil, pour qu’elle revienne dans le chat. */
function videoContent(video: LocalVideo) {
  const content: Array<Record<string, unknown>> = [
    { type: "text", text: JSON.stringify(video.info, null, 2) },
  ];
  const uri = pathToFileURL(video.savedPath).toString();
  if (video.data.length > config.inlineVideoMaxBytes) {
    const mo = (video.data.length / 1024 / 1024).toFixed(1);
    content.push({
      type: "text",
      text: `La vidéo fait ${mo} Mo : trop gros pour revenir dans la conversation. Elle est gardée ici : ${video.savedPath}. Pour la vérifier, utilise planche_contact avec ce chemin.`,
    });
  } else {
    content.push({
      type: "resource",
      resource: { uri, mimeType: video.mimeType, blob: video.data.toString("base64") },
    });
  }
  // Avec IMAGE_DANS_CHAT=non (Kimi), pas de lien file:// non plus : le chemin est déjà dans le texte.
  if (config.imageDansChat) content.push({
    type: "resource_link",
    uri,
    name: video.savedPath.split(/[\\/]/).pop(),
    mimeType: video.mimeType,
    description: "Fichier généré localement par 3-2-1-action",
  });
  return { content } as { content: never[] };
}

function localInput(args: Record<string, unknown>) {
  return {
    ...toMedia(args as SourceArgs),
    prompt: String(args.prompt),
    duree: Number(args.duree ?? 5),
    negative_prompt: args.negative_prompt as string | undefined,
    output_path: args.output_path as string | undefined,
    format: args.format as "vertical" | "horizontal" | "carre" | undefined,
    brouillon: Boolean(args.brouillon),
    tir_essai: Boolean(args.tir_essai),
    graine: args.graine as number | undefined,
    apercu: Boolean(args.apercu),
    apercu_etape: args.apercu_etape as number | undefined,
    fin:
      args.image_fin_path || args.image_fin_url
        ? { chemin: args.image_fin_path as string | undefined, url: args.image_fin_url as string | undefined }
        : undefined,
  };
}

async function animate(args: Record<string, unknown>) {
  const media = toMedia(args as SourceArgs);
  if (config.videoBackend === "fal") {
    if (args.image_fin_path || args.image_fin_url) {
      return {
        isError: true,
        content: [{ type: "text" as const, text: "L’image de fin fonctionne seulement avec l’IA locale (VIDEO_BACKEND=local)." }],
      };
    }
    return result(() => animateImage({ ...(args as AnimationInput), ...media }));
  }
  try {
    const out = await animateImageLocal(localInput(args));
    if (out.pret) return videoContent(out.video);
    // Trop long : on répond avec le numéro de suivi plutôt que de faire attendre l’IA.
    return { content: [{ type: "text" as const, text: JSON.stringify(out.info, null, 2) }] };
  } catch (error) {
    return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
  }
}

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: SIGNATURE.nom,
    title: SIGNATURE.titre,
    version: SIGNATURE.version,
    websiteUrl: SIGNATURE.depot,
  });

  server.registerTool(
    "verifier_configuration",
    {
      description:
        "Vérifie quels services sont prêts. Ne renvoie jamais les clés API. À utiliser avant une première génération ou un diagnostic.",
      inputSchema: {},
    },
    async () => ({
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              outil: {
                nom: SIGNATURE.titre,
                version: SIGNATURE.version,
                auteur: SIGNATURE.auteur,
                licence: SIGNATURE.licence,
                depot: SIGNATURE.depot,
              },
              ...configurationStatus(),
              demarrage_auto_comfyui: config.videoBackend === "local" ? etatDemarrageAuto() : { actif: false },
            },
            null,
            2,
          ),
        },
      ],
    }),
  );

  /** Réponse commune de creer_image et retoucher_image : le résumé, puis chaque image. */
  const reponseImages = (
    r: { info: unknown; images: Array<{ data: Buffer; mimeType: string; savedPath: string }> },
    description: string,
  ) => ({
    content: [
      { type: "text" as const, text: JSON.stringify(r.info, null, 2) },
      // Kimi transforme un lien file:// en image à envoyer à son serveur, qui le refuse :
      // avec IMAGE_DANS_CHAT=non, seul le résumé revient.
      ...(config.imageDansChat
        ? r.images.flatMap((image) => [
            { type: "image" as const, data: image.data.toString("base64"), mimeType: image.mimeType },
            {
              type: "resource_link" as const,
              uri: pathToFileURL(image.savedPath).toString(),
              name: image.savedPath.split(/[\\/]/).pop() ?? "image.png",
              mimeType: image.mimeType,
              description,
            },
          ])
        : []),
    ],
  });

  const optionsImage = {
    nombre: z.number().int().min(1).max(4).default(1).describe("Combien d’essais d’un coup (1 à 4), pour choisir le meilleur. Chaque essai a sa graine : graine, graine+1, graine+2…"),
    largeur: z.number().int().min(16).max(4096).optional().describe("Largeur finale exacte en pixels (avec hauteur). Ex. 256 × 256 pour une icône. L’image est calculée en grand puis ramenée à cette taille."),
    hauteur: z.number().int().min(16).max(4096).optional().describe("Hauteur finale exacte en pixels (avec largeur)."),
    fond_transparent: bool().default(false).describe("Oui : enlève le fond autour du sujet (PNG transparent, pour un logo ou une icône). Demande un fond uni dans la description, ex. « plain solid black background »."),
    graine: z.number().int().min(0).max(2147483647).optional().describe("Même graine + même description = même image."),
    output_path: z.string().optional().describe("Chemin absolu facultatif du .png à créer."),
  };

  server.registerTool(
    "creer_image",
    {
      title: "Créer une image",
      description:
        "Crée une image à partir d’une description, gratuitement sur la carte graphique de l’utilisateur (Z-Image-Turbo dans ComfyUI, licence Apache 2.0). Bon pour fabriquer les personnages et décors d’un film, un logo ou une icône. Options : nombre (jusqu’à 4 essais d’un coup), largeur + hauteur (taille finale exacte), fond_transparent. Les images reviennent dans la réponse et sont gardées sur l’ordinateur. Le tout premier appel charge le modèle (1 à 2 minutes), les suivants prennent environ 20 secondes.",
      inputSchema: {
        prompt: z.string().min(3).max(4000).describe("Décris l’image : sujet, décor, style, lumière. L’anglais donne souvent de meilleurs résultats."),
        format: z.enum(["carre", "vertical", "horizontal"]).default("carre").describe("carre 1024×1024, vertical 768×1344, horizontal 1344×768. Ignoré si largeur et hauteur sont données."),
        ...optionsImage,
      },
    },
    async (args) => {
      try {
        return reponseImages(await creerImage(args as never), "Image créée localement par 3-2-1-action");
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  server.registerTool(
    "retoucher_image",
    {
      title: "Retoucher une image",
      description:
        "Repart d’une image existante et la redessine en partie, gratuitement sur la carte graphique (Z-Image-Turbo dans ComfyUI). Pour garder un personnage ou un décor et en changer un aspect : une couleur, un accessoire, l’ambiance. Décris l’image VOULUE au complet (pas seulement le changement). force règle à quel point l’image change. Ce n’est pas une retouche au pixel près : toute l’image est redessinée, donc de petits détails peuvent bouger.",
      inputSchema: {
        image_path: z.string().describe("Chemin absolu de l’image de départ (PNG ou JPG)."),
        prompt: z.string().min(3).max(4000).describe("L’image voulue, au complet : le sujet tel qu’il est, plus ce qui doit changer."),
        force: z.number().min(0.1).max(1).default(0.75).describe("0.5 = presque pareil, 0.75 = changement visible (défaut), 0.9 = grand changement. Mesuré sur une vraie carte : en dessous de 0.6, l’image ne bouge presque pas."),
        ...optionsImage,
      },
    },
    async (args) => {
      try {
        return reponseImages(await retoucherImage(args as never), "Image retouchée localement par 3-2-1-action");
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  server.registerTool(
    "planche_contact",
    {
      title: "Voir une vidéo d’un coup d’œil",
      description:
        "Met plusieurs images d’une vidéo (8 par défaut, réparties du début à la fin) dans UNE seule image, à lire de gauche à droite. C’est la façon rapide de juger un mouvement : à utiliser sur un aperçu (lancer_animation avec apercu=true) avant de décider entre continuer_animation et arreter_calcul, ou sur une vidéo finie pour la vérifier. Gratuit, avec FFmpeg.",
      inputSchema: {
        video_path: z.string().describe("Chemin absolu de la vidéo .mp4."),
        images: entierSouple(2, 16).default(8).describe("Nombre d’images sur la planche (2 à 16)."),
        output_path: z.string().optional().describe("Chemin absolu facultatif d’un nouveau fichier .jpg."),
      },
    },
    async (args) => {
      try {
        const planche = await plancheContact({
          video_path: String(args.video_path),
          images: args.images as number | undefined,
          output_path: args.output_path as string | undefined,
        });
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(planche.info, null, 2) },
            ...(config.imageDansChat
              ? [{ type: "image" as const, data: planche.data.toString("base64"), mimeType: planche.mimeType }]
              : []),
          ],
        };
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  server.registerTool(
    "extraire_image",
    {
      title: "Sortir une image d’une vidéo",
      description:
        "Sort une image d’une vidéo, la dernière par défaut. Sert surtout à ENCHAÎNER les clips pour faire des scènes plus longues sans coupure : la dernière image du clip 1 devient l’image de départ (image_path) du clip 2 dans animer_image ou lancer_animation, avec le même format ; ensuite monter_film colle les clips. Gratuit, avec FFmpeg, rien à télécharger.",
      inputSchema: {
        video_path: z.string().describe("Chemin absolu de la vidéo .mp4."),
        moment: z
          .union([z.enum(["fin", "debut"]), z.number().min(0)])
          .default("fin")
          .describe("« fin » (dernière image), « debut », ou un moment en secondes."),
        output_path: z.string().optional().describe("Chemin absolu facultatif d’un nouveau fichier .png."),
      },
    },
    async (args) => {
      try {
        const image = await extraireImage({
          video_path: String(args.video_path),
          moment: args.moment as "fin" | "debut" | number | undefined,
          output_path: args.output_path as string | undefined,
        });
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(image.info, null, 2) },
            ...(config.imageDansChat
              ? [{ type: "image" as const, data: image.data.toString("base64"), mimeType: image.mimeType }]
              : []),
          ],
        };
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  server.registerTool(
    "animer_image",
    {
      description:
        "Crée une vraie vidéo fluide à partir d’une image et d’une description de mouvement. Par défaut, la vidéo est calculée gratuitement par l’IA locale (ComfyUI) sur la carte graphique de l’utilisateur, puis renvoyée dans la réponse. Fournis image_path OU image_url. Ajoute image_fin_path pour imposer l’image finale (ex. : le chapeau par terre). Le clip dure 5 secondes par défaut. Si le calcul dépasse environ 50 secondes, la réponse donne statut = en_cours et un numéro : appelle alors recuperer_video avec ce numéro (attente_secondes=100) jusqu’à ce que la vidéo soit prête, sans relancer animer_image.",
      inputSchema: {
        ...imageSource,
        ...imageFinSource,
        prompt: z
          .string()
          .min(3)
          .max(4000)
          .describe("Décris les actions, le mouvement de caméra, le rythme et l’ambiance."),
        duree: z.number().int().min(3).max(15).default(5),
        audio: bool().default(false).describe("Mode fal.ai seulement."),
        negative_prompt: z.string().max(1000).optional(),
        cfg_scale: z.number().min(0).max(1).default(0.5).describe("Mode fal.ai seulement."),
        format: z
          .enum(["vertical", "horizontal", "carre"])
          .default("vertical")
          .describe("IA locale : vertical 480×832 (téléphone), horizontal 832×480 (écran large, idéal pour 2 personnages côte à côte) ou carre 640×640."),
        brouillon: bool()
          .default(false)
          .describe("IA locale : brouillon rapide (environ 1 min 15 au lieu de 3 min 30) : même taille, 3 s au plus, moins d’étapes, pour tester un mouvement avant de faire la vraie version."),
        tir_essai: bool()
          .default(false)
          .describe("IA locale : tir d’essai pour ajuster le tir. Calcule la vidéo au complet (même durée, même taille) en 6 étapes au lieu de 20 : floue, mais le mouvement se voit environ 3 fois plus vite. Si le mouvement est bon, relance avec tir_essai=false et la même graine ; sinon corrige la description."),
        graine: graineSouple().optional().describe("IA locale : même graine + même description + même durée = même mouvement. La réponse donne toujours la graine utilisée."),
        output_path: z
          .string()
          .optional()
          .describe("Chemin absolu facultatif d’un nouveau fichier .mp4 à créer."),
      },
    },
    async (args) => animate(args),
  );

  server.registerTool(
    "regarder_video",
    {
      description:
        "Analyse la vidéo complète et son audio : résumé, chronologie, mouvements, scènes, sons et incertitudes. Fournis video_path OU video_url.",
      inputSchema: videoSource,
    },
    async (args) =>
      result(() => analyzeVideo({ ...(args as VideoAnalysisInput), ...toMedia(args) })),
  );

  server.registerTool(
    "questionner_video",
    {
      description:
        "Pose une question précise sur le contenu, les mouvements, les dialogues ou un moment d’une vidéo complète. Fournis video_path OU video_url.",
      inputSchema: {
        ...videoSource,
        question: z.string().min(3).max(4000),
      },
    },
    async (args) =>
      result(() => analyzeVideo({ ...(args as VideoAnalysisInput), ...toMedia(args) })),
  );

  server.registerTool(
    "lancer_animation",
    {
      title: "Lancer une animation en arrière-plan",
      description:
        "Mode parallèle (IA locale) : lance la vidéo et répond tout de suite avec un numéro, sans attendre la fin (une vidéo de 5 s prend environ 2 à 4 minutes). À utiliser pour les clips de 4 secondes et plus, ou pour lancer plusieurs vidéos à la suite. Ensuite, appelle recuperer_video avec ce numéro et attente_secondes=100, et recommence tant que statut = en_cours. Ne relance jamais la même vidéo pour « vérifier ».",
      inputSchema: {
        image_path: z.string().optional().describe("Chemin absolu de l’image locale."),
        image_url: z.string().url().optional().describe("URL HTTPS publique de l’image."),
        ...imageFinSource,
        prompt: z.string().min(3).max(4000).describe("Décris les actions, le mouvement et l’ambiance."),
        duree: z.number().int().min(3).max(15).default(5),
        negative_prompt: z.string().max(1000).optional(),
        format: z
          .enum(["vertical", "horizontal", "carre"])
          .default("vertical")
          .describe("IA locale : vertical 480×832 (téléphone), horizontal 832×480 (écran large, idéal pour 2 personnages côte à côte) ou carre 640×640."),
        brouillon: bool()
          .default(false)
          .describe("IA locale : brouillon rapide (environ 1 min 15 au lieu de 3 min 30) : même taille, 3 s au plus, moins d’étapes, pour tester un mouvement avant de faire la vraie version."),
        tir_essai: bool()
          .default(false)
          .describe("IA locale : tir d’essai pour ajuster le tir. Calcule la vidéo au complet (même durée, même taille) en 6 étapes au lieu de 20 : floue, mais le mouvement se voit environ 3 fois plus vite. Si le mouvement est bon, relance avec tir_essai=false et la même graine ; sinon corrige la description."),
        graine: graineSouple().optional().describe("IA locale : même graine + même description + même durée = même mouvement. La réponse donne toujours la graine utilisée."),
        apercu: bool()
          .default(false)
          .describe("IA locale : AJUSTER LE TIR. Calcule seulement le début de la vraie vidéo, puis en sort un aperçu flou qui montre le mouvement à venir (environ la moitié du temps d’une vidéo). Récupère-le avec recuperer_video et regarde-le. Mouvement bon → continuer_animation avec le même numéro : le calcul reprend au même point, rien n’est refait. Mouvement mauvais → arreter_calcul, corrige la description, relance. À préférer à tir_essai : l’aperçu est le vrai début de la vraie vidéo."),
        apercu_etape: entierSouple(2, 18).optional().describe("IA locale : étape sur 20 où l’aperçu est pris (6 par défaut). Mesuré sur une RTX 5060 pour 5 s de vidéo : étape 4 ≈ 82 s, étape 6 ≈ 95 s, étape 8 ≈ 114 s. Plus tôt = plus rapide mais plus flou ; 4 suffit pour une image simple."),
        output_path: z.string().optional().describe("Chemin absolu facultatif du .mp4 à créer."),
      },
    },
    async (args) => result(() => startAnimationLocal(localInput(args))),
  );

  server.registerTool(
    "continuer_animation",
    {
      title: "Continuer après un aperçu",
      description:
        "Après un aperçu (lancer_animation avec apercu=true) dont le mouvement est bon : reprend le calcul au même point et va jusqu’à la vraie vidéo, avec la même image, la même graine et la même description. Répond avec un NOUVEAU numéro : appelle ensuite recuperer_video avec ce nouveau numéro. À lancer tout de suite après avoir regardé l’aperçu : si un autre calcul passe entre les deux, le début est refait (plus long, même résultat).",
      inputSchema: {
        numero: z.string().describe("Le numéro de l’aperçu, donné par lancer_animation."),
      },
    },
    async (args) => result(() => continuerAnimationLocal(String(args.numero))),
  );

  server.registerTool(
    "arreter_calcul",
    {
      title: "Arrêter une vidéo en cours",
      description:
        "Arrête tout de suite une vidéo lancée avec lancer_animation ou animer_image (IA locale), ou l’enlève de la file d’attente. Sert aussi à abandonner un aperçu dont le mouvement est mauvais. À utiliser quand on sait déjà que le résultat sera mauvais (mauvaise description, mauvaise image), pour libérer la carte graphique sans attendre la fin. La vidéo arrêtée est perdue : son numéro n’est plus valide.",
      inputSchema: {
        numero: z.string().describe("Le numéro donné par lancer_animation ou animer_image."),
      },
    },
    async (args) => result(() => arreterCalcul(String(args.numero))),
  );

  server.registerTool(
    "recuperer_video",
    {
      title: "Récupérer une vidéo lancée",
      description:
        "Va chercher une vidéo lancée avec lancer_animation, animer_image ou faire_parler_personnage, un film de faire_film ou continuer_film, ou un montage de monter_film qui prenait trop de temps. Attend au plus `attente_secondes` (100 max, conseillé). Si elle est prête, la vidéo revient dans la réponse. Sinon la réponse donne statut = en_cours, la progression estimée et prochaine_action : rappelle simplement recuperer_video avec le même numéro, sans relancer la vidéo. statut = termine : la vidéo ou le film est fini. Film lancé avec faire_film et apercu=true : la réponse est d’abord une planche d’images (statut = apercus_prets), pas le film ; la suite est alors continuer_film, pas recuperer_video. Le numéro d’une vidéo reste valide même si l’outil a redémarré.",
      inputSchema: {
        numero: z.string().describe("Le numéro donné par lancer_animation, continuer_animation, animer_image, faire_parler_personnage, faire_film, continuer_film ou monter_film."),
        attente_secondes: z.number().int().min(0).max(100).default(100),
      },
    },
    async (args) => {
      try {
        const numero = String(args.numero);
        const attente = Number(args.attente_secondes ?? 100);
        // Après un redémarrage de l'outil, un film garde son état sur le disque : on relance son suivi.
        if (!estUnMontage(numero)) await reprendreFilm(numero).catch(() => false);
        if (estUnMontage(numero)) {
          const film = (await attendreMontage(numero, Math.max(0, Math.min(attente, 100))))!;
          const resultat = film.pret ? (film.film as unknown as { estImage?: boolean; info: unknown; data: Buffer; mimeType: string }) : null;
          if (resultat?.estImage) {
            // Planche des aperçus d'un film : une image à regarder, pas une vidéo.
            return {
              content: [
                { type: "text" as const, text: JSON.stringify(resultat.info, null, 2) },
                ...(config.imageDansChat
                  ? [{ type: "image" as const, data: resultat.data.toString("base64"), mimeType: resultat.mimeType }]
                  : []),
              ],
            };
          }
          if (film.pret) return videoContent(film.film as never);
          return { content: [{ type: "text" as const, text: JSON.stringify(film.info, null, 2) }] };
        }
        // Film dont la planche est déjà rendue : la suite est continuer_film, pas une nouvelle attente.
        const verification = await filmEnVerification(numero);
        if (verification) return { content: [{ type: "text" as const, text: JSON.stringify(verification, null, 2) }] };
        const out = await fetchAnimationLocal(numero, attente);
        if (out.pret) return videoContent(out.video);
        return { content: [{ type: "text" as const, text: JSON.stringify(out.info, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  server.registerTool(
    "faire_parler",
    {
      title: "Faire parler (voix locale)",
      description:
        "Lit une phrase à voix haute avec une voix française locale et gratuite (Piper). Si video_path est donné, colle la voix sur la vidéo à partir de debut_secondes et renvoie la vidéo avec le son ; sinon, renvoie un fichier audio WAV.",
      inputSchema: {
        texte: z.string().min(1).max(1000).describe("La phrase à dire."),
        voix: z.string().optional().describe("Nom court de la voix (ex. siwis, tom, gilles, upmc). Voir lister_voix."),
        locuteur: z.number().int().min(0).max(20).optional().describe("Numéro du locuteur pour les voix à plusieurs personnes (ex. upmc : 0 ou 1)."),
        video_path: z.string().optional().describe("Chemin absolu d’une vidéo .mp4 sur laquelle coller la voix."),
        debut_secondes: z.number().min(0).max(60).default(0).describe("Moment où la voix commence dans la vidéo."),
        output_path: z.string().optional().describe("Chemin absolu facultatif du fichier à créer."),
      },
    },
    async (args) => {
      try {
        const out = await faireParler(args as never);
        return videoContent(out as never);
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  server.registerTool(
    "faire_parler_personnage",
    {
      title: "Faire parler un personnage (bouche qui bouge)",
      description:
        "IA locale (talkinghead dans ComfyUI) : anime la tête et la bouche d’un personnage à partir d’UNE image et d’une voix. Donne audio_path (ta vraie voix, un WAV) OU texte (lu par une voix Piper). L’image doit montrer un visage de face, bouche visible ; ça ne marche pas sur un personnage sans visage. Répond tout de suite avec un numéro : récupère la vidéo avec recuperer_video.",
      inputSchema: {
        ...imageSource,
        audio_path: z.string().optional().describe("Chemin absolu d’un son (WAV, MP3…) : la voix que le personnage dit."),
        texte: z.string().min(1).max(1000).optional().describe("Ou un texte, lu d’abord par une voix Piper."),
        voix: z.string().optional().describe("Voix Piper pour texte (ex. siwis, tom). Voir lister_voix."),
        locuteur: z.number().int().min(0).max(20).optional(),
        emotion: z
          .enum(["default", "neutral", "happy", "sad", "angry", "surprise", "fear", "disgust", "contempt"])
          .default("default")
          .describe("Expression du visage pendant qu’il parle."),
        mouvement_tete: z.number().min(0).max(3).default(1).describe("0 = tête immobile, 1 = normal, plus = plus animé."),
        output_path: z.string().optional().describe("Chemin absolu facultatif du .mp4 à créer."),
      },
    },
    async (args) =>
      result(() =>
        startParoleLocal({
          ...toMedia(args as SourceArgs),
          audio_path: args.audio_path as string | undefined,
          texte: args.texte as string | undefined,
          voix: args.voix as string | undefined,
          locuteur: args.locuteur as number | undefined,
          emotion: args.emotion as string | undefined,
          mouvement_tete: args.mouvement_tete as number | undefined,
          output_path: args.output_path as string | undefined,
        }),
      ),
  );

  server.registerTool(
    "lister_voix",
    {
      title: "Lister les voix installées",
      description: "Donne la liste des voix Piper installées, à utiliser avec faire_parler (paramètre voix).",
      inputSchema: {},
    },
    async () => result(() => listerVoix()),
  );

  server.registerTool(
    "faire_film",
    {
      title: "Faire un film complet",
      description:
        "Fait un film complet en UN seul appel (IA locale) : tu donnes les plans (une image clé et une description par plan), l’outil calcule tous les clips l’un après l’autre puis monte le film avec les répliques, la musique, le titre et le générique. Par défaut chaque plan finit exactement sur l’image du plan suivant (méthode des images clés, sans coupure). Répond tout de suite avec un numéro : appelle ensuite recuperer_video avec ce numéro (attente_secondes=100) tant que statut = en_cours ; la réponse dit quel clip est en calcul. Compte environ 3 min 30 de calcul par clip de 5 secondes. Avec apercu=true, recuperer_video rend d’abord une planche des aperçus (statut = apercus_prets) : le film n’est PAS fini, et il ne se finit qu’après un appel à continuer_film SANS corrections, même si tous les plans sont bons. Ne relance jamais faire_film après les aperçus : ça recalcule tout le film pour rien ; utilise continuer_film. Crée d’abord les images clés avec creer_image (même graine, même personnage).",
      inputSchema: {
        plans: jsonSouple(
          z
            .array(
              z.object({
                image_path: z.string().describe("Chemin absolu de l’image clé où ce plan commence."),
                prompt: z.string().min(3).max(4000).describe("Ce qui se passe dans ce plan : action, mouvement, ambiance."),
                duree: z.number().int().min(3).max(15).optional().describe("Durée du clip en secondes (5 par défaut)."),
                negative_prompt: z.string().max(1000).optional(),
              }),
            )
            .min(1)
            .max(24),
        ).describe("Les plans du film, dans l’ordre."),
        format: z.enum(["vertical", "horizontal", "carre"]).default("vertical").describe("Même format pour tout le film : vertical 480×832, horizontal 832×480 ou carre 640×640."),
        enchainer: bool().default(true).describe("Oui : chaque plan finit sur l’image du plan suivant (images clés). Non : chaque plan est libre."),
        image_finale_path: z.string().optional().describe("Image sur laquelle le dernier plan doit finir (facultatif)."),
        apercu: bool()
          .default(false)
          .describe("AJUSTER LE TIR plan par plan : chaque plan ne calcule d’abord que son début (environ la moitié du temps). recuperer_video rend alors UNE planche, une ligne d’images par plan. Ensuite continuer_film : avec corrections pour refaire les plans ratés, sans corrections pour finir le film. À préférer pour un film de plusieurs plans : un plan raté coûte un aperçu au lieu d’un clip complet."),
        apercu_etape: entierSouple(2, 18).optional().describe("Étape de calcul sur 20 où les aperçus sont pris (6 par défaut) ; rien à voir avec la durée du film. Plus tôt = plus rapide mais plus flou. Mesuré sur une RTX 5060, par plan de 5 s : étape 4 ≈ 82 s, étape 6 ≈ 95 s, étape 8 ≈ 114 s."),
        ...optionsMontage,
      },
    },
    async (args) => result(() => lancerFilm(args as never)),
  );

  server.registerTool(
    "continuer_film",
    {
      title: "Continuer un film après ses aperçus",
      description:
        "Étape OBLIGATOIRE après faire_film avec apercu=true, quand recuperer_video a rendu la planche (statut = apercus_prets) : sans elle, le film n’est jamais fini. Sans corrections : tous les plans sont bons, chacun reprend au point de son aperçu (rien n’est refait pour rien) et le film est monté ; récupère-le avec recuperer_video et le même numéro, jusqu’à statut = termine. Avec corrections : seuls les plans corrigés refont leur aperçu (les images clés ne changent pas, les autres plans ne sont pas touchés), puis recuperer_video rend une nouvelle planche ; quand tout est bon, rappelle continuer_film sans corrections pour finir le film.",
      inputSchema: {
        numero: z.string().describe("Le numéro du film, donné par faire_film."),
        corrections: jsonSouple(
          z
            .array(
              z.object({
                plan: entierSouple(1, 24).describe("Numéro du plan à refaire (1 = le premier)."),
                prompt: z.string().min(3).max(4000).describe("La description corrigée de ce plan."),
                negative_prompt: z.string().max(1000).optional(),
                graine: graineSouple().optional().describe("Graine du nouvel aperçu (facultatif)."),
              }),
            )
            .max(24),
        )
          .optional()
          .describe("Les plans ratés à refaire. Vide ou absent : tout est bon, on finit le film."),
      },
    },
    async (args) => result(() => continuerFilm(String(args.numero), (args.corrections as never) ?? [])),
  );

  server.registerTool(
    "monter_film",
    {
      title: "Monter le film",
      description:
        "Colle des scènes vidéo bout à bout (même taille, même cadence) et place des répliques au bon moment. Chaque réplique est un texte lu par une voix Piper (voix, locuteur, hauteur, vitesse) ou un son déjà prêt (audio_path). Options : sous_titres (les répliques écrites en bas de l’image), fluide (48 images/s), musique (musique de fond avec une étiquette titre + pochette dans un coin), transition_secondes (fondu entre les scènes), fondu_debut_secondes / fondu_fin_secondes, titre et generique. Tout se fait sur l’ordinateur avec FFmpeg ; le film revient dans la réponse. Si le montage dépasse environ 50 secondes, la réponse donne statut = en_cours et un numéro : appelle alors recuperer_video avec ce numéro jusqu’à ce que le film soit prêt, sans relancer monter_film.",
      inputSchema: {
        scenes: z
          .array(
            z.object({
              video_path: z.string().describe("Chemin absolu de la scène .mp4."),
              garder_secondes: z.number().positive().optional().describe("Garder seulement le début de la scène (en secondes)."),
              figer_fin_secondes: z.number().min(0).max(10).optional().describe("Figer la dernière image N secondes."),
            }),
          )
          .min(1)
          .max(40),
        ...optionsMontage,
        largeur: z.number().int().min(128).max(1920).optional(),
        hauteur_video: z.number().int().min(128).max(1920).optional(),
        images_par_seconde: z.number().int().min(8).max(60).optional(),
      },
    },
    async (args) => {
      try {
        // Le montage part en arrière-plan : s’il dépasse le délai, on répond avec un numéro de suivi.
        const numero = lancerMontage(args as never);
        const attente = config.animerAttenteMaxS > 0 ? config.animerAttenteMaxS : Number.POSITIVE_INFINITY;
        const out = (await attendreMontage(numero, attente))!;
        if (out.pret) return videoContent(out.film as never);
        return { content: [{ type: "text" as const, text: JSON.stringify(out.info, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  server.registerTool(
    "transcrire",
    {
      title: "Transcrire (Whisper local)",
      description:
        "Écoute un son ou une vidéo avec Whisper, sur l’ordinateur et gratuitement, et renvoie le texte avec le début et la fin de chaque phrase (en secondes). Garde aussi un fichier de sous-titres .srt. Avec sous_titres_sur_video, renvoie la vidéo avec les sous-titres incrustés.",
      inputSchema: {
        fichier_path: z.string().describe("Chemin absolu du son (.wav, .mp3, .flac…) ou de la vidéo (.mp4…)."),
        langue: z.string().optional().describe("Code de langue (fr par défaut, ou « auto »)."),
        modele: z.enum(["tiny", "base", "small", "medium", "large-v3"]).optional().describe("Plus gros = plus précis mais plus lent. small par défaut."),
        mots: bool().optional().describe("Donne aussi le moment de chaque mot."),
        sous_titres_sur_video: bool().optional().describe("Incruste les sous-titres dans la vidéo et la renvoie."),
        output_path: z.string().optional().describe("Chemin absolu facultatif de la vidéo sous-titrée."),
      },
    },
    async (args) => {
      try {
        const out = await transcrire(args as never);
        if ("data" in out) return videoContent(out as never);
        return { content: [{ type: "text" as const, text: JSON.stringify(out.info, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  server.registerTool(
    "enregistrer_voix",
    {
      title: "Enregistrer ma voix (micro)",
      description:
        "Enregistre la vraie voix de l’utilisateur au micro de l’ordinateur. L’enregistrement commence dès l’appel : préviens l’utilisateur avant. Un décompte de bips (3, 2, 1, action !) annonce le départ. Coupe les silences du début et de la fin, puis transcrit avec Whisper. Le fichier WAV peut ensuite servir dans monter_film (repliques[].audio_path, avec hauteur pour changer la voix).",
      inputSchema: {
        secondes: z.number().min(1).max(60).describe("Durée maximale de l’enregistrement."),
        micro: z.string().optional().describe("Nom exact du micro (voir lister_micros). Vide = micro par défaut."),
        decompte: bool().optional().describe("Bips 3, 2, 1 avant de commencer (oui par défaut)."),
        couper_silences: bool().optional().describe("Enlève le silence au début et à la fin (oui par défaut)."),
        transcrire: bool().optional().describe("Transcrit la voix avec Whisper (oui par défaut)."),
        output_path: z.string().optional().describe("Chemin absolu facultatif du .wav à créer."),
      },
    },
    async (args) => {
      try {
        return videoContent((await enregistrerVoix(args as never)) as never);
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  server.registerTool(
    "lister_micros",
    {
      title: "Lister les micros",
      description: "Donne la liste des micros de l’ordinateur, à utiliser avec enregistrer_voix (paramètre micro).",
      inputSchema: {},
    },
    async () => result(() => listerMicros()),
  );

  server.registerTool(
    "cloner_voix",
    {
      title: "Cloner une voix (Qwen3-TTS local)",
      description:
        "Apprend une voix à partir d’un enregistrement de 3 à 15 secondes (voix_reference), puis lui fait dire n’importe quel texte. Gratuit, sur l’ordinateur (Qwen3-TTS, licence Apache 2.0). Seulement avec la voix de l’utilisateur ou d’une personne qui a donné sa permission. Le texte de l’enregistrement est trouvé par Whisper si on ne le donne pas. Renvoie un WAV à utiliser avec faire_parler_personnage (audio_path) ou monter_film.",
      inputSchema: {
        texte: z.string().min(1).max(1000).describe("Ce que la voix clonée doit dire."),
        voix_reference: z
          .string()
          .describe("Enregistrement de la voix : chemin absolu, ou nom d’un fichier du dossier sons (ex. voix-alex-blague)."),
        texte_reference: z.string().max(1000).optional().describe("Ce qui est dit dans l’enregistrement (sinon Whisper le trouve)."),
        qualite: z.enum(["rapide", "qualite"]).default("rapide").describe("rapide = modèle 0.6B (léger) ; qualite = modèle 1.7B (meilleur, plus lent, ~8 Go de carte)."),
        langue: z.string().optional().describe("fr par défaut (en, es, de, it, pt…)."),
        output_path: z.string().optional().describe("Chemin absolu facultatif du .wav à créer."),
      },
    },
    async (args) => {
      try {
        return videoContent((await clonerVoix(args as never)) as never);
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
      }
    },
  );

  return server;
}
