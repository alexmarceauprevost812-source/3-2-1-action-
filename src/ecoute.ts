import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { exists } from "./voix.js";

/**
 * Oreilles de 3-2-1-action : Whisper (faster-whisper) transcrit un son ou une vidéo,
 * et le micro de l'ordinateur enregistre ta vraie voix (avec un décompte 3, 2, 1).
 * Tout se passe sur l'ordinateur, gratuitement.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptWhisper = path.join(root, "scripts", "whisper_transcrire.py");

export type Segment = { debut: number; fin: number; texte: string; mots?: Array<{ debut: number; fin: number; mot: string }> };
export type Transcription = {
  texte: string;
  langue: string;
  duree_secondes: number;
  segments: Segment[];
  appareil: string;
  modele: string;
};

function lancer(
  cmd: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number } = {},
): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let child;
    try {
      child = spawn(cmd, args, {
        cwd: options.cwd,
        windowsHide: true,
        env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      });
    } catch (error) {
      resolve({ code: -1, out, err: String(error) });
      return;
    }
    const minuterie = options.timeoutMs
      ? setTimeout(() => child.kill(), options.timeoutMs)
      : undefined;
    child.stdout?.on("data", (d) => (out += String(d)));
    child.stderr?.on("data", (d) => (err += String(d)));
    child.on("error", (e) => resolve({ code: -1, out, err: e.message }));
    child.on("close", (code) => {
      if (minuterie) clearTimeout(minuterie);
      resolve({ code: code ?? -1, out, err });
    });
    child.stdin?.end();
  });
}

function horodatage() {
  return `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23)}-${randomUUID().slice(0, 8)}`;
}

function cheminSortie(prefixe: string, ext: string, voulu?: string) {
  if (voulu) {
    if (!path.isAbsolute(voulu)) throw new ToolError("output_path doit être un chemin absolu.");
    return voulu;
  }
  return path.join(config.outputDir, `${prefixe}-${horodatage()}${ext}`);
}

/** Fait tourner Whisper sur un fichier son ou vidéo. */
export async function ecouterFichier(
  fichier: string,
  options: { langue?: string; modele?: string; mots?: boolean } = {},
): Promise<Transcription> {
  if (!path.isAbsolute(fichier) || !(await exists(fichier))) {
    throw new ToolError("Donne le chemin absolu d’un son ou d’une vidéo qui existe.");
  }
  const args = [
    scriptWhisper,
    "--fichier", fichier,
    "--modele", options.modele || config.whisperModele,
    "--langue", options.langue || config.whisperLangue,
    "--appareil", config.whisperAppareil,
  ];
  if (options.mots) args.push("--mots");
  const r = await lancer(config.whisperPython, args, { timeoutMs: 30 * 60_000 });
  const derniereLigne = r.out.trim().split(/\r?\n/).pop() ?? "";
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(derniereLigne);
  } catch {
    json = null;
  }
  if (!json) {
    throw new ToolError(
      `Whisper n’a pas répondu. Vérifie Python et installe Whisper avec « python -m pip install faster-whisper ». ${r.err.slice(-300)}`,
    );
  }
  if (typeof json.erreur === "string") throw new ToolError(`Whisper : ${json.erreur}`);
  return json as unknown as Transcription;
}

function tempsSrt(s: number) {
  const ms = Math.max(0, Math.round(s * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  const reste = ms % 1000;
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(h)}:${p(m)}:${p(sec)},${p(reste, 3)}`;
}

export function versSrt(segments: Segment[]) {
  return segments
    .filter((s) => s.texte)
    .map((s, i) => `${i + 1}\n${tempsSrt(s.debut)} --> ${tempsSrt(s.fin)}\n${s.texte}\n`)
    .join("\n");
}

export type TranscrireInput = {
  fichier_path: string;
  langue?: string;
  modele?: string;
  mots?: boolean;
  sous_titres_sur_video?: boolean;
  output_path?: string;
};

/** Transcrit, garde un .srt, et (si demandé) incruste les sous-titres dans la vidéo. */
export async function transcrire(input: TranscrireInput) {
  const t = await ecouterFichier(input.fichier_path, input);
  await mkdir(config.outputDir, { recursive: true });
  const srt = path.join(config.outputDir, `sous-titres-${horodatage()}.srt`);
  await writeFile(srt, versSrt(t.segments), "utf8");
  const info = { statut: "termine", type: "transcription", fichier_srt: srt, ...t };

  if (!input.sous_titres_sur_video) return { info };
  if (!/\.(mp4|mov|mkv|webm)$/i.test(input.fichier_path)) {
    throw new ToolError("Les sous-titres incrustés demandent une vidéo (.mp4, .mov, .mkv ou .webm).");
  }
  if (!t.segments.length) throw new ToolError("Whisper n’a entendu aucune parole : pas de sous-titres à mettre.");

  const dest = cheminSortie("sous-titree", ".mp4", input.output_path);
  await mkdir(path.dirname(dest), { recursive: true });
  // Sous Windows, le filtre « subtitles » se mélange avec « C: » : on lance FFmpeg
  // dans le dossier du .srt et on lui donne juste le nom du fichier.
  const ff = await lancer(
    config.ffmpeg,
    [
      "-n", "-loglevel", "error",
      "-i", input.fichier_path,
      "-vf", `subtitles=${path.basename(srt)}:force_style='FontName=Arial,FontSize=16,Outline=2,Shadow=0,MarginV=24'`,
      "-c:a", "copy",
      dest,
    ],
    { cwd: path.dirname(srt), timeoutMs: 10 * 60_000 },
  );
  if (ff.code !== 0 || !(await exists(dest))) {
    throw new ToolError(`FFmpeg n’a pas réussi à incruster les sous-titres. ${ff.err.slice(-300)}`);
  }
  const data = await readFile(dest);
  return {
    data,
    mimeType: "video/mp4",
    savedPath: dest,
    info: { ...info, type: "video_sous_titree", fichier_local: dest },
  };
}

/** Liste les micros vus par FFmpeg (Windows : DirectShow). */
export async function listerMicros(): Promise<string[]> {
  if (process.platform !== "win32") {
    throw new ToolError("La liste des micros marche pour l’instant seulement sous Windows.");
  }
  const r = await lancer(config.ffmpeg, ["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"]);
  const micros = [...r.err.matchAll(/"([^"]+)"\s*\(audio\)/g)].map((m) => m[1] ?? "").filter(Boolean);
  if (!micros.length && r.code === -1) {
    throw new ToolError("FFmpeg est introuvable. Installe-le avec « winget install Gyan.FFmpeg », puis redémarre Claude.");
  }
  return [...new Set(micros)];
}

/** Petit décompte sonore 3, 2, 1… action ! (bips de l'ordinateur). */
async function decompte() {
  if (process.platform !== "win32") return;
  await lancer("powershell", [
    "-NoProfile",
    "-Command",
    "[console]::beep(660,180); Start-Sleep -m 820; [console]::beep(660,180); Start-Sleep -m 820; [console]::beep(660,180); Start-Sleep -m 820; [console]::beep(1320,350)",
  ]);
}

export type EnregistrerInput = {
  secondes: number;
  micro?: string;
  decompte?: boolean;
  couper_silences?: boolean;
  transcrire?: boolean;
  output_path?: string;
};

/** Enregistre ta voix au micro, coupe les silences du début et de la fin, puis la transcrit. */
export async function enregistrerVoix(input: EnregistrerInput) {
  if (process.platform !== "win32") {
    throw new ToolError("L’enregistrement au micro marche pour l’instant seulement sous Windows.");
  }
  const secondes = Math.min(60, Math.max(1, input.secondes));
  let micro = input.micro?.trim() || config.micro;
  if (!micro) {
    const micros = await listerMicros();
    if (!micros.length) throw new ToolError("Aucun micro trouvé. Branche un micro ou vérifie les paramètres de son de Windows.");
    micro = micros[0] ?? "";
  }
  if (/["\r\n]/.test(micro)) throw new ToolError("Nom de micro invalide.");

  const dest = cheminSortie("ma-voix", ".wav", input.output_path);
  if (await exists(dest)) throw new ToolError(`Le fichier existe déjà : ${dest}`);
  await mkdir(path.dirname(dest), { recursive: true });
  const tmpDir = path.join(os.tmpdir(), `321-micro-${randomUUID().slice(0, 8)}`);
  await mkdir(tmpDir, { recursive: true });
  const brut = path.join(tmpDir, "brut.wav");

  try {
    if (input.decompte !== false) await decompte();
    const rec = await lancer(
      config.ffmpeg,
      ["-y", "-loglevel", "error", "-f", "dshow", "-i", `audio=${micro}`, "-t", String(secondes), "-ac", "1", "-ar", "44100", brut],
      { timeoutMs: (secondes + 20) * 1000 },
    );
    if (rec.code !== 0 || !(await exists(brut))) {
      throw new ToolError(`Le micro « ${micro} » n’a pas enregistré. Essaie lister_micros pour choisir le bon. ${rec.err.slice(-300)}`);
    }

    let final = brut;
    if (input.couper_silences !== false) {
      const coupe = path.join(tmpDir, "coupe.wav");
      const seuil = "-45dB";
      const filtre = [
        `silenceremove=start_periods=1:start_threshold=${seuil}:start_silence=0.08`,
        "areverse",
        `silenceremove=start_periods=1:start_threshold=${seuil}:start_silence=0.15`,
        "areverse",
      ].join(",");
      const c = await lancer(config.ffmpeg, ["-y", "-loglevel", "error", "-i", brut, "-af", filtre, coupe]);
      if (c.code === 0 && (await exists(coupe))) {
        const taille = (await readFile(coupe)).length;
        if (taille > 4410 * 2) final = coupe; // garde l'original si tout a été « coupé » (micro muet).
      }
    }
    const data = await readFile(final);
    await writeFile(dest, data, { flag: "wx" });

    let transcription: Transcription | { erreur: string } | undefined;
    if (input.transcrire !== false) {
      try {
        transcription = await ecouterFichier(dest);
      } catch (error) {
        transcription = { erreur: error instanceof Error ? error.message : String(error) };
      }
    }
    return {
      data,
      mimeType: "audio/wav",
      savedPath: dest,
      info: {
        statut: "termine",
        type: "ma_voix",
        micro,
        fichier_local: dest,
        astuce: "Pour la mettre sur un personnage : monter_film avec repliques[].audio_path = ce fichier (hauteur 1.3 pour une voix de lutin).",
        transcription,
      },
    };
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
