import { constants } from "node:fs";
import { copyFile, mkdir, readFile, stat, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { exists, run } from "./voix.js";

/**
 * Sort une image d'une vidéo (la dernière par défaut), avec FFmpeg.
 * Sert à enchaîner les clips : la dernière image d'une scène devient
 * l'image de départ de la suivante, et le film continue sans coupure.
 */
export type ExtraireInput = {
  video_path: string;
  /** « fin » (dernière image, par défaut), « debut », ou un moment en secondes. */
  moment?: "fin" | "debut" | number;
  output_path?: string;
};

export async function extraireImage(input: ExtraireInput) {
  const source = input.video_path;
  if (!path.isAbsolute(source)) throw new ToolError("video_path doit être un chemin absolu.");
  const infos = await stat(source).catch(() => null);
  if (!infos?.isFile()) throw new ToolError(`La vidéo est introuvable : ${source}`);

  let dest: string;
  if (input.output_path) {
    if (!path.isAbsolute(input.output_path) || !/\.png$/i.test(input.output_path)) {
      throw new ToolError("output_path doit être un chemin absolu qui finit par .png.");
    }
    if (await exists(input.output_path)) throw new ToolError("Ce fichier existe déjà ; choisis un nouveau nom.");
    dest = input.output_path;
  } else {
    const base = path.basename(source).replace(/\.[^.]+$/, "");
    const quoi = input.moment === undefined || input.moment === "fin" ? "fin" : input.moment === "debut" ? "debut" : `${input.moment}s`;
    dest = path.join(config.outputDir, `${base}-${quoi}-${randomUUID().slice(0, 6)}.png`);
  }
  await mkdir(path.dirname(dest), { recursive: true });

  const moment = input.moment ?? "fin";
  // FFmpeg écrit d'abord dans un fichier temporaire unique ; ensuite on le copie sans jamais
  // écraser (COPYFILE_EXCL) : deux appels en même temps sur le même output_path ne peuvent
  // pas s'écraser l'un l'autre.
  const tmp = path.join(path.dirname(dest), `.extraire-${randomUUID()}.png`);
  const args =
    moment === "fin"
      ? // On lit seulement la dernière seconde et on garde la dernière image décodée.
        ["-v", "error", "-sseof", "-1", "-i", source, "-update", "1", "-y", tmp]
      : moment === "debut"
        ? ["-v", "error", "-i", source, "-frames:v", "1", "-y", tmp]
        : ["-v", "error", "-ss", String(moment), "-i", source, "-frames:v", "1", "-y", tmp];
  try {
    const r = await run(config.ffmpeg, args);
    if (r.code !== 0 || !(await exists(tmp))) {
      if (r.code === -1) throw new ToolError("FFmpeg est introuvable. Installe-le ou règle FFMPEG dans .env.");
      throw new ToolError(`FFmpeg n’a pas pu sortir l’image. ${r.err.slice(0, 300)}`);
    }
    try {
      await copyFile(tmp, dest, constants.COPYFILE_EXCL);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new ToolError("Ce fichier existe déjà ; choisis un nouveau nom.");
      }
      throw error;
    }
  } finally {
    await unlink(tmp).catch(() => undefined);
  }
  const data = await readFile(dest);
  return {
    data,
    mimeType: "image/png",
    savedPath: dest,
    info: {
      statut: "termine",
      image: dest,
      moment: moment === "fin" ? "dernière image" : moment === "debut" ? "première image" : `${moment} s`,
      astuce:
        "Pour enchaîner : donne cette image à animer_image ou lancer_animation (image_path) avec le même format, puis colle les deux clips avec monter_film.",
    },
  };
}

/**
 * Planche contact : plusieurs images d'une vidéo, réparties du début à la fin, dans UNE seule
 * image. Sert à juger un mouvement d'un coup d'œil (par exemple un aperçu), sans sortir les
 * images une à une.
 */
export type PlancheInput = {
  video_path: string;
  images?: number;
  output_path?: string;
  /** Nombre de colonnes (par défaut : une ou deux lignes selon le nombre d'images). */
  colonnes?: number;
  /** Largeur de chaque image sur la planche, en pixels (320 par défaut). */
  largeur_image?: number;
};

export function dureeDepuisFfmpeg(texte: string): number | null {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(texte);
  if (!m) return null;
  const duree = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return duree > 0 ? duree : null;
}

export async function plancheContact(input: PlancheInput) {
  const source = input.video_path;
  if (!path.isAbsolute(source)) throw new ToolError("video_path doit être un chemin absolu.");
  const infos = await stat(source).catch(() => null);
  if (!infos?.isFile()) throw new ToolError(`La vidéo est introuvable : ${source}`);
  const nombre = input.images ?? 8;
  if (!Number.isInteger(nombre) || nombre < 2 || nombre > 16) throw new ToolError("images doit être entre 2 et 16.");

  let dest: string;
  if (input.output_path) {
    if (!path.isAbsolute(input.output_path) || !/\.jpe?g$/i.test(input.output_path)) {
      throw new ToolError("output_path doit être un chemin absolu qui finit par .jpg.");
    }
    if (await exists(input.output_path)) throw new ToolError("Ce fichier existe déjà ; choisis un nouveau nom.");
    dest = input.output_path;
  } else {
    const base = path.basename(source).replace(/\.[^.]+$/, "");
    dest = path.join(config.outputDir, `${base}-planche-${randomUUID().slice(0, 6)}.jpg`);
  }
  await mkdir(path.dirname(dest), { recursive: true });

  // FFmpeg écrit la durée dans son message d'erreur quand on ne lui demande aucune sortie.
  const sonde = await run(config.ffmpeg, ["-hide_banner", "-i", source]);
  if (sonde.code === -1) throw new ToolError("FFmpeg est introuvable. Installe-le ou règle FFMPEG dans .env.");
  const duree = dureeDepuisFfmpeg(sonde.err);
  if (!duree) throw new ToolError("Impossible de lire la durée de cette vidéo.");

  const colonnes = Math.max(1, Math.min(nombre, input.colonnes ?? (nombre <= 4 ? nombre : Math.ceil(nombre / 2))));
  const largeurImage = Math.max(64, Math.min(640, Math.round(input.largeur_image ?? 320)));
  const lignes = Math.ceil(nombre / colonnes);
  // Une image par tranche de (durée / nombre). On choisit les images par leur temps réel
  // (et pas en changeant la cadence, qui en perd une en route) : la première un peu après
  // le début, puis une à chaque pas. Le pas est pris un rien plus court pour que la
  // dernière tranche ne tombe pas après la fin ; la planche ne garde que les `nombre` premières.
  const pas = duree / nombre;
  const depart = (pas * 0.3).toFixed(3);
  const ecart = (pas * 0.96).toFixed(3);
  const filtre =
    `select='isnan(prev_selected_t)*gte(t\\,${depart})+gte(t-prev_selected_t\\,${ecart})',` +
    `scale=${largeurImage}:-2,tile=${colonnes}x${lignes}`;
  const tmp = path.join(path.dirname(dest), `.planche-${randomUUID()}.jpg`);
  try {
    const r = await run(config.ffmpeg, ["-v", "error", "-i", source, "-vf", filtre, "-fps_mode", "vfr", "-frames:v", "1", "-q:v", "4", "-y", tmp]);
    if (r.code !== 0 || !(await exists(tmp))) {
      throw new ToolError(`FFmpeg n’a pas pu faire la planche. ${r.err.slice(0, 300)}`);
    }
    try {
      await copyFile(tmp, dest, constants.COPYFILE_EXCL);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new ToolError("Ce fichier existe déjà ; choisis un nouveau nom.");
      throw error;
    }
  } finally {
    await unlink(tmp).catch(() => undefined);
  }
  return {
    data: await readFile(dest),
    mimeType: "image/jpeg",
    savedPath: dest,
    info: {
      statut: "termine",
      planche: dest,
      duree_video_secondes: Math.round(duree * 100) / 100,
      images: nombre,
      disposition: `${colonnes} colonnes × ${lignes} lignes, à lire de gauche à droite puis de haut en bas`,
      moments_secondes: Array.from({ length: nombre }, (_, i) => Math.round((pas * 0.3 + i * pas * 0.96) * 100) / 100),
    },
  };
}

/** Empile des planches les unes sous les autres (une ligne par plan d'un film). */
export async function assemblerPlanches(chemins: string[], dest: string) {
  if (!chemins.length) throw new ToolError("Aucune planche à assembler.");
  await mkdir(path.dirname(dest), { recursive: true });
  if (chemins.length === 1) {
    await copyFile(chemins[0]!, dest);
  } else {
    const entrees = chemins.flatMap((c) => ["-i", c]);
    const r = await run(config.ffmpeg, [
      "-v", "error", ...entrees,
      "-filter_complex", `vstack=inputs=${chemins.length}`,
      "-q:v", "4", "-y", dest,
    ]);
    if (r.code !== 0 || !(await exists(dest))) throw new ToolError(`FFmpeg n’a pas pu assembler les planches. ${r.err.slice(0, 300)}`);
  }
  return { data: await readFile(dest), savedPath: dest };
}
