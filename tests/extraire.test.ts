import { execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extraireImage } from "../src/extraire.js";

function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** Couleur moyenne (R, G, B) d'une image, lue par FFmpeg. */
function couleur(png: string) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", png, "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  return [raw[0], raw[1], raw[2]];
}

describe.skipIf(!hasFfmpeg())("extraire_image (avec FFmpeg réel)", () => {
  it("sort la dernière et la première image d’une vidéo", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "321-extraire-test-"));
    const video = path.join(tmp, "clip.mp4");
    // 1 s rouge puis 1 s bleue : la première image est rouge, la dernière est bleue.
    execFileSync("ffmpeg", [
      "-y", "-loglevel", "error",
      "-f", "lavfi", "-i", "color=c=red:size=64x64:rate=24:duration=1",
      "-f", "lavfi", "-i", "color=c=blue:size=64x64:rate=24:duration=1",
      "-filter_complex", "[0][1]concat=n=2:v=1", "-pix_fmt", "yuv420p", video,
    ]);

    const fin = await extraireImage({ video_path: video, output_path: path.join(tmp, "fin.png") });
    expect(fin.mimeType).toBe("image/png");
    const [r1, , b1] = couleur(fin.savedPath);
    expect(b1).toBeGreaterThan(150);
    expect(r1).toBeLessThan(80);

    const debut = await extraireImage({ video_path: video, moment: "debut", output_path: path.join(tmp, "debut.png") });
    const [r2, , b2] = couleur(debut.savedPath);
    expect(r2).toBeGreaterThan(150);
    expect(b2).toBeLessThan(80);

    await expect(extraireImage({ video_path: path.join(tmp, "absent.mp4") })).rejects.toThrow(/introuvable/);

    // Deux appels en même temps vers le même fichier : un seul gagne, l'autre refuse sans écraser.
    const cible = path.join(tmp, "meme.png");
    const resultats = await Promise.allSettled([
      extraireImage({ video_path: video, output_path: cible }),
      extraireImage({ video_path: video, moment: "debut", output_path: cible }),
    ]);
    expect(resultats.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(resultats.filter((r) => r.status === "rejected")).toHaveLength(1);
  }, 20_000);
});
