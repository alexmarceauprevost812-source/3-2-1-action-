import { spawn } from "node:child_process";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";

/**
 * Voix locale : Piper lit le texte à voix haute (gratuit, hors ligne),
 * puis FFmpeg colle la voix sur une vidéo si on en donne une.
 */

export type VoixInput = {
  texte: string;
  video_path?: string;
  debut_secondes?: number;
  output_path?: string;
};

function run(cmd: string, args: string[], input?: string): Promise<{ code: number; err: string }> {
  return new Promise((resolve) => {
    let err = "";
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true });
    } catch (error) {
      resolve({ code: -1, err: String(error) });
      return;
    }
    child.stderr?.on("data", (d) => (err += String(d)));
    child.on("error", (e) => resolve({ code: -1, err: e.message }));
    child.on("close", (code) => resolve({ code: code ?? -1, err }));
    if (input !== undefined) {
      child.stdin?.end(input, "utf8");
    } else {
      child.stdin?.end();
    }
  });
}

async function exists(p: string) {
  return stat(p).then(() => true).catch(() => false);
}

function outputFile(ext: string, wanted?: string) {
  if (wanted) {
    if (!path.isAbsolute(wanted)) throw new ToolError("output_path doit être un chemin absolu.");
    return wanted;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23);
  return path.join(config.outputDir, `voix-${stamp}-${randomUUID().slice(0, 8)}${ext}`);
}

export async function faireParler(input: VoixInput) {
  const texte = input.texte.trim();
  if (!texte) throw new ToolError("Écris une phrase à faire dire.");
  if (!(await exists(config.piperVoix))) {
    throw new ToolError(
      `Voix introuvable : ${config.piperVoix}. Télécharge-la avec : python -m piper.download_voices --data-dir voix fr_FR-siwis-medium`,
    );
  }

  const tmpDir = path.join(os.tmpdir(), `321-voix-${randomUUID().slice(0, 8)}`);
  await mkdir(tmpDir, { recursive: true });
  const wav = path.join(tmpDir, "voix.wav");
  try {
    const piper = await run(config.piperPython, ["-m", "piper", "-m", config.piperVoix, "-f", wav], texte);
    if (piper.code !== 0 || !(await exists(wav))) {
      throw new ToolError(
        `Piper n’a pas réussi à lire le texte. Installe-le avec « pip install piper-tts ». ${piper.err.slice(-300)}`,
      );
    }

    // Sans vidéo : on renvoie juste la voix.
    if (!input.video_path) {
      const dest = outputFile(".wav", input.output_path);
      await mkdir(path.dirname(dest), { recursive: true });
      const data = await readFile(wav);
      await writeFile(dest, data, { flag: "wx" });
      return { data, mimeType: "audio/wav", savedPath: dest, info: { statut: "termine", type: "voix", fichier_local: dest, texte } };
    }

    if (!path.isAbsolute(input.video_path) || !(await exists(input.video_path))) {
      throw new ToolError("video_path doit être le chemin absolu d’une vidéo existante.");
    }
    const delaiMs = Math.max(0, Math.round((input.debut_secondes ?? 0) * 1000));
    const dest = outputFile(".mp4", input.output_path);
    await mkdir(path.dirname(dest), { recursive: true });
    const ff = await run(config.ffmpeg, [
      "-n",
      "-loglevel", "error",
      "-i", input.video_path,
      "-i", wav,
      "-filter_complex", `[1:a]adelay=${delaiMs}|${delaiMs},apad[a]`,
      "-map", "0:v",
      "-map", "[a]",
      "-c:v", "copy",
      "-c:a", "aac",
      "-shortest",
      dest,
    ]);
    if (ff.code !== 0) {
      throw new ToolError(
        `FFmpeg n’a pas réussi à coller la voix. Installe-le avec « winget install Gyan.FFmpeg », puis redémarre Claude. ${ff.err.slice(-300)}`,
      );
    }
    const data = await readFile(dest);
    return {
      data,
      mimeType: "video/mp4",
      savedPath: dest,
      info: {
        statut: "termine",
        type: "video_avec_voix",
        fichier_local: dest,
        texte,
        debut_secondes: delaiMs / 1000,
        note: "Si la phrase est plus longue que la vidéo, la fin est coupée.",
      },
    };
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
