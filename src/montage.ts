// 3, 2, 1… Action ! — créé par Alex Marceau Prevost. Licence MIT (voir LICENSE).
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { exists, genererWav, run } from "./voix.js";
import { ecouterFichier } from "./ecoute.js";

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
  /** Texte du sous-titre pour un son fourni (audio_path). Sinon Whisper l’écrit tout seul. */
  sous_titre?: string;
};

export type MontageInput = {
  scenes: Scene[];
  repliques?: Replique[];
  largeur?: number;
  hauteur_video?: number;
  images_par_seconde?: number;
  output_path?: string;
  /** Écrit les répliques en bas de l’image, au moment où elles sont dites. */
  sous_titres?: boolean;
  /** Double la cadence (ex. 24 → 48 images/s) en inventant les images intermédiaires : mouvement plus fluide. */
  fluide?: boolean;
  /** Musique de fond, avec une petite étiquette dans un coin (pochette + titre qui défile). */
  musique?: Musique;
  /** Fondu enchaîné entre les scènes, en secondes (0 = coupe franche). Chaque fondu raccourcit le film d’autant. */
  transition_secondes?: number;
  /** Le film s’ouvre depuis le noir / se ferme au noir, en secondes. */
  fondu_debut_secondes?: number;
  fondu_fin_secondes?: number;
  /** Titre affiché au milieu de l’image pendant les premières secondes. */
  titre?: { texte: string; sous_titre?: string; duree_secondes?: number };
  /** Générique de fin : quelques lignes centrées sur un écran noir ajouté après la dernière scène. */
  generique?: { lignes: string[]; duree_secondes?: number };
};

function texteAss(t: string) {
  return t.replace(/[{}\\]/g, "").replace(/\r?\n/g, "\\N").trim();
}

/** Lignes ASS du titre du début et du générique de fin (textes centrés, qui apparaissent et disparaissent en douceur). */
export function cartonsAss(
  largeur: number,
  hauteur: number,
  total: number,
  titre?: MontageInput["titre"],
  generique?: { lignes: string[]; duree: number },
) {
  const petit = Math.min(largeur, hauteur);
  const lignes: string[] = [];
  const marge = Math.round(largeur * 0.08);
  if (titre?.texte?.trim()) {
    const fin = Math.min(total, 0.3 + Math.max(1, Math.min(titre.duree_secondes ?? 3, 15)));
    const sous = titre.sous_titre?.trim() ? `\\N{\\fs${Math.round(petit / 20)}\\b0}${texteAss(titre.sous_titre)}` : "";
    lignes.push(
      `Dialogue: 5,${tempsAss(0.3)},${tempsAss(fin)},TITRE,,${marge},${marge},0,,{\\q0\\an5\\pos(${Math.round(largeur / 2)},${Math.round(hauteur * 0.45)})\\fad(400,600)}${texteAss(titre.texte)}${sous}`,
    );
  }
  if (generique?.lignes.length) {
    const debut = Math.max(0, total - generique.duree) + 0.4;
    lignes.push(
      `Dialogue: 5,${tempsAss(debut)},${tempsAss(Math.max(debut + 0.5, total - 0.2))},GEN,,${marge},${marge},0,,{\\q0\\an5\\pos(${Math.round(largeur / 2)},${Math.round(hauteur / 2)})\\fad(500,500)}${generique.lignes.map(texteAss).filter(Boolean).join("\\N")}`,
    );
  }
  return lignes;
}

export type Coin = "bas_gauche" | "bas_droite" | "haut_gauche" | "haut_droite";

export type Musique = {
  /** Fichier de musique de l’utilisateur (.mp3, .wav, .m4a…). */
  audio_path: string;
  /** 1 = volume d’origine ; 0.3 par défaut, pour laisser entendre les voix. */
  volume?: number;
  /** Où commencer dans la chanson, en secondes. */
  depart_secondes?: number;
  /** Fondu au début et à la fin, en secondes (1.5 par défaut, 0 = aucun). */
  fondu_secondes?: number;
  /** Titre et artiste : s’ils sont donnés, une étiquette s’affiche dans un coin. */
  titre?: string;
  artiste?: string;
  /** Image carrée de la pochette, fournie par l’utilisateur (facultatif). */
  pochette_path?: string;
  coin?: Coin;
};

/** Place et taille de l’étiquette de musique, en pixels, selon la taille de l’image. */
export function placeEtiquette(largeur: number, hauteur: number, coin: Coin, avecPochette: boolean, texte: string) {
  const petit = Math.min(largeur, hauteur);
  const h = Math.max(30, Math.round(petit * 0.085));
  const marge = Math.round(petit * 0.035);
  const dedans = Math.max(3, Math.round(h * 0.1));
  const taille = Math.round(h * 0.4);
  const cote = h - 2 * dedans;
  const largeurTexte = Math.ceil(texte.length * taille * 0.56);
  const zoneTexte = Math.min(largeurTexte, Math.round(largeur * 0.36));
  const debutTexte = dedans + (avecPochette ? cote + dedans * 2 : dedans);
  const w = debutTexte + zoneTexte + dedans * 3;
  const x = coin.endsWith("gauche") ? marge : largeur - marge - w;
  const y = coin.startsWith("haut") ? marge : hauteur - marge - h;
  return {
    x, y, w, h, taille, dedans, cote,
    pochette: { x: x + dedans, y: y + dedans },
    texte: { x: x + debutTexte, y: y + Math.round(h / 2), largeur: zoneTexte, longueur: largeurTexte },
    defile: largeurTexte > zoneTexte,
  };
}

/** Lignes ASS de l’étiquette : un fond arrondi presque noir, puis le titre (qui défile s’il est trop long). */
export function etiquetteAss(largeur: number, hauteur: number, coin: Coin, avecPochette: boolean, texte: string, total: number) {
  const e = placeEtiquette(largeur, hauteur, coin, avecPochette, texte);
  const r = Math.round(e.h * 0.28);
  const { w, h } = e;
  const forme = `m ${r} 0 l ${w - r} 0 b ${w} 0 ${w} 0 ${w} ${r} l ${w} ${h - r} b ${w} ${h} ${w} ${h} ${w - r} ${h} l ${r} ${h} b 0 ${h} 0 ${h} 0 ${h - r} l 0 ${r} b 0 0 0 0 ${r} 0`;
  const fin = tempsAss(total);
  const lignes = [
    `Dialogue: 1,0:00:00.00,${fin},MUS,,0,0,0,,{\\an7\\pos(${e.x},${e.y})\\1c&H000000&\\1a&H59&\\bord0\\shad0\\p1}${forme}{\\p0}`,
  ];
  const propre = texte.replace(/[{}\\]/g, "").replace(/\s+/g, " ");
  const decoupe = `\\clip(${e.texte.x},${e.y},${e.texte.x + e.texte.largeur},${e.y + e.h})`;
  if (!e.defile) {
    lignes.push(`Dialogue: 2,0:00:00.00,${fin},MUS,,0,0,0,,{\\an4\\pos(${e.texte.x},${e.texte.y})${decoupe}}${propre}`);
  } else {
    // Le titre entre par la droite et sort par la gauche, en boucle, comme sur les réseaux sociaux.
    const vitesse = Math.max(30, e.taille * 2.2); // pixels par seconde
    // Premier passage : le titre est déjà lisible à gauche, puis il part. Ensuite il revient par la droite.
    const premier = e.texte.longueur / vitesse + 1;
    const tour = (e.texte.largeur + e.texte.longueur) / vitesse;
    lignes.push(
      `Dialogue: 2,0:00:00.00,${tempsAss(Math.min(total, premier))},MUS,,0,0,0,,{\\an4\\move(${e.texte.x},${e.texte.y},${e.texte.x - e.texte.longueur},${e.texte.y},1000,${Math.round(premier * 1000)})${decoupe}}${propre}`,
    );
    for (let t = premier; t < total; t += tour) {
      lignes.push(
        `Dialogue: 2,${tempsAss(t)},${tempsAss(Math.min(total, t + tour))},MUS,,0,0,0,,{\\an4\\move(${e.texte.x + e.texte.largeur},${e.texte.y},${e.texte.x - e.texte.longueur},${e.texte.y})${decoupe}}${propre}`,
      );
    }
  }
  return { lignes, place: e };
}

export type LigneSousTitre = { debut: number; fin: number; texte: string };

/** Coupe un texte en morceaux courts (2 lignes de 38 caractères au plus) et partage le temps entre eux. */
export function decouperSousTitre(texte: string, debut: number, fin: number, parLigne = 38): LigneSousTitre[] {
  const mots = texte.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!mots.length || fin <= debut) return [];
  const lignes: string[] = [];
  let ligne = "";
  for (const mot of mots) {
    if (ligne && (ligne + " " + mot).length > parLigne) {
      lignes.push(ligne);
      ligne = mot;
    } else {
      ligne = ligne ? `${ligne} ${mot}` : mot;
    }
  }
  if (ligne) lignes.push(ligne);
  const blocs: string[] = [];
  for (let i = 0; i < lignes.length; i += 2) blocs.push(lignes.slice(i, i + 2).join("\n"));
  const total = blocs.reduce((n, b) => n + b.length, 0);
  const sortie: LigneSousTitre[] = [];
  let t = debut;
  for (const b of blocs) {
    const d = ((fin - debut) * b.length) / total;
    sortie.push({ debut: t, fin: t + d, texte: b });
    t += d;
  }
  return sortie;
}

/** Taille du texte selon l’image, et nombre de caractères qui tiennent sur une ligne. */
export function tailleSousTitre(largeur: number, hauteur: number) {
  return Math.max(14, Math.round(Math.min(largeur, hauteur) / 20));
}
export function caracteresParLigne(largeur: number, hauteur: number) {
  const parLigne = Math.floor((largeur * 0.9) / (tailleSousTitre(largeur, hauteur) * 0.58));
  return Math.max(16, Math.min(42, parLigne));
}

function tempsAss(s: number) {
  const cs = Math.max(0, Math.round(s * 100));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(cs / 360000)}:${p(Math.floor((cs % 360000) / 6000))}:${p(Math.floor((cs % 6000) / 100))}.${p(cs % 100)}`;
}

/** Fichier de sous-titres ASS : texte blanc, contour noir, centré en bas, taille selon l’image. */
export function versAss(
  lignes: LigneSousTitre[],
  largeur: number,
  hauteur: number,
  etiquette?: { lignes: string[]; taille: number; margeBasEnPlus: number },
  cartons: string[] = [],
) {
  const taille = tailleSousTitre(largeur, hauteur);
  // Si l’étiquette de musique est en bas, les sous-titres montent juste au-dessus.
  const marge = Math.round(hauteur * 0.06) + (etiquette?.margeBasEnPlus ?? 0);
  const evenements = lignes.map((l) => {
    const texte = l.texte.replace(/[{}]/g, "").replace(/\r?\n/g, "\\N");
    return `Dialogue: 0,${tempsAss(l.debut)},${tempsAss(l.fin)},ST,,0,0,0,,${texte}`;
  });
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${largeur}`,
    `PlayResY: ${hauteur}`,
    "WrapStyle: 2",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: ST,Arial,${taille},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(taille / 12))},1,2,${Math.round(largeur * 0.05)},${Math.round(largeur * 0.05)},${marge},1`,
    `Style: MUS,Arial,${etiquette?.taille ?? taille},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`,
    `Style: TITRE,Arial,${Math.round(Math.min(largeur, hauteur) / 9)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(Math.min(largeur, hauteur) / 160))},2,5,0,0,0,1`,
    `Style: GEN,Arial,${Math.round(Math.min(largeur, hauteur) / 17)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,1,0,5,0,0,0,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...(etiquette?.lignes ?? []),
    ...cartons,
    ...evenements,
    "",
  ].join("\n");
}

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
    // 1) Les répliques : voix Piper (ou sons fournis), placées au bon moment.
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

    // 2) Les sous-titres : le texte de chaque réplique, affiché pendant qu’elle est dite.
    let assRelatif: string | undefined;
    let lignesSousTitres: LigneSousTitre[] = [];
    let nbSousTitres = 0;
    const sansSousTitre: number[] = [];
    if (input.sous_titres && repliques.length) {
      const lignes: LigneSousTitre[] = [];
      const parLigne = caracteresParLigne(largeur, hauteur);
      for (const [i, r] of repliques.entries()) {
        const vitesse = r.vitesse && r.vitesse > 0 ? r.vitesse : 1;
        const texte = (r.sous_titre ?? r.texte ?? "").trim();
        if (texte) {
          const d = (await duree(audios[i]!)) / vitesse;
          lignes.push(...decouperSousTitre(texte, r.debut_secondes, r.debut_secondes + Math.max(d, 0.8), parLigne));
          continue;
        }
        // Son fourni sans texte : Whisper l’écoute et donne les phrases avec leurs moments.
        try {
          const t = await ecouterFichier(audios[i]!);
          for (const seg of t.segments ?? []) {
            if (!seg.texte?.trim()) continue;
            lignes.push(
              ...decouperSousTitre(
                seg.texte,
                r.debut_secondes + seg.debut / vitesse,
                r.debut_secondes + Math.max(seg.fin, seg.debut + 0.8) / vitesse,
                parLigne,
              ),
            );
          }
        } catch {
          sansSousTitre.push(i + 1);
        }
      }
      if (lignes.length) {
        lignes.sort((x, y) => x.debut - y.debut);
        // Deux sous-titres ne se chevauchent pas : le premier s’arrête quand le suivant commence.
        for (let i = 0; i < lignes.length - 1; i++) {
          if (lignes[i]!.fin > lignes[i + 1]!.debut) lignes[i]!.fin = lignes[i + 1]!.debut;
        }
        lignesSousTitres = lignes;
        nbSousTitres = lignes.length;
      }
    }

    // Durée de chaque scène une fois coupée et figée, pour placer fondus, titre, générique et étiquette.
    const dureesScenes: number[] = [];
    for (const sc of input.scenes) {
      const d = await duree(sc.video_path);
      const garde = sc.garder_secondes && sc.garder_secondes > 0 ? Math.min(sc.garder_secondes, d || sc.garder_secondes) : d;
      dureesScenes.push(Math.floor(garde * fps) / fps + Math.round((sc.figer_fin_secondes ?? 0) * fps) / fps);
    }
    const lignesGenerique = (input.generique?.lignes ?? []).map((l) => String(l).trim()).filter(Boolean).slice(0, 12);
    const dureeGenerique = lignesGenerique.length ? Math.max(1, Math.min(input.generique?.duree_secondes ?? 4, 20)) : 0;
    const morceaux = dureeGenerique ? [...dureesScenes, dureeGenerique] : dureesScenes;
    let transition = Math.max(0, Math.min(input.transition_secondes ?? 0, 3));
    if (morceaux.length < 2 || morceaux.some((d) => d <= 0)) transition = 0;
    // Un fondu ne peut pas être plus long que la moitié de la plus courte scène.
    if (transition > 0) transition = Math.round(Math.min(transition, Math.min(...morceaux) / 2 - 1 / fps) * fps) / fps;
    if (transition < 2 / fps) transition = 0;
    const prevu = morceaux.reduce((n, d) => n + d, 0) - transition * (morceaux.length - 1);
    const cartons = cartonsAss(largeur, hauteur, Math.max(prevu, 1), input.titre, dureeGenerique ? { lignes: lignesGenerique, duree: dureeGenerique } : undefined);

    // 2 bis) La musique de fond et son étiquette (pochette + titre) dans un coin.
    const musique = input.musique;
    let pochette: { x: number; y: number; cote: number } | undefined;
    let etiquette: { lignes: string[]; taille: number; margeBasEnPlus: number } | undefined;
    if (musique) {
      absoluteExisting(musique.audio_path, "musique.audio_path");
      if (!(await exists(musique.audio_path))) throw new ToolError(`Musique introuvable : ${musique.audio_path}`);
      if (musique.pochette_path) {
        absoluteExisting(musique.pochette_path, "musique.pochette_path");
        if (!(await exists(musique.pochette_path))) throw new ToolError(`Pochette introuvable : ${musique.pochette_path}`);
      }
      const texte = [musique.titre?.trim(), musique.artiste?.trim()].filter(Boolean).join(" · ");
      if (texte) {
        const coin = musique.coin ?? "bas_gauche";
        const e = etiquetteAss(largeur, hauteur, coin, Boolean(musique.pochette_path), `♪ ${texte}`, Math.max(prevu, 1) + 1);
        etiquette = {
          lignes: e.lignes,
          taille: e.place.taille,
          margeBasEnPlus: coin.startsWith("bas") ? e.place.h + Math.round(Math.min(largeur, hauteur) * 0.02) : 0,
        };
        if (musique.pochette_path) pochette = { ...e.place.pochette, cote: e.place.cote };
      }
    }
    if (lignesSousTitres.length || etiquette || cartons.length) {
      assRelatif = "sous-titres.ass";
      await writeFile(path.join(tmp, assRelatif), versAss(lignesSousTitres, largeur, hauteur, etiquette, cartons), "utf8");
    }

    // 3) Les scènes, mises à la même taille et à la même cadence, puis collées.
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
      chain.push("format=yuv420p");
      vFiltres.push(`${f[0]}${chain.join(",")}[s${i}]`);
    });
    let entrees = input.scenes.length;
    const etiquettes = input.scenes.map((_, i) => `[s${i}]`);
    if (dureeGenerique) {
      // Écran noir du générique, traité comme une dernière scène.
      vArgs.push("-f", "lavfi", "-i", `color=c=black:s=${largeur}x${hauteur}:r=${fps}:d=${dureeGenerique}`);
      vFiltres.push(`[${entrees}:v]fps=${fps},setsar=1,format=yuv420p[sgen]`);
      etiquettes.push("[sgen]");
      entrees += 1;
    }
    if (transition > 0) {
      // Fondus enchaînés : chaque scène se mélange à la suivante pendant « transition » secondes.
      let avant = etiquettes[0]!;
      let cumul = 0;
      for (let i = 1; i < etiquettes.length; i++) {
        cumul += morceaux[i - 1]!;
        const decalage = Math.max(0, cumul - i * transition);
        const sortie = i === etiquettes.length - 1 ? "[joint]" : `[x${i}]`;
        vFiltres.push(`${avant}${etiquettes[i]}xfade=transition=fade:duration=${transition.toFixed(3)}:offset=${decalage.toFixed(3)}${sortie}`);
        avant = sortie;
      }
    } else {
      vFiltres.push(`${etiquettes.join("")}concat=n=${etiquettes.length}:v=1:a=0[joint]`);
    }
    const suite: string[] = [];
    // Images intermédiaires inventées par FFmpeg (avant le texte, pour qu’il reste net).
    if (input.fluide) suite.push(`minterpolate=fps=${fps * 2}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`);
    const ouverture = Math.max(0, Math.min(input.fondu_debut_secondes ?? 0, 10, prevu / 2));
    const fermeture = Math.max(0, Math.min(input.fondu_fin_secondes ?? 0, 10, prevu / 2));
    vFiltres.push(`[joint]${suite.length ? suite.join(",") : "null"}[colle]`);
    let courant = "[colle]";
    const fin: string[] = [];
    // Chemin relatif (FFmpeg tourne dans le dossier temporaire) : pas de « C: » à échapper sous Windows.
    // Le fond de l’étiquette et les textes d’abord, la pochette par-dessus ensuite.
    if (assRelatif) fin.push(`subtitles=${assRelatif}`);
    if (pochette && musique?.pochette_path) {
      const n = entrees;
      vArgs.push("-i", musique.pochette_path);
      vFiltres.push(`[${n}:v]scale=${pochette.cote}:${pochette.cote}:force_original_aspect_ratio=increase,crop=${pochette.cote}:${pochette.cote},setsar=1[pochette]`);
      vFiltres.push(`${courant}${fin.length ? fin.join(",") : "null"}[fond]`);
      vFiltres.push(`[fond][pochette]overlay=${pochette.x}:${pochette.y}[avecpochette]`);
      courant = "[avecpochette]";
      fin.length = 0;
    }
    // Les fondus d’ouverture et de fermeture viennent en dernier : les textes et l’étiquette fondent avec l’image.
    if (ouverture > 0) fin.push(`fade=t=in:st=0:d=${ouverture.toFixed(3)}`);
    if (fermeture > 0 && prevu > 0) fin.push(`fade=t=out:st=${Math.max(0, prevu - fermeture).toFixed(3)}:d=${fermeture.toFixed(3)}`);
    fin.push("format=yuv420p");
    vFiltres.push(`${courant}${fin.join(",")}[v]`);
    const videoSeule = path.join(tmp, "video.mp4");
    vArgs.push("-filter_complex", vFiltres.join(";"), "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", videoSeule);
    const v = await run(config.ffmpeg, vArgs, undefined, tmp);
    if (v.code !== 0) {
      if (assRelatif && /subtitles|libass|No such filter/i.test(v.err)) {
        throw new ToolError(
          `Ce FFmpeg ne sait pas incruster les sous-titres (il lui manque libass). Installe la version complète avec « winget install Gyan.FFmpeg », ou relance sans sous_titres. ${v.err.slice(-200)}`,
        );
      }
      throw new ToolError(`FFmpeg n’a pas réussi à coller les scènes. Installe-le avec « winget install Gyan.FFmpeg ». ${v.err.slice(-300)}`);
    }
    const total = await duree(videoSeule);

    const ext = ".mp4";
    let dest: string;
    if (input.output_path) {
      dest = absoluteExisting(input.output_path, "output_path");
    } else {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23);
      dest = path.join(config.outputDir, `film-${stamp}-${randomUUID().slice(0, 8)}${ext}`);
    }
    await mkdir(path.dirname(dest), { recursive: true });

    if (!audios.length && !musique) {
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
      let mixIn = audios.map((_, i) => `[v${i}]`).join("");
      let pistes = audios.length;
      if (musique) {
        // La musique tourne en boucle si elle est plus courte que le film, puis on coupe à la bonne durée.
        const n = audios.length;
        const longueur = total || 600;
        const depart = Math.max(0, musique.depart_secondes ?? 0);
        const fondu = Math.max(0, Math.min(musique.fondu_secondes ?? 1.5, longueur / 2));
        const volume = musique.volume ?? 0.3;
        aArgs.push("-stream_loop", "-1", "-i", musique.audio_path);
        const chaine = [
          `atrim=start=${depart}:end=${(depart + longueur).toFixed(3)}`,
          "asetpts=PTS-STARTPTS",
          "aresample=44100",
          "aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=mono",
          `volume=${volume}`,
        ];
        if (fondu > 0) {
          chaine.push(`afade=t=in:st=0:d=${fondu}`, `afade=t=out:st=${(longueur - fondu).toFixed(3)}:d=${fondu}`);
        }
        aFiltres.push(`[${n}:a]${chaine.join(",")}[musique]`);
        mixIn += "[musique]";
        pistes += 1;
      }
      aFiltres.push(`${mixIn}amix=inputs=${pistes}:normalize=0:duration=longest[m]`);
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
        images_par_seconde: input.fluide ? fps * 2 : fps,
        ...(input.sous_titres ? { sous_titres: nbSousTitres } : {}),
        ...(transition > 0 ? { transition_secondes: Math.round(transition * 100) / 100 } : {}),
        ...(input.titre?.texte?.trim() ? { titre: input.titre.texte.trim() } : {}),
        ...(dureeGenerique ? { generique_secondes: dureeGenerique } : {}),
        ...(musique
          ? {
              musique: {
                fichier: musique.audio_path,
                etiquette: etiquette ? [musique.titre, musique.artiste].filter(Boolean).join(" · ") : "aucune (donne titre pour l’afficher)",
              },
            }
          : {}),
        ...(sansSousTitre.length
          ? {
              repliques_sans_sous_titre: sansSousTitre,
              conseil: "Whisper n’a pas pu écouter ces sons : donne leur texte dans repliques[].sous_titre.",
            }
          : {}),
        cout: "0 $ — monté sur ton ordinateur",
      },
    };
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}
