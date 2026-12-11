import { spawn } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { exists, run } from "./voix.js";
import { ecouterFichier } from "./ecoute.js";

/**
 * Clonage de voix : Qwen3-TTS (Apache 2.0) apprend une voix à partir de 3 à 15 secondes
 * d'enregistrement, puis lui fait dire n'importe quel texte. Tout se passe sur l'ordinateur.
 * À utiliser seulement avec sa propre voix, ou avec la permission de la personne.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptClonage = path.join(root, "scripts", "cloner_voix.py");

const MODELES = {
  rapide: "Qwen/Qwen3-TTS-12Hz-0.6B-Base",
  qualite: "Qwen/Qwen3-TTS-12Hz-1.7B-Base",
} as const;

const LANGUES: Record<string, string> = {
  fr: "French", en: "English", es: "Spanish", de: "German", it: "Italian",
  pt: "Portuguese", ru: "Russian", ja: "Japanese", ko: "Korean", zh: "Chinese",
};

export type ClonerInput = {
  texte: string;
  voix_reference: string;
  texte_reference?: string;
  qualite?: "rapide" | "qualite";
  langue?: string;
  output_path?: string;
};

function lancerPython(args: string[], entree: string, timeoutMs: number) {
  return new Promise<{ code: number; out: string; err: string }>((resolve) => {
    let out = "";
    let err = "";
    let child;
    try {
      child = spawn(config.clonagePython, args, {
        windowsHide: true,
        env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      });
    } catch (error) {
      resolve({ code: -1, out, err: String(error) });
      return;
    }
    const minuterie = setTimeout(() => child.kill(), timeoutMs);
    child.stdout?.on("data", (d) => (out += String(d)));
    child.stderr?.on("data", (d) => (err += String(d)));
    child.on("error", (e) => resolve({ code: -1, out, err: e.message }));
    child.on("close", (code) => {
      clearTimeout(minuterie);
      resolve({ code: code ?? -1, out, err });
    });
    child.stdin?.end(entree, "utf8");
  });
}

/** « voix-alex-blague.wav » ou « voix-alex-blague » → sons/voix-alex-blague.wav ; sinon chemin absolu. */
export async function trouverReference(nom: string): Promise<string> {
  const brut = nom.trim();
  if (!brut) throw new ToolError("Donne l’enregistrement de la voix à cloner (voix_reference).");
  if (path.isAbsolute(brut)) {
    if (!(await exists(brut))) throw new ToolError(`Enregistrement introuvable : ${brut}`);
    return brut;
  }
  if (!/^[\w.\- ]+$/.test(brut)) throw new ToolError("Nom d’enregistrement invalide.");
  const essais = [brut, `${brut}.wav`, `${brut}.m4a`, `${brut}.mp3`].map((f) => path.join(root, "sons", f));
  for (const e of essais) if (await exists(e)) return e;
  throw new ToolError(`« ${brut} » introuvable dans le dossier sons. Donne un chemin absolu ou un fichier de sons\\.`);
}

export async function clonerVoix(input: ClonerInput) {
  const texte = input.texte?.trim();
  if (!texte) throw new ToolError("Écris le texte que la voix clonée doit dire.");
  const reference = await trouverReference(input.voix_reference);
  const langue = LANGUES[(input.langue || "fr").toLowerCase()] ?? input.langue ?? "French";
  const modele = config.clonageModele || MODELES[input.qualite ?? "rapide"];

  const tmpDir = path.join(os.tmpdir(), `321-clone-${randomUUID().slice(0, 8)}`);
  await mkdir(tmpDir, { recursive: true });
  try {
    // 1. Remet l'enregistrement en WAV mono 24 kHz, sans les silences du début, 15 s max.
    const refWav = path.join(tmpDir, "reference.wav");
    const ff = await run(config.ffmpeg, [
      "-v", "error", "-y", "-i", reference,
      "-af", "silenceremove=start_periods=1:start_threshold=-45dB,atrim=0:15",
      "-ac", "1", "-ar", "24000", refWav,
    ]);
    if (ff.code !== 0 || !(await exists(refWav))) {
      throw new ToolError(`FFmpeg n’a pas pu lire l’enregistrement. ${ff.err.slice(-300)}`);
    }

    // 2. Le texte de l'enregistrement aide beaucoup le clonage : Whisper le trouve si on ne le donne pas.
    let texteReference = input.texte_reference?.trim() || "";
    let sourceTexte = texteReference ? "donné" : "";
    if (!texteReference) {
      try {
        texteReference = (await ecouterFichier(refWav, { langue: (input.langue || "fr").toLowerCase() })).texte.trim();
        sourceTexte = texteReference ? "Whisper" : "";
      } catch {
        texteReference = "";
      }
    }

    // 3. Qwen3-TTS fait parler la voix.
    await mkdir(config.outputDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23);
    let dest = path.join(config.outputDir, `voix-clonee-${stamp}-${randomUUID().slice(0, 8)}.wav`);
    if (input.output_path) {
      if (!path.isAbsolute(input.output_path)) throw new ToolError("output_path doit être un chemin absolu.");
      dest = input.output_path;
    }
    const demande = JSON.stringify({
      texte, reference: refWav, texte_reference: texteReference || null, sortie: dest, modele, langue,
    });
    const r = await lancerPython([scriptClonage], demande, 30 * 60_000);
    const derniere = r.out.trim().split(/\r?\n/).pop() ?? "";
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(derniere);
    } catch {
      json = null;
    }
    if (!json) {
      throw new ToolError(
        `Le clonage n’a pas répondu. Installe-le avec « powershell -ExecutionPolicy Bypass -File scripts\\installer-clonage.ps1 ». ${r.err.slice(-300)}`,
      );
    }
    if (typeof json.erreur === "string") throw new ToolError(`Clonage : ${json.erreur}`);
    if (!(await exists(dest))) throw new ToolError("Le clonage n’a pas créé de fichier.");

    const data = await readFile(dest);
    return {
      data,
      mimeType: "audio/wav",
      savedPath: dest,
      info: {
        statut: "termine",
        type: "voix_clonee",
        fichier_local: dest,
        texte,
        voix_reference: reference,
        texte_reference: texteReference || null,
        texte_reference_trouve_par: sourceTexte || "aucun (timbre seulement)",
        modele,
        ...json,
        astuce:
          "Mets ce fichier sur un personnage : faire_parler_personnage (audio_path) pour que la bouche bouge, ou monter_film (repliques[].audio_path, hauteur 1.3 pour une voix de lutin).",
      },
    };
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
