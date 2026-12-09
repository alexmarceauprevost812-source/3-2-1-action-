import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { animateImage, type AnimationInput } from "./animation.js";
import { pathToFileURL } from "node:url";
import { config, configurationStatus } from "./config.js";
import { animateImageLocal } from "./local.js";
import { publicError } from "./errors.js";
import { analyzeVideo, type VideoAnalysisInput } from "./video.js";

const imageSource = {
  image_path: z.string().optional().describe("Chemin absolu de l’image locale."),
  image_url: z.string().url().optional().describe("URL HTTPS publique de l’image."),
};

const videoSource = {
  video_path: z.string().optional().describe("Chemin absolu de la vidéo locale."),
  video_url: z.string().url().optional().describe("URL HTTPS publique de la vidéo."),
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

async function animate(args: Record<string, unknown>) {
  const media = toMedia(args as SourceArgs);
  if (config.videoBackend === "fal") {
    return result(() => animateImage({ ...(args as AnimationInput), ...media }));
  }
  try {
    const video = await animateImageLocal({
      ...media,
      prompt: String(args.prompt),
      duree: Number(args.duree ?? 5),
      negative_prompt: args.negative_prompt as string | undefined,
      output_path: args.output_path as string | undefined,
    });
    const content: Array<Record<string, unknown>> = [
      { type: "text", text: JSON.stringify(video.info, null, 2) },
    ];
    const uri = pathToFileURL(video.savedPath).toString();
    if (video.data.length <= config.inlineVideoMaxBytes) {
      // La vidéo elle-même voyage dans la réponse, pour revenir dans le chat.
      content.push({
        type: "resource",
        resource: { uri, mimeType: video.mimeType, blob: video.data.toString("base64") },
      });
    }
    content.push({
      type: "resource_link",
      uri,
      name: video.savedPath.split(/[\\/]/).pop(),
      mimeType: video.mimeType,
      description: "Vidéo générée localement par 3-2-1-action",
    });
    return { content } as { content: never[] };
  } catch (error) {
    return { isError: true, content: [{ type: "text" as const, text: publicError(error) }] };
  }
}

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "3-2-1-action",
    version: "0.1.0",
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
        { type: "text" as const, text: JSON.stringify(configurationStatus(), null, 2) },
      ],
    }),
  );

  server.registerTool(
    "animer_image",
    {
      description:
        "Crée une vraie vidéo fluide à partir d’une image et d’une description de mouvement. Par défaut, la vidéo est calculée gratuitement par l’IA locale (ComfyUI) sur la carte graphique de l’utilisateur, puis renvoyée dans la réponse. Fournis image_path OU image_url. Le clip dure 5 secondes par défaut.",
      inputSchema: {
        ...imageSource,
        prompt: z
          .string()
          .min(3)
          .max(4000)
          .describe("Décris les actions, le mouvement de caméra, le rythme et l’ambiance."),
        duree: z.number().int().min(3).max(15).default(5),
        audio: z.boolean().default(false).describe("Mode fal.ai seulement."),
        negative_prompt: z.string().max(1000).optional(),
        cfg_scale: z.number().min(0).max(1).default(0.5).describe("Mode fal.ai seulement."),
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

  return server;
}
