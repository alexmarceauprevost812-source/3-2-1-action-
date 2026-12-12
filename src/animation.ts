import { fal } from "@fal-ai/client";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { imageSourceUrl, saveRemoteMedia, type MediaInput } from "./media.js";

export type AnimationInput = MediaInput & {
  prompt: string;
  duree: number;
  audio: boolean;
  negative_prompt?: string;
  cfg_scale: number;
  output_path?: string;
};

type FalVideoResult = {
  data?: { video?: { url?: string; content_type?: string; file_size?: number } };
  requestId?: string;
};

export async function animateImage(input: AnimationInput) {
  if (!config.falKey) {
    throw new ToolError(
      "Animation non configurée : ajoute FAL_KEY dans l’environnement du serveur MCP.",
    );
  }
  fal.config({ credentials: config.falKey });
  const startImageUrl = await imageSourceUrl(input);
  const result = (await fal.subscribe(config.falModel, {
    input: {
      prompt: input.prompt,
      start_image_url: startImageUrl,
      duration: String(input.duree),
      generate_audio: input.audio,
      negative_prompt:
        input.negative_prompt ||
        "blur, distort, low quality, frame jumps, slideshow, frozen motion, morphing artifacts",
      cfg_scale: input.cfg_scale,
      enable_safety_checker: true,
    },
    logs: false,
  })) as FalVideoResult;

  const videoUrl = result.data?.video?.url;
  if (!videoUrl) {
    throw new ToolError("Le modèle a terminé sans renvoyer d’URL vidéo exploitable.");
  }
  if (input.output_path) await saveRemoteMedia(videoUrl, input.output_path);

  return {
    statut: "termine",
    video_url: videoUrl,
    fichier_local: input.output_path || null,
    duree_demandee_secondes: input.duree,
    audio_demande: input.audio,
    modele: config.falModel,
    request_id: result.requestId || null,
    note: "La fluidité et les mouvements sont générés par le modèle ; ils ne sont pas un assemblage d’images fixes.",
  };
}
