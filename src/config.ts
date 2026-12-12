import { config as loadEnv } from "dotenv";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
loadEnv({ quiet: true, path: path.join(root, ".env") });

const backend = (process.env.VIDEO_BACKEND?.trim().toLowerCase() || "local") as "local" | "fal";

export const config = {
  falKey: process.env.FAL_KEY?.trim() ?? "",
  falModel:
    process.env.FAL_VIDEO_MODEL?.trim() ||
    "fal-ai/kling-video/v3/pro/image-to-video",
  geminiKey:
    process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || "",
  geminiModel: process.env.GEMINI_VIDEO_MODEL?.trim() || "gemini-3.8-flash",
  videoBackend: backend === "fal" ? "fal" : "local",
  comfyUrl: process.env.COMFYUI_URL?.trim() || "http://127.0.0.1:8188",
  comfyWorkflow: path.resolve(
    root,
    process.env.COMFYUI_WORKFLOW?.trim() || "workflows/animation-locale.json",
  ),
  comfyWorkflowDebutFin: path.resolve(
    root,
    process.env.COMFYUI_WORKFLOW_DEBUT_FIN?.trim() || "workflows/animation-debut-fin.json",
  ),
  comfyWorkflowParole: path.resolve(
    root,
    process.env.COMFYUI_WORKFLOW_PAROLE?.trim() || "workflows/parler-talkinghead.json",
  ),
  comfyWorkflowImage: path.resolve(
    root,
    process.env.COMFYUI_WORKFLOW_IMAGE?.trim() || "workflows/image-zimage-turbo.json",
  ),
  comfyWorkflowApercu: path.resolve(
    root,
    process.env.COMFYUI_WORKFLOW_APERCU?.trim() || "workflows/animation-apercu.json",
  ),
  comfyWorkflowApercuDebutFin: path.resolve(
    root,
    process.env.COMFYUI_WORKFLOW_APERCU_DEBUT_FIN?.trim() || "workflows/animation-apercu-debut-fin.json",
  ),
  comfyWorkflowRetouche: path.resolve(
    root,
    process.env.COMFYUI_WORKFLOW_RETOUCHE?.trim() || "workflows/image-zimage-retouche.json",
  ),
  comfyTimeoutMs: Number.parseFloat(process.env.COMFYUI_TIMEOUT_MIN || "30") * 60_000,
  /** animer_image attend la vidéo au plus ce temps ; ensuite il répond avec un numéro de suivi (0 = attendre jusqu'à la fin). */
  animerAttenteMaxS: Math.max(0, Number.parseFloat(process.env.ANIMER_ATTENTE_MAX_S || "50") || 0),
  comfyPollMs: Number.parseInt(process.env.COMFYUI_POLL_MS || "2000", 10),
  localFps: Number.parseInt(process.env.LOCAL_FPS || "24", 10),
  outputDir:
    process.env.SORTIE_VIDEOS?.trim() || path.join(os.homedir(), "Videos", "3-2-1-action"),
  comfyInputDir: process.env.COMFYUI_DOSSIER_ENTREE?.trim() || "",
  piperPython: process.env.PIPER_PYTHON?.trim() || "python",
  piperVoix: path.resolve(root, process.env.PIPER_VOIX?.trim() || "voix/fr_FR-siwis-medium.onnx"),
  ffmpeg: process.env.FFMPEG?.trim() || "ffmpeg",
  whisperPython: process.env.WHISPER_PYTHON?.trim() || process.env.PIPER_PYTHON?.trim() || "python",
  whisperModele: process.env.WHISPER_MODELE?.trim() || "small",
  whisperLangue: process.env.WHISPER_LANGUE?.trim() || "fr",
  whisperAppareil: (["cuda", "cpu"].includes(process.env.WHISPER_APPAREIL?.trim() ?? "")
    ? process.env.WHISPER_APPAREIL!.trim()
    : "auto") as "auto" | "cuda" | "cpu",
  micro: process.env.MICRO?.trim() || "",
  clonagePython: process.env.CLONAGE_PYTHON?.trim() || "python",
  clonageModele: process.env.CLONAGE_MODELE?.trim() || "",
  /** Renvoyer l'image dans la réponse de l'outil (non pour les IA qui la refusent, ex. Kimi). */
  imageDansChat: !["non", "no", "0", "false"].includes(process.env.IMAGE_DANS_CHAT?.trim().toLowerCase() ?? ""),
  inlineVideoMaxBytes: Number.parseInt(process.env.VIDEO_DANS_CHAT_MAX_MB || "20", 10) * 1024 * 1024,
  maxMediaBytes:
    Number.parseInt(process.env.MAX_MEDIA_MB || "200", 10) * 1024 * 1024,
} as const;

export function configurationStatus() {
  return {
    moteur_video: config.videoBackend,
    animation_locale: {
      actif: config.videoBackend === "local",
      comfyui: config.comfyUrl,
      workflow: config.comfyWorkflow,
      workflow_debut_fin: config.comfyWorkflowDebutFin,
      workflow_parole: config.comfyWorkflowParole,
      workflow_image: config.comfyWorkflowImage,
      dossier_videos: config.outputDir,
    },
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
    whisper: {
      moteur: "faster-whisper (local, gratuit)",
      modele: config.whisperModele,
      langue: config.whisperLangue,
      appareil: config.whisperAppareil,
      micro: config.micro || "automatique (premier micro trouvé)",
      installation: "python -m pip install faster-whisper",
    },
    clonage_voix: {
      moteur: "Qwen3-TTS (local, gratuit, Apache 2.0)",
      python: config.clonagePython,
      modele: config.clonageModele || "Qwen/Qwen3-TTS-12Hz-0.6B-Base (rapide) ou 1.7B (qualite)",
      installation: "powershell -ExecutionPolicy Bypass -File scripts\\installer-clonage.ps1",
    },
    limite_media_mio: Math.floor(config.maxMediaBytes / 1024 / 1024),
  };
}
