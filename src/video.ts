import { GoogleGenAI } from "@google/genai";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { loadMedia, type MediaInput } from "./media.js";

const INLINE_LIMIT = 18 * 1024 * 1024;
const DEFAULT_PROMPT = `Analyse cette vidéo comme un séquenceur temporel, pas comme une image isolée.
Réponds en français avec :
1. un résumé fidèle ;
2. une chronologie avec des repères MM:SS ;
3. les mouvements, actions, changements de scène et relations de cause à effet ;
4. les dialogues, sons ou musiques réellement perceptibles ;
5. les incertitudes, sans inventer ce qui n’est pas visible ou audible.`;

export type VideoAnalysisInput = MediaInput & { question?: string };

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function analyzeVideo(input: VideoAnalysisInput) {
  if (!config.geminiKey) {
    throw new ToolError(
      "Analyse vidéo non configurée : ajoute GEMINI_API_KEY dans l’environnement du serveur MCP.",
    );
  }
  const media = await loadMedia(input, "video");
  const ai = new GoogleGenAI({ apiKey: config.geminiKey });
  let uploadedName: string | undefined;

  try {
    let videoPart: Record<string, unknown>;
    if (media.data.length <= INLINE_LIMIT) {
      videoPart = {
        inlineData: {
          mimeType: media.mimeType,
          data: media.data.toString("base64"),
        },
      };
    } else {
      const uploaded = await ai.files.upload({
        file: new Blob([new Uint8Array(media.data)], { type: media.mimeType }),
        config: { mimeType: media.mimeType },
      });
      uploadedName = uploaded.name;
      if (!uploadedName) throw new ToolError("Le téléversement vidéo n’a pas renvoyé d’identifiant.");
      let remoteFile = uploaded;
      for (let attempt = 0; remoteFile.state === "PROCESSING" && attempt < 120; attempt += 1) {
        await wait(2_000);
        remoteFile = await ai.files.get({ name: uploadedName });
      }
      if (remoteFile.state !== "ACTIVE" || !remoteFile.uri) {
        throw new ToolError(
          `La vidéo téléversée n’est pas prête (état : ${remoteFile.state || "inconnu"}).`,
        );
      }
      videoPart = {
        fileData: { fileUri: remoteFile.uri, mimeType: media.mimeType },
      };
    }

    const question = input.question?.trim() || DEFAULT_PROMPT;
    const response = await ai.models.generateContent({
      model: config.geminiModel,
      contents: [
        {
          role: "user",
          parts: [
            videoPart,
            {
              text: `${question}\n\nAppuie tes réponses sur le contenu réel de la vidéo et signale toute incertitude.`,
            },
          ],
        },
      ],
    });
    if (!response.text) throw new ToolError("Le modèle n’a renvoyé aucune analyse textuelle.");

    return {
      statut: "termine",
      analyse: response.text,
      modele: config.geminiModel,
      source: input.chemin ? "fichier_local" : "url_https",
      taille_octets: media.data.length,
      audio_transmis_au_modele: true,
      note: "La vidéo complète a été transmise au modèle multimodal ; aucune extraction de captures isolées n’a été substituée.",
    };
  } finally {
    if (uploadedName) {
      await ai.files.delete({ name: uploadedName }).catch(() => undefined);
    }
  }
}
