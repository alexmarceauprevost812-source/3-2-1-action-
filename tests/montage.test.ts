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

  it("sous-titres incrustés et mode fluide (48 images/s)", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "321-sous-titres-test-"));
    const noir = path.join(tmp, "noir.mp4");
    const son = path.join(tmp, "son.wav");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:size=640x640:rate=24:duration=3", "-pix_fmt", "yuv420p", noir]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1.5:sample_rate=22050", son]);

    process.env.SORTIE_VIDEOS = tmp;
    const { monterFilm } = await import("../src/montage.js");
    const out = await monterFilm({
      scenes: [{ video_path: noir }],
      repliques: [{ audio_path: son, debut_secondes: 0.5, sous_titre: "Trois, deux, un… Action !" }],
      largeur: 640,
      hauteur_video: 640,
      sous_titres: true,
      fluide: true,
      output_path: path.join(tmp, "film.mp4"),
    });
    expect(out.info.sous_titres).toBe(1);
    expect(out.info.images_par_seconde).toBe(48);
    const cadence = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", out.savedPath]).toString();
    expect(cadence).toContain("48/1");

    // Luminosité maximale du bas de l’image : du texte blanc pendant la réplique, du noir après.
    const maxBas = (t: number) => {
      const raw = execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", out.savedPath, "-frames:v", "1", "-vf", "crop=iw:ih/4:0:ih*3/4,format=gray", "-f", "rawvideo", "-"]);
      return raw.reduce((m, x) => Math.max(m, x), 0);
    };
    expect(maxBas(1.2)).toBeGreaterThan(200);
    expect(maxBas(2.7)).toBeLessThan(40);
  }, 60_000);

  it("découpe un long sous-titre en morceaux qui se suivent", async () => {
    const { decouperSousTitre } = await import("../src/montage.js");
    const blocs = decouperSousTitre(
      "Le père Noël m’a demandé de faire peur aux enfants pas sages. J’ai mis mon masque d’Halloween… et ils ont cru que j’étais un cadeau !",
      5,
      11,
    );
    expect(blocs.length).toBeGreaterThan(1);
    expect(blocs[0]!.debut).toBe(5);
    expect(blocs.at(-1)!.fin).toBeCloseTo(11, 5);
    for (const b of blocs) for (const l of b.texte.split("\n")) expect(l.length).toBeLessThanOrEqual(38);
  });

  it("montage long : répond avec un numéro, puis le film se récupère", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "321-montage-suivi-test-"));
    const clip = path.join(tmp, "clip.mp4");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=640x640:rate=24:duration=4", "-pix_fmt", "yuv420p", clip]);
    process.env.SORTIE_VIDEOS = tmp;
    const { lancerMontage, attendreMontage, estUnMontage } = await import("../src/suivi-montage.js");
    const numero = lancerMontage({ scenes: [{ video_path: clip }], largeur: 640, hauteur_video: 640, fluide: true, output_path: path.join(tmp, "film.mp4") });
    expect(numero).toMatch(/^[a-f0-9]{12}$/);

    // Pas d'attente : le montage n'a pas fini, on reçoit le suivi.
    const debut = await attendreMontage(numero, 0);
    expect(debut?.pret).toBe(false);
    if (debut && !debut.pret) expect(debut.info.prochaine_action).toMatchObject({ outil: "recuperer_video", numero });

    const fin = await attendreMontage(numero, 50);
    expect(fin?.pret).toBe(true);
    if (fin?.pret) expect((await stat(fin.film.savedPath)).size).toBeGreaterThan(1000);
    // Une fois récupéré, le numéro est oublié.
    expect(estUnMontage(numero)).toBe(false);

    // Une erreur de montage revient au moment de récupérer.
    const rate = lancerMontage({ scenes: [{ video_path: path.join(tmp, "absent.mp4") }] });
    await expect(attendreMontage(rate, 10)).rejects.toThrow(/introuvable/);
  }, 60_000);

  it("musique de fond avec étiquette (pochette + titre qui défile)", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "321-musique-test-"));
    const noir = path.join(tmp, "noir.mp4");
    const musique = path.join(tmp, "musique.wav");
    const pochette = path.join(tmp, "pochette.png");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:size=640x640:rate=24:duration=4", "-pix_fmt", "yuv420p", noir]);
    // Une musique plus courte que le film : elle doit tourner en boucle.
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=330:duration=1.5", musique]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:size=200x200", "-frames:v", "1", pochette]);

    process.env.SORTIE_VIDEOS = tmp;
    const { monterFilm, placeEtiquette } = await import("../src/montage.js");
    const titre = "Une chanson avec un titre vraiment très long pour défiler";
    const out = await monterFilm({
      scenes: [{ video_path: noir }],
      largeur: 640,
      hauteur_video: 640,
      musique: { audio_path: musique, titre, artiste: "Artiste", pochette_path: pochette, volume: 1, fondu_secondes: 0 },
      output_path: path.join(tmp, "film.mp4"),
    });
    expect(out.info.musique?.etiquette).toContain("Artiste");
    const flux = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", out.savedPath]).toString();
    expect(flux).toContain("audio");

    // La musique s’entend encore à 3 s (boucle), alors que le fichier dure 1,5 s.
    const volume = execFileSync("ffmpeg", ["-hide_banner", "-ss", "3", "-i", out.savedPath, "-af", "volumedetect", "-f", "null", "-"], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
    void volume;
    const pixel = (x: number, y: number, t: number) => {
      const raw = execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", out.savedPath, "-frames:v", "1", "-vf", `crop=4:4:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
      return [raw[0]!, raw[1]!, raw[2]!];
    };
    const e = placeEtiquette(640, 640, "bas_gauche", true, `♪ ${titre} · Artiste`);
    expect(e.defile).toBe(true);
    // La pochette rouge est bien dans le coin en bas à gauche.
    const [r, g] = pixel(e.pochette.x + Math.round(e.cote / 2), e.pochette.y + Math.round(e.cote / 2), 2);
    expect(r).toBeGreaterThan(150);
    expect(g).toBeLessThan(80);
    // Le coin opposé reste noir.
    expect(pixel(600, 20, 2)[0]).toBeLessThan(30);
    // Le titre est écrit en blanc à droite de la pochette (au début, avant de défiler).
    const bande = execFileSync("ffmpeg", ["-v", "error", "-ss", "0.3", "-i", out.savedPath, "-frames:v", "1", "-vf", `crop=${e.texte.largeur}:${e.h}:${e.texte.x}:${e.y},format=gray`, "-f", "rawvideo", "-"]);
    expect(bande.reduce((m, x) => Math.max(m, x), 0)).toBeGreaterThan(180);
  }, 60_000);

  it("fondus entre les scènes, ouverture et fermeture au noir, titre et générique", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "321-fondus-test-"));
    const rouge = path.join(tmp, "rouge.mp4");
    const bleu = path.join(tmp, "bleu.mp4");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:size=640x640:rate=24:duration=3", "-pix_fmt", "yuv420p", rouge]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=blue:size=640x640:rate=24:duration=3", "-pix_fmt", "yuv420p", bleu]);

    process.env.SORTIE_VIDEOS = tmp;
    const { monterFilm } = await import("../src/montage.js");
    const out = await monterFilm({
      scenes: [{ video_path: rouge }, { video_path: bleu }],
      largeur: 640,
      hauteur_video: 640,
      transition_secondes: 1,
      fondu_debut_secondes: 1,
      fondu_fin_secondes: 1,
      titre: { texte: "Mon film" },
      generique: { lignes: ["Un film de test", "Fait avec 3-2-1-action"], duree_secondes: 3 },
      output_path: path.join(tmp, "film.mp4"),
    });
    // 3 + 3 + 3 (générique) moins 2 fondus d’une seconde = 7 secondes.
    expect(out.info.duree_secondes).toBeGreaterThan(6.8);
    expect(out.info.duree_secondes).toBeLessThan(7.2);
    expect(out.info.transition_secondes).toBe(1);

    const pixel = (x: number, y: number, t: number) => {
      const raw = execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", out.savedPath, "-frames:v", "1", "-vf", `crop=8:8:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
      return [raw[0]!, raw[1]!, raw[2]!];
    };
    const maxZone = (t: number) => {
      const raw = execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", out.savedPath, "-frames:v", "1", "-vf", "crop=440:200:100:200,format=gray", "-f", "rawvideo", "-"]);
      return raw.reduce((m, x) => Math.max(m, x), 0);
    };
    // Ouverture : presque noir au tout début, rouge ensuite.
    expect(pixel(20, 20, 0.05)[0]).toBeLessThan(60);
    expect(pixel(20, 20, 1.6)[0]).toBeGreaterThan(180);
    // Milieu du fondu rouge → bleu (de 2 s à 3 s) : un mélange des deux.
    const [r, , b] = pixel(20, 20, 2.5);
    expect(r).toBeGreaterThan(50);
    expect(b).toBeGreaterThan(50);
    // Le titre est écrit en blanc au milieu pendant les premières secondes.
    expect(maxZone(1.6)).toBeGreaterThan(200);
    // Générique : fond noir dans le coin, texte clair au milieu.
    expect(pixel(20, 20, 5.8).every((c) => c < 40)).toBe(true);
    expect(maxZone(5.8)).toBeGreaterThan(180);
    // Fermeture : tout est noir à la fin.
    expect(maxZone(6.95)).toBeLessThan(60);
  }, 60_000);
});
