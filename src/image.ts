// Créer une image à partir d'une phrase, sur la carte graphique de l'utilisateur.
// Modèle par défaut : Z-Image-Turbo (Tongyi-MAI / Alibaba, licence Apache 2.0), via ComfyUI.
import { randomInt, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { comfy, fillWorkflow } from "./local.js";

export type FormatImage = "carre" | "vertical" | "horizontal";

/** Tailles pour Z-Image-Turbo (multiples de 16, environ 1 mégapixel). */
export const TAILLES_IMAGE: Record<FormatImage, { largeur: number; hauteur: number }> = {
  carre: { largeur: 1024, hauteur: 1024 },
  vertical: { largeur: 768, hauteur: 1344 },
  horizontal: { largeur: 1344, hauteur: 768 },
};

export interface CreerImageInput {
  prompt: string;
  format?: FormatImage;
  graine?: number;
  output_path?: string;
}

type Fichier = { filename: string; subfolder?: string; type?: string };

const EXT_IMAGES = [".png", ".jpg", ".jpeg", ".webp"];

export function trouverImage(outputs: Record<string, Record<string, unknown>>): Fichier | null {
  for (const sortie of Object.values(outputs ?? {})) {
    for (const liste of Object.values(sortie ?? {})) {
      if (!Array.isArray(liste)) continue;
      for (const f of liste as Fichier[]) {
        if (
          f && typeof f.filename === "string" && f.type !== "temp" &&
          EXT_IMAGES.includes(path.extname(f.filename).toLowerCase())
        ) {
          return f;
        }
      }
    }
  }
  return null;
}

async function chargerWorkflow(): Promise<Record<string, unknown>> {
  let texte: string;
  try {
    texte = await readFile(config.comfyWorkflowImage, "utf8");
  } catch {
    throw new ToolError(
      `Workflow d’image introuvable : ${config.comfyWorkflowImage}. Voir workflows/README.md, section « Créer une image ».`,
    );
  }
  if (!texte.includes("__PROMPT__")) {
    throw new ToolError(`Le workflow ${path.basename(config.comfyWorkflowImage)} doit contenir le marqueur __PROMPT__.`);
  }
  return JSON.parse(texte) as Record<string, unknown>;
}

export async function creerImage(input: CreerImageInput) {
  const prompt = input.prompt?.trim();
  if (!prompt) throw new ToolError("Décris l’image à créer (prompt).");
  if (input.output_path && !path.isAbsolute(input.output_path)) {
    throw new ToolError("output_path doit être un chemin absolu.");
  }
  const taille = TAILLES_IMAGE[input.format ?? "carre"];
  const graine = input.graine ?? randomInt(0, 2 ** 31);
  const debut = Date.now();

  const workflow = fillWorkflow(await chargerWorkflow(), {
    __PROMPT__: prompt,
    __LARGEUR__: taille.largeur,
    __HAUTEUR__: taille.hauteur,
    __SEED__: graine,
  });

  const envoi = await comfy("/prompt", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: workflow, client_id: "3-2-1-action" }),
  });
  if (!envoi.ok) {
    const detail = (await envoi.text()).slice(0, 400);
    throw new ToolError(
      `ComfyUI a refusé le workflow d’image (HTTP ${envoi.status}). Les modèles de Z-Image-Turbo sont-ils téléchargés ? ${detail}`,
    );
  }
  const { prompt_id: id } = (await envoi.json()) as { prompt_id?: string };
  if (!id) throw new ToolError("ComfyUI n’a pas renvoyé de numéro de tâche.");

  const limite = Date.now() + config.comfyTimeoutMs;
  let fichier: Fichier | null = null;
  while (Date.now() < limite) {
    const r = await comfy(`/history/${encodeURIComponent(id)}`);
    if (r.ok) {
      const historique = (await r.json()) as Record<
        string,
        { status?: { status_str?: string }; outputs?: Record<string, Record<string, unknown>> }
      >;
      const entree = historique[id];
      if (entree?.status?.status_str === "error") {
        throw new ToolError("ComfyUI a échoué pendant la création de l’image. Regarde la fenêtre de ComfyUI pour le détail.");
      }
      if (entree?.outputs && Object.keys(entree.outputs).length > 0) {
        fichier = trouverImage(entree.outputs);
        if (!fichier) throw new ToolError("Le workflow est terminé mais n’a produit aucune image (ajoute un nœud SaveImage).");
        break;
      }
    }
    await new Promise((ok) => setTimeout(ok, config.comfyPollMs));
  }
  if (!fichier) throw new ToolError("L’image n’était pas prête à temps. Augmente COMFYUI_TIMEOUT_MIN.");

  const params = new URLSearchParams({
    filename: fichier.filename,
    subfolder: fichier.subfolder ?? "",
    type: fichier.type ?? "output",
  });
  const telechargement = await comfy(`/view?${params}`);
  if (!telechargement.ok) throw new ToolError(`Impossible de récupérer l’image (HTTP ${telechargement.status}).`);
  const data = Buffer.from(await telechargement.arrayBuffer());

  const ext = path.extname(fichier.filename).toLowerCase() || ".png";
  const savedPath =
    input.output_path ??
    path.join(
      config.outputDir,
      `image-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23)}-${randomUUID().slice(0, 8)}${ext}`,
    );
  await mkdir(path.dirname(savedPath), { recursive: true });
  try {
    await writeFile(savedPath, data, { flag: "wx" });
  } catch (erreur) {
    if ((erreur as NodeJS.ErrnoException).code === "EEXIST") {
      throw new ToolError("Le fichier de sortie existe déjà ; choisis un nouveau chemin.");
    }
    throw erreur;
  }

  return {
    data,
    mimeType: ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : ext === ".webp" ? "image/webp" : "image/png",
    savedPath,
    info: {
      statut: "termine",
      moteur: "local (ComfyUI, Z-Image-Turbo)",
      fichier_local: savedPath,
      largeur: taille.largeur,
      hauteur: taille.hauteur,
      graine,
      temps_generation_secondes: Math.round((Date.now() - debut) / 1000),
      cout: "0 $ — calculé par ta propre carte graphique",
      conseil: "Pour l’animer : animer_image ou lancer_animation avec image_path = fichier_local.",
    },
  };
}
