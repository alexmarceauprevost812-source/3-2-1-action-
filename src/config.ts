import { config as loadEnv } from "dotenv";

loadEnv({ quiet: true });

export const config = {
  falKey: process.env.FAL_KEY?.trim() ?? "",
  falModel:
    process.env.FAL_VIDEO_MODEL?.trim() ||
    "fal-ai/kling-video/v3/pro/image-to-video",
  geminiKey:
    process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || "",
  geminiModel: process.env.GEMINI_VIDEO_MODEL?.trim() || "gemini-3.8-flash",
  maxMediaBytes:
    Number.parseInt(process.env.MAX_MEDIA_MB || "200", 10) * 1024 * 1024,
} as const;

export function configurationStatus() {
  return {
    animation: {
      configuree: Boolean(config.falKey),
      fournisseur: "fal.ai",
      modele: config.falModel,
      variable_manquante: config.falKey ? null : "FAL_KEY",
    },
    analyse_video: {
      configuree: Boolean(config.geminiKey),
      fournisseur: "Google Gemini",
      modele: config.geminiModel,
      variable_manquante: config.geminiKey ? null : "GEMINI_API_KEY",
    },
    limite_media_mio: Math.floor(config.maxMediaBytes / 1024 / 1024),
  };
}
