import { execFileSync } from "node:child_process";
import { mkdtemp, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!hasFfmpeg())("monter_film (avec FFmpeg réel)", () => {
  it("colle deux scènes, fige la fin et place deux sons", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "321-montage-test-"));
    const s1 = path.join(tmp, "s1.mp4");
    const s2 = path.join(tmp, "s2.mp4");
    const son = path.join(tmp, "son.wav");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=480x832:rate=24:duration=1", "-pix_fmt", "yuv420p", s1]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=1", "-pix_fmt", "yuv420p", s2]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.5:sample_rate=22050", son]);

    process.env.SORTIE_VIDEOS = tmp;
    const { monterFilm } = await import("../src/montage.js");
    const out = await monterFilm({
      scenes: [{ video_path: s1, figer_fin_secondes: 0.5 }, { video_path: s2 }],
      repliques: [
        { audio_path: son, debut_secondes: 0.2 },
        { audio_path: son, debut_secondes: 1.8, hauteur: 1.2, vitesse: 1.3 },
      ],
      output_path: path.join(tmp, "film.mp4"),
    });
    expect(out.info.duree_secondes).toBeGreaterThan(2.3);
    expect(out.info.duree_secondes).toBeLessThan(2.8);
    expect((await stat(out.savedPath)).size).toBeGreaterThan(1000);
    const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height", "-of", "csv=p=0", out.savedPath]).toString();
    expect(streams).toContain("video,480,832");
    expect(streams).toContain("audio");
  }, 60_000);
});
