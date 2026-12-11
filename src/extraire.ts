import { mkdir, readFile, stat } from "node:fs/promises";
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
  const args =
    moment === "fin"
      ? // On lit seulement la dernière seconde et on garde la dernière image décodée.
        ["-v", "error", "-sseof", "-1", "-i", source, "-update", "1", "-y", dest]
      : moment === "debut"
        ? ["-v", "error", "-i", source, "-frames:v", "1", "-y", dest]
        : ["-v", "error", "-ss", String(moment), "-i", source, "-frames:v", "1", "-y", dest];
  const r = await run(config.ffmpeg, args);
  if (r.code !== 0 || !(await exists(dest))) {
    if (r.code === -1) throw new ToolError("FFmpeg est introuvable. Installe-le ou règle FFMPEG dans .env.");
    throw new ToolError(`FFmpeg n’a pas pu sortir l’image. ${r.err.slice(0, 300)}`);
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
