import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { animateImage, type AnimationInput } from "./animation.js";
import { configurationStatus } from "./config.js";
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
        "Crée une vraie vidéo fluide à partir d’une image et d’une description de mouvement. Fournis image_path OU image_url. Le clip dure 5 secondes par défaut.",
      inputSchema: {
        ...imageSource,
        prompt: z
          .string()
          .min(3)
          .max(4000)
          .describe("Décris les actions, le mouvement de caméra, le rythme et l’ambiance."),
        duree: z.number().int().min(3).max(15).default(5),
        audio: z.boolean().default(false),
        negative_prompt: z.string().max(1000).optional(),
        cfg_scale: z.number().min(0).max(1).default(0.5),
        output_path: z
          .string()
          .optional()
          .describe("Chemin absolu facultatif d’un nouveau fichier .mp4 à créer."),
      },
    },
    async (args) => result(() => animateImage(args as AnimationInput)),
  );

  server.registerTool(
    "regarder_video",
    {
      description:
        "Analyse la vidéo complète et son audio : résumé, chronologie, mouvements, scènes, sons et incertitudes. Fournis video_path OU video_url.",
      inputSchema: videoSource,
    },
    async (args) => result(() => analyzeVideo(args as VideoAnalysisInput)),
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
    async (args) => result(() => analyzeVideo(args as VideoAnalysisInput)),
  );

  return server;
}
