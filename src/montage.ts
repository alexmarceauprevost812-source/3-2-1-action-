import { mkdir, readFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { exists, genererWav, run } from "./voix.js";

/**
 * Monteur : colle des scènes vidéo bout à bout et place les répliques
 * au bon moment. Tout se fait avec FFmpeg, sur l'ordinateur de l'utilisateur.
 */

export type Scene = {
  video_path: string;
  /** Garde seulement les N premières secondes de la scène. */
  garder_secondes?: number;
  /** Fige la dernière image pendant N secondes (pour laisser finir une réplique). */
  figer_fin_secondes?: number;
};

export type Replique = {
  /** Texte à faire dire (voix Piper) — ou audio_path pour un son déjà prêt. */
  texte?: string;
  audio_path?: string;
  voix?: string;
  locuteur?: number;
  /** Moment où la réplique commence, en secondes depuis le début du film. */
  debut_secondes: number;
  /** 1 = normal, 1.2 = plus aigu, 0.85 = plus grave. */
  hauteur?: number;
  /** 1 = normal, 1.3 = plus rapide. */
  vitesse?: number;
  /** 1 = normal. */
  volume?: number;
};

export type MontageInput = {
  scenes: Scene[];
  repliques?: Replique[];
  largeur?: number;
  hauteur_video?: number;
  images_par_seconde?: number;
  output_path?: string;
};

function absoluteExisting(p: string, what: string) {
  if (!path.isAbsolute(p)) throw new ToolError(`${what} doit être un chemin absolu : ${p}`);
  return p;
}

/** Durée d'un fichier, lue avec ffprobe (installé avec FFmpeg). */
async function duree(fichier: string): Promise<number> {
  const ffprobe = config.ffmpeg.replace(/ffmpeg(\.exe)?$/i, (m) => m.replace(/ffmpeg/i, "ffprobe"));
  const out: string[] = [];
  const { spawn } = await import("node:child_process");
  return new Promise((resolve) => {
    const child = spawn(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", fichier], {
      windowsHide: true,
    });
    child.stdout.on("data", (d) => out.push(String(d)));
    child.on("error", () => resolve(0));
    child.on("close", () => resolve(Number.parseFloat(out.join("").trim()) || 0));
  });
}

/** Construit le filtre de pitch/vitesse : asetrate change la hauteur ET la vitesse, atempo corrige. */
function filtreVoix(r: Replique, index: number, sampleRate: number) {
  const hauteur = r.hauteur && r.hauteur > 0 ? r.hauteur : 1;
  const vitesse = r.vitesse && r.vitesse > 0 ? r.vitesse : 1;
  const parts: string[] = [];
  if (hauteur !== 1) parts.push(`asetrate=${Math.round(sampleRate * hauteur)}`);
  // atempo accepte 0.5 à 2 : on enchaîne si besoin.
  // asetrate accélère déjà de « hauteur » : on compense pour garder la durée voulue.
  let tempo = vitesse / hauteur;
  while (tempo > 2) {
    parts.push("atempo=2");
    tempo /= 2;
  }
  while (tempo < 0.5) {
    parts.push("atempo=0.5");
    tempo /= 0.5;
  }
  if (tempo !== 1) parts.push(`atempo=${tempo.toFixed(4)}`);
  parts.push("aresample=44100", "aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=mono");
  if (r.volume !== undefined && r.volume !== 1) parts.push(`volume=${r.volume}`);
  const delai = Math.max(0, Math.round(r.debut_secondes * 1000));
  parts.push(`adelay=${delai}:all=1`);
  return `[${index}:a]${parts.join(",")}[v${index}]`;
}

async function sampleRateOf(fichier: string): Promise<number> {
  const data = await readFile(fichier).catch(() => null);
  // En-tête WAV : fréquence aux octets 24-27.
  if (data && data.length > 28 && data.toString("ascii", 0, 4) === "RIFF") return data.readUInt32LE(24);
  return 44100;
}

export async function monterFilm(input: MontageInput) {
  if (!input.scenes?.length) throw new ToolError("Donne au moins une scène.");
  if (input.scenes.length > 40) throw new ToolError("40 scènes au maximum.");
  const largeur = input.largeur ?? 480;
  const hauteur = input.hauteur_video ?? 832;
  const fps = input.images_par_seconde ?? 24;

  for (const s of input.scenes) {
    absoluteExisting(s.video_path, "video_path");
    if (!(await exists(s.video_path))) throw new ToolError(`Scène introuvable : ${s.video_path}`);
  }

  const tmp = path.join(os.tmpdir(), `321-montage-${randomUUID().slice(0, 8)}`);
  await mkdir(tmp, { recursive: true });
  try {
    // 1) Les scènes, mises à la même taille et à la même cadence, puis collées.
    const vArgs: string[] = ["-y", "-loglevel", "error"];
    const vFiltres: string[] = [];
    input.scenes.forEach((s, i) => {
      vArgs.push("-i", s.video_path);
      const f = [`[${i}:v]`];
      const chain: string[] = [];
      if (s.garder_secondes && s.garder_secondes > 0) chain.push(`trim=duration=${s.garder_secondes}`);
      chain.push("setpts=PTS-STARTPTS", `fps=${fps}`);
      chain.push(
        `scale=${largeur}:${hauteur}:force_original_aspect_ratio=decrease`,
        `pad=${largeur}:${hauteur}:(ow-iw)/2:(oh-ih)/2:color=black`,
        "setsar=1",
      );
      if (s.figer_fin_secondes && s.figer_fin_secondes > 0) {
        chain.push(`tpad=stop_mode=clone:stop_duration=${s.figer_fin_secondes}`);
      }
      vFiltres.push(`${f[0]}${chain.join(",")}[s${i}]`);
    });
    const concatIn = input.scenes.map((_, i) => `[s${i}]`).join("");
    vFiltres.push(`${concatIn}concat=n=${input.scenes.length}:v=1:a=0,format=yuv420p[v]`);
    const videoSeule = path.join(tmp, "video.mp4");
    vArgs.push("-filter_complex", vFiltres.join(";"), "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", videoSeule);
    const v = await run(config.ffmpeg, vArgs);
    if (v.code !== 0) {
      throw new ToolError(`FFmpeg n’a pas réussi à coller les scènes. Installe-le avec « winget install Gyan.FFmpeg ». ${v.err.slice(-300)}`);
    }
    const total = await duree(videoSeule);

    // 2) Les répliques : voix Piper (ou sons fournis), placées au bon moment.
    const repliques = input.repliques ?? [];
    const audios: string[] = [];
    for (const [i, r] of repliques.entries()) {
      if (r.audio_path) {
        absoluteExisting(r.audio_path, "audio_path");
        if (!(await exists(r.audio_path))) throw new ToolError(`Son introuvable : ${r.audio_path}`);
        audios.push(r.audio_path);
      } else if (r.texte?.trim()) {
        const wav = path.join(tmp, `replique-${i}.wav`);
        await genererWav(r.texte.trim(), wav, r.voix, r.locuteur);
        // On enlève les longs silences que certaines voix laissent entre les phrases.
        const court = path.join(tmp, `replique-${i}-court.wav`);
        const sr = await run(config.ffmpeg, [
          "-y", "-loglevel", "error", "-i", wav,
          "-af", "silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_duration=0.35:stop_threshold=-45dB",
          court,
        ]);
        audios.push(sr.code === 0 && (await exists(court)) ? court : wav);
      } else {
        throw new ToolError(`La réplique ${i + 1} n’a ni texte ni audio_path.`);
      }
    }

    const ext = ".mp4";
    let dest: string;
    if (input.output_path) {
      dest = absoluteExisting(input.output_path, "output_path");
    } else {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23);
      dest = path.join(config.outputDir, `film-${stamp}-${randomUUID().slice(0, 8)}${ext}`);
    }
    await mkdir(path.dirname(dest), { recursive: true });

    if (!audios.length) {
      const c = await run(config.ffmpeg, ["-n", "-loglevel", "error", "-i", videoSeule, "-c", "copy", dest]);
      if (c.code !== 0) throw new ToolError(`Impossible d’enregistrer le film. ${c.err.slice(-300)}`);
    } else {
      // Mélange des voix dans un fichier à part, puis on l'ajoute à la vidéo.
      const mix = path.join(tmp, "mix.wav");
      const aArgs: string[] = ["-y", "-loglevel", "error"];
      const aFiltres: string[] = [];
      for (const [i, a] of audios.entries()) {
        aArgs.push("-i", a);
        aFiltres.push(filtreVoix(repliques[i]!, i, await sampleRateOf(a)));
      }
      const mixIn = audios.map((_, i) => `[v${i}]`).join("");
      aFiltres.push(`${mixIn}amix=inputs=${audios.length}:normalize=0:duration=longest[m]`);
      aArgs.push("-filter_complex", aFiltres.join(";"), "-map", "[m]", mix);
      const a = await run(config.ffmpeg, aArgs);
      if (a.code !== 0) throw new ToolError(`FFmpeg n’a pas réussi à mélanger les voix. ${a.err.slice(-300)}`);

      const f = await run(config.ffmpeg, [
        "-n", "-loglevel", "error",
        "-i", videoSeule, "-i", mix,
        "-filter_complex", "[1:a]apad[a]",
        "-map", "0:v", "-map", "[a]",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "128k",
        "-t", String(total || 600),
        dest,
      ]);
      if (f.code !== 0) throw new ToolError(`Impossible d’ajouter le son au film. ${f.err.slice(-300)}`);
    }

    const data = await readFile(dest);
    return {
      data,
      mimeType: "video/mp4",
      savedPath: dest,
      info: {
        statut: "termine",
        type: "film",
        fichier_local: dest,
        scenes: input.scenes.length,
        repliques: repliques.length,
        duree_secondes: Math.round(total * 10) / 10,
        cout: "0 $ — monté sur ton ordinateur",
      },
    };
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}
