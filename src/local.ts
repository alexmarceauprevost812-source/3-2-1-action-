// 3, 2, 1… Action ! — créé par Alex Marceau Prevost. Licence MIT (voir LICENSE).
import { readFile, mkdir, writeFile, unlink } from "node:fs/promises";
import { readdirSync, statSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import os from "node:os";
import { loadMedia, type MediaInput } from "./media.js";
import { genererWav } from "./voix.js";
import { definirGarderComfy, demarrerComfySiBesoin, noterActiviteComfy } from "./comfy-auto.js";

/**
 * Moteur local : 3-2-1-action parle à ComfyUI, qui fait tourner le modèle vidéo
 * sur la carte graphique de l'utilisateur. Aucune clé, aucun frais par vidéo.
 *
 * Le workflow est exporté depuis ComfyUI (« Export (API) ») avec des marqueurs :
 *   __IMAGE__    nom de l'image téléversée
 *   __PROMPT__   description du mouvement
 *   __NEGATIVE__ ce qu'il faut éviter
 *   __FRAMES__   nombre d'images (nombre)
 *   __FPS__      images par seconde (nombre)
 *   __SEED__     graine aléatoire (nombre)
 *   __LARGEUR__  largeur de la vidéo (nombre, facultatif)
 *   __HAUTEUR__  hauteur de la vidéo (nombre, facultatif)
 *   __IMAGE_FIN__ nom de l'image de fin (workflow « début + fin » seulement)
 */

export type LocalAnimationInput = MediaInput & {
  prompt: string;
  duree: number;
  negative_prompt?: string;
  output_path?: string;
  /** vertical 480×832 (défaut), horizontal 832×480 ou carre 640×640. */
  format?: FormatVideo;
  /** Image de fin facultative : la vidéo part de l’image de début et finit exactement sur celle-ci. */
  fin?: MediaInput;
  /** Brouillon rapide : petite taille et moins d’étapes, pour tester un mouvement avant la vraie version. */
  brouillon?: boolean;
  /**
   * Tir d’essai : la vidéo au complet (même durée, même taille, même graine) mais en 6 étapes
   * au lieu de 20. Floue, mais elle montre le mouvement environ 3 fois plus vite.
   */
  tir_essai?: boolean;
  /** Même graine + même description + même durée = même mouvement. */
  graine?: number;
  /**
   * Ajuster le tir : calcule seulement le début (jusqu’à apercu_etape), sort une vidéo d’aperçu
   * de ce que la vraie vidéo va devenir, et s’arrête. continuer_animation reprend ensuite au même point.
   */
  apercu?: boolean;
  /** Étape (sur 20) où l’aperçu est pris. Plus tôt = plus rapide mais plus flou. */
  apercu_etape?: number;
};

export type FormatVideo = "vertical" | "horizontal" | "carre";

/** Tailles testées avec Wan 2.2 5B sur une carte de 8 Go (multiples de 32). */
export const TAILLES: Record<FormatVideo, { largeur: number; hauteur: number }> = {
  vertical: { largeur: 480, hauteur: 832 },
  horizontal: { largeur: 832, hauteur: 480 },
  carre: { largeur: 640, hauteur: 640 },
};

/**
 * Mode brouillon : même taille que la vraie version (le modèle Wan 5B fait des taches et des flashs
 * en petite taille), mais 3 secondes au plus et 12 étapes au lieu de 20 : environ 3 fois plus rapide.
 */
export const BROUILLON_DUREE_MAX = 3;
export const ETAPES = 20;
export const ETAPES_BROUILLON = 12;
/** Tir d’essai : assez d’étapes pour voir le mouvement, pas assez pour les détails. */
export const ETAPES_ESSAI = 6;
/** Aperçu : étape par défaut où l’on regarde ce que la vidéo va devenir (sur ETAPES). */
export const ETAPE_APERCU = 6;
/** Nœuds du workflow d’aperçu : la branche aperçu (partie 1) et la branche suite (partie 2). */
const NOEUDS_APERCU = ["71", "72", "73", "74"];
const NOEUDS_SUITE = ["80", "81", "82", "83"];

/** Temps prévu : proportionnel au nombre d’étapes vraiment calculées. */
function estimationPour(job: LocalJob): number {
  const etapes = job.apercu
    ? job.apercu.partie === 1 ? job.apercu.etape + 2 : ETAPES - job.apercu.etape + 1
    : etapesPour(job.input);
  // 1.75 s par image et par 20 étapes : mesuré sur une RTX 5060 (vidéo complète ~212 s, suite ~150 s).
  return Math.round((job.frames * 1.75 * etapes) / ETAPES);
}

function etapesPour(input: { brouillon?: boolean; tir_essai?: boolean }): number {
  return input.tir_essai ? ETAPES_ESSAI : input.brouillon ? ETAPES_BROUILLON : ETAPES;
}

/** Prompt négatif recommandé pour Wan 2.2 (en chinois, la langue d’entraînement du modèle). */
const DEFAULT_NEGATIVE =
  "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走";

const VIDEO_EXTENSIONS = [".mp4", ".webm", ".mov", ".gif", ".webp"];
const MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

function wait(ms: number, unref = false) {
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    // Une attente de nettoyage en arrière-plan ne doit pas garder le programme ouvert.
    if (unref) t.unref();
  });
}

function baseUrl(): string {
  const url = new URL(config.comfyUrl);
  const local = ["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname);
  if (!local && url.protocol !== "https:") {
    throw new ToolError("COMFYUI_URL doit être local (127.0.0.1) ou en HTTPS.");
  }
  return url.toString().replace(/\/$/, "");
}

export async function comfy(pathname: string, init?: RequestInit): Promise<Response> {
  const envoyer = () =>
    fetch(`${baseUrl()}${pathname}`, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(60_000),
    });
  try {
    const reponse = await envoyer();
    noterActiviteComfy();
    return reponse;
  } catch (error) {
    if (error instanceof ToolError) throw error;
    // ComfyUI ne répond pas : on essaie de le démarrer tout seul, en arrière-plan, puis on réessaie une fois.
    if (await demarrerComfySiBesoin()) {
      try {
        const reponse = await envoyer();
        noterActiviteComfy();
        return reponse;
      } catch (deuxieme) {
        error = deuxieme;
      }
    }
    throw new ToolError(
      `ComfyUI ne répond pas à ${config.comfyUrl}. Ouvre Comfy Desktop sur ton ordinateur, puis réessaie ` +
        `(le démarrage automatique n'a pas trouvé d'installation de ComfyUI ; voir verifier_configuration).`,
      { cause: error },
    );
  }
}

/** Nombre d'images valide pour les modèles vidéo courants (forme 8n + 1). */
export function frameCount(seconds: number, fps: number): number {
  const raw = Math.max(9, Math.round(seconds * fps));
  return Math.round((raw - 1) / 8) * 8 + 1;
}

/** Remplace les marqueurs du workflow, sans jamais toucher au reste. */
export function fillWorkflow(node: unknown, values: Record<string, string | number>): unknown {
  if (typeof node === "string") {
    if (node in values) return values[node];
    let text = node;
    for (const [marker, value] of Object.entries(values)) {
      text = text.split(marker).join(String(value));
    }
    return text;
  }
  if (Array.isArray(node)) return node.map((item) => fillWorkflow(item, values));
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node).map(([key, value]) => [key, fillWorkflow(value, values)]),
    );
  }
  return node;
}

async function loadWorkflow(
  debutFin = false,
  autre?: { fichier: string; marqueurs: string[] },
): Promise<Record<string, unknown>> {
  const fichier = autre?.fichier ?? (debutFin ? config.comfyWorkflowDebutFin : config.comfyWorkflow);
  let text: string;
  try {
    text = await readFile(fichier, "utf8");
  } catch {
    throw new ToolError(
      `Workflow ComfyUI introuvable : ${fichier}. Exporte ton workflow avec « Export (API) » et place-le à cet endroit (voir workflows/README.md).`,
    );
  }
  const marqueurs =
    autre?.marqueurs ?? (debutFin ? ["__IMAGE__", "__IMAGE_FIN__", "__PROMPT__"] : ["__IMAGE__", "__PROMPT__"]);
  const manquants = marqueurs.filter((m) => !text.includes(m));
  if (manquants.length > 0) {
    throw new ToolError(
      `Le workflow ${path.basename(fichier)} doit contenir les marqueurs ${manquants.join(", ")} (voir workflows/README.md).`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ToolError("Le workflow ComfyUI n’est pas un JSON valide.");
  }
}

export async function uploadImage(input: MediaInput): Promise<string> {
  const media = await loadMedia(input, "image");
  const form = new FormData();
  const ext = path.extname(media.name) || ".png";
  form.append(
    "image",
    new Blob([new Uint8Array(media.data)], { type: media.mimeType }),
    `3-2-1-${randomUUID()}${ext}`,
  );
  form.append("overwrite", "true");
  const response = await comfy("/upload/image", { method: "POST", body: form });
  if (!response.ok) {
    throw new ToolError(`ComfyUI a refusé l’image (HTTP ${response.status}).`);
  }
  const body = (await response.json()) as { name?: string; subfolder?: string };
  if (!body.name) throw new ToolError("ComfyUI n’a pas renvoyé le nom de l’image.");
  return body.subfolder ? `${body.subfolder}/${body.name}` : body.name;
}

/** Téléverse un fichier audio (WAV, MP3…) dans le dossier d’entrée de ComfyUI. */
async function uploadAudio(chemin: string): Promise<string> {
  if (!path.isAbsolute(chemin)) throw new ToolError("audio_path doit être un chemin absolu.");
  let data: Buffer;
  try {
    data = await readFile(chemin);
  } catch {
    throw new ToolError(`Fichier audio introuvable : ${chemin}`);
  }
  const ext = path.extname(chemin).toLowerCase() || ".wav";
  if (![".wav", ".mp3", ".flac", ".ogg", ".m4a"].includes(ext)) {
    throw new ToolError("Format audio non pris en charge (WAV, MP3, FLAC, OGG ou M4A).");
  }
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(data)]), `3-2-1-voix-${randomUUID()}${ext}`);
  form.append("overwrite", "true");
  const response = await comfy("/upload/image", { method: "POST", body: form });
  if (!response.ok) throw new ToolError(`ComfyUI a refusé le fichier audio (HTTP ${response.status}).`);
  const body = (await response.json()) as { name?: string; subfolder?: string };
  if (!body.name) throw new ToolError("ComfyUI n’a pas renvoyé le nom du fichier audio.");
  return body.subfolder ? `${body.subfolder}/${body.name}` : body.name;
}

type OutputFile = { filename: string; subfolder?: string; type?: string };

export function findVideo(outputs: Record<string, Record<string, unknown>>): OutputFile | null {
  const files: OutputFile[] = [];
  for (const nodeOutput of Object.values(outputs ?? {})) {
    for (const list of Object.values(nodeOutput ?? {})) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (item && typeof item === "object" && typeof (item as OutputFile).filename === "string") {
          files.push(item as OutputFile);
        }
      }
    }
  }
  for (const ext of VIDEO_EXTENSIONS) {
    const match = files.find((f) => f.filename.toLowerCase().endsWith(ext) && f.type !== "temp");
    if (match) return match;
  }
  return null;
}

class TimeoutError extends ToolError {}
/** Échec confirmé par ComfyUI lui-même (pas une simple coupure de connexion). */
class JobFailedError extends ToolError {}

async function waitForResult(promptId: string): Promise<OutputFile> {
  const deadline = Date.now() + config.comfyTimeoutMs;
  while (Date.now() < deadline) {
    const response = await comfy(`/history/${encodeURIComponent(promptId)}`);
    if (response.ok) {
      const history = (await response.json()) as Record<
        string,
        { status?: { status_str?: string; messages?: unknown[] }; outputs?: Record<string, Record<string, unknown>> }
      >;
      const entry = history[promptId];
      if (entry?.status?.status_str === "error") {
        throw new JobFailedError(
          "ComfyUI a échoué pendant la génération. Regarde la fenêtre de ComfyUI pour le détail (souvent : mémoire vidéo insuffisante ; baisse la résolution ou la durée).",
        );
      }
      if (entry?.outputs && Object.keys(entry.outputs).length > 0) {
        const video = findVideo(entry.outputs);
        if (video) return video;
        throw new JobFailedError(
          "La génération est terminée, mais le workflow n’a produit aucune vidéo. Ajoute un nœud qui enregistre la vidéo (MP4) à la fin du workflow.",
        );
      }
    }
    await wait(config.comfyPollMs);
  }
  throw new TimeoutError(
    `La vidéo n’était pas prête après ${Math.round(config.comfyTimeoutMs / 60000)} minutes. Augmente COMFYUI_TIMEOUT_MIN ou réduis la durée.`,
  );
}

type LocalJob = {
  promptId: string;
  /** Images téléversées dans ComfyUI (début, et fin s’il y en a une). */
  uploaded: string[];
  input: LocalAnimationInput;
  frames: number;
  fps: number;
  seed: number;
  started: number;
  /** « personnage qui parle » pour talkinghead ; absent pour une animation. */
  mode?: string;
  /** Temps de calcul prévu, en secondes. */
  estimation?: number;
  /** Calcul coupé en deux : partie 1 = le début + l’aperçu, partie 2 = la suite jusqu’à la vraie vidéo. */
  apercu?: { etape: number; partie: 1 | 2 };
};

/** Travaux lancés en arrière-plan, gardés le temps que le serveur tourne. */
const jobs = new Map<string, LocalJob>();

/**
 * `reprise` : la suite d’un aperçu. On réutilise la même image déjà téléversée et la même graine,
 * pour que ComfyUI reconnaisse le début du calcul et ne le refasse pas.
 */
async function submitLocal(
  input: LocalAnimationInput,
  reprise?: { uploaded: string[]; seed: number; etape: number },
): Promise<LocalJob> {
  const debutFin = Boolean(input.fin?.chemin || input.fin?.url);
  const coupe = Boolean(input.apercu) || Boolean(reprise);
  if (coupe && (input.brouillon || input.tir_essai)) {
    throw new ToolError("Choisis un seul mode : apercu, tir_essai ou brouillon.");
  }
  const etape = reprise?.etape ?? input.apercu_etape ?? ETAPE_APERCU;
  if (coupe && !(Number.isInteger(etape) && etape >= 2 && etape <= ETAPES - 2)) {
    throw new ToolError(`apercu_etape doit être un nombre entier entre 2 et ${ETAPES - 2}.`);
  }
  const workflow = coupe
    ? await loadWorkflow(false, {
        fichier: debutFin ? config.comfyWorkflowApercuDebutFin : config.comfyWorkflowApercu,
        marqueurs: debutFin
          ? ["__IMAGE__", "__IMAGE_FIN__", "__PROMPT__", "__ETAPE_APERCU__"]
          : ["__IMAGE__", "__PROMPT__", "__ETAPE_APERCU__"],
      })
    : await loadWorkflow(debutFin);
  if (coupe) for (const id of reprise ? NOEUDS_APERCU : NOEUDS_SUITE) delete workflow[id];
  const image = reprise ? reprise.uploaded[0]! : await uploadImage(input);
  let imageFin: string | undefined;
  try {
    if (debutFin) imageFin = reprise ? reprise.uploaded[1] : await uploadImage(input.fin!);
  } catch (error) {
    await removeUpload(image);
    throw error;
  }
  const uploaded = imageFin ? [image, imageFin] : [image];
  const fps = config.localFps;
  const frames = frameCount(input.brouillon ? Math.min(input.duree, BROUILLON_DUREE_MAX) : input.duree, fps);
  const seed = reprise?.seed ?? input.graine ?? Math.floor(Math.random() * 2 ** 31);
  const prompt = fillWorkflow(workflow, {
    __IMAGE__: image,
    ...(imageFin ? { __IMAGE_FIN__: imageFin } : {}),
    __PROMPT__: input.prompt,
    __NEGATIVE__:
      input.negative_prompt || DEFAULT_NEGATIVE,
    __FRAMES__: frames,
    __FPS__: fps,
    __SEED__: seed,
    __LARGEUR__: TAILLES[input.format ?? "vertical"].largeur,
    __HAUTEUR__: TAILLES[input.format ?? "vertical"].hauteur,
    __ETAPES__: etapesPour(input),
    __ETAPE_APERCU__: etape,
    __ETAPE_APERCU_FIN__: etape + 1,
  });

  const started = Date.now();
  const queued = await comfy("/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, client_id: "3-2-1-action" }),
  });
  if (!queued.ok) {
    const detail = await queued.text().catch(() => "");
    if (!reprise) for (const u of uploaded) await removeUpload(u);
    const noeudManquant = debutFin && detail.includes("Wan22FirstLastFrameToVideoLatent");
    throw new ToolError(
      noeudManquant
        ? "ComfyUI ne connaît pas le nœud Wan22FirstLastFrameToVideoLatent. Installe-le (voir workflows/README.md, section « Début + fin »), puis redémarre ComfyUI."
        : `ComfyUI a refusé le workflow (HTTP ${queued.status}). Un nœud ou un modèle manque peut-être. ${detail.slice(0, 400)}`,
    );
  }
  const { prompt_id: promptId } = (await queued.json()) as { prompt_id?: string };
  if (!promptId) {
    if (!reprise) for (const u of uploaded) await removeUpload(u);
    throw new ToolError("ComfyUI n’a pas renvoyé d’identifiant de tâche.");
  }
  return {
    promptId, uploaded, input, frames, fps, seed, started,
    ...(coupe ? { apercu: { etape, partie: reprise ? (2 as const) : (1 as const) } } : {}),
  };
}

/** Regarde une seule fois où en est une tâche : null si elle calcule encore. */
async function checkOnce(promptId: string): Promise<OutputFile | null> {
  const response = await comfy(`/history/${encodeURIComponent(promptId)}`);
  if (!response.ok) return null;
  const history = (await response.json()) as Record<
    string,
    { status?: { status_str?: string }; outputs?: Record<string, Record<string, unknown>> }
  >;
  const entry = history[promptId];
  if (entry?.status?.status_str === "error") {
    throw new JobFailedError(
      "ComfyUI a échoué pendant la génération. Regarde la fenêtre de ComfyUI pour le détail (souvent : mémoire vidéo insuffisante ; baisse la durée).",
    );
  }
  if (entry?.outputs && Object.keys(entry.outputs).length > 0) {
    const video = findVideo(entry.outputs);
    if (video) return video;
    throw new JobFailedError("La génération est terminée, mais le workflow n’a produit aucune vidéo.");
  }
  return null;
}

/** ComfyUI connaît-il cette tâche dans son historique ? « inconnu » si la réponse est ratée ou illisible. */
async function historiqueConnait(promptId: string): Promise<"oui" | "non" | "inconnu"> {
  try {
    const response = await comfy(`/history/${encodeURIComponent(promptId)}`);
    if (!response.ok) return "inconnu";
    const history = (await response.json()) as unknown;
    if (!history || typeof history !== "object" || Array.isArray(history)) return "inconnu";
    return promptId in (history as Record<string, unknown>) ? "oui" : "non";
  } catch {
    return "inconnu";
  }
}

async function finishLocal(job: LocalJob, file: OutputFile) {
  const params = new URLSearchParams({
    filename: file.filename,
    subfolder: file.subfolder ?? "",
    type: file.type ?? "output",
  });
  const download = await comfy(`/view?${params}`, { signal: AbortSignal.timeout(300_000) });
  if (!download.ok) throw new ToolError(`Impossible de récupérer la vidéo (HTTP ${download.status}).`);
  const data = Buffer.from(await download.arrayBuffer());

  const ext = path.extname(file.filename).toLowerCase();
  let savedPath: string;
  if (job.input.output_path) {
    if (!path.isAbsolute(job.input.output_path)) {
      throw new ToolError("output_path doit être un chemin absolu.");
    }
    savedPath = job.input.output_path;
    if (job.apercu?.partie === 1) {
      // L'aperçu ne prend pas la place de la vraie vidéo : video.mp4 → video-apercu.mp4
      const fin = path.extname(savedPath);
      savedPath = `${savedPath.slice(0, savedPath.length - fin.length)}-apercu${fin}`;
    }
  } else {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23);
    const genre = job.apercu?.partie === 1 ? "apercu" : "action";
    savedPath = path.join(config.outputDir, `${genre}-${stamp}-${randomUUID().slice(0, 8)}${ext}`);
  }
  await mkdir(path.dirname(savedPath), { recursive: true });
  try {
    await writeFile(savedPath, data, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new ToolError("Le fichier de sortie existe déjà ; choisis un nouveau chemin.");
    }
    throw error;
  }

  const details = job.mode
    ? { mode: job.mode, images_par_seconde: job.fps }
    : {
        mode: job.uploaded.length > 1 ? "image de début + image de fin" : "image de début",
        duree_demandee_secondes: job.input.duree,
        images: job.frames,
        images_par_seconde: job.fps,
        ...(job.input.brouillon
          ? {
              brouillon: true,
              duree_brouillon_secondes: Math.min(job.input.duree, BROUILLON_DUREE_MAX),
              conseil_brouillon:
                "C’est un brouillon (plus court, un peu moins détaillé : le mouvement va plus vite que dans la vraie version). Si le mouvement te plaît, relance avec brouillon=false pour la vraie version (le résultat sera semblable, pas identique).",
            }
          : {}),
        ...(job.apercu?.partie === 1
          ? {
              apercu: true,
              apercu_etape: `${job.apercu.etape} sur ${ETAPES}`,
              conseil_apercu:
                "C’est un APERÇU, pas la vidéo finale : image floue, mais c’est le vrai début du vrai calcul. Regarde le mouvement (extraire_image à plusieurs moments). Bon → continuer_animation avec ce numéro : la vraie vidéo reprend au même point, sans refaire le début. Mauvais → arreter_calcul avec ce numéro, corrige la description et relance un aperçu.",
            }
          : {}),
        ...(job.apercu?.partie === 2 ? { suite_d_un_apercu: true } : {}),
        ...(job.input.tir_essai
          ? {
              tir_essai: true,
              conseil_tir_essai: `C’est un tir d’essai : image floue, mais le mouvement est celui de la vraie version. Regarde-le (regarder_video ou extraire_image). Mouvement bon → relance la même demande avec tir_essai=false et graine=${job.seed}. Mouvement mauvais → corrige la description et refais un tir d’essai.`,
            }
          : {}),
      };
  return {
    data,
    mimeType: MIME[ext] ?? "video/mp4",
    savedPath,
    info: {
      statut: "termine",
      moteur: "local (ComfyUI)",
      fichier_local: savedPath,
      ...details,
      graine: job.seed,
      temps_generation_secondes: Math.round((Date.now() - job.started) / 1000),
      cout: "0 $ — calculé par ta propre carte graphique",
    },
  };
}

/** Efface l’image téléversée dans ComfyUI, si son dossier d’entrée est connu. */
async function cleanupUpload(job: LocalJob) {
  for (const u of job.uploaded) await removeUpload(u);
}

export async function removeUpload(uploaded: string) {
  if (!config.comfyInputDir) return;
  const target = path.resolve(config.comfyInputDir, uploaded);
  if (!target.startsWith(path.resolve(config.comfyInputDir) + path.sep)) return;
  await unlink(target).catch(() => undefined);
}

/**
 * Efface l’image téléversée dès que ComfyUI a fini (ou au bout du délai max),
 * même si personne ne vient chercher la vidéo.
 */
async function cleanupWhenDone(job: LocalJob) {
  if (!config.comfyInputDir) return;
  const deadline = job.started + config.comfyTimeoutMs;
  // Après le délai normal, on continue de vérifier lentement (1 fois par minute) pendant 24 h,
  // pour effacer l'image quand ComfyUI finit enfin, même si personne ne récupère la vidéo.
  const finCleanup = deadline + 24 * 3600_000;
  while (Date.now() < finCleanup) {
    try {
      if (await checkOnce(job.promptId)) break;
    } catch (error) {
      if (error instanceof JobFailedError) break; // échec confirmé : on peut effacer
      // simple coupure de connexion : on réessaie plus tard
    }
    await wait(Date.now() < deadline ? Math.max(config.comfyPollMs, 5000) : 60_000, true);
  }
  // Toujours pas de fin confirmée après 24 h de plus : on garde l'image par prudence.
  if (Date.now() >= finCleanup) return;
  await cleanupUpload(job);
}

/**
 * Mode direct : lance et attend la fin. Si la vidéo prend plus de ANIMER_ATTENTE_MAX_S secondes
 * (50 par défaut), répond avec un numéro de suivi au lieu de bloquer : certaines IA (Kimi)
 * abandonnent un outil qui ne répond pas après environ une minute.
 */
export async function animateImageLocal(input: LocalAnimationInput) {
  const attenteMax = config.animerAttenteMaxS;
  if (attenteMax > 0) {
    const lance = await registerJob(await submitLocal(input));
    const out = await fetchAnimationLocal(lance.numero, attenteMax, Number.POSITIVE_INFINITY);
    if (out.pret) return out;
    return {
      pret: false as const,
      info: {
        ...out.info,
        message: `La vidéo est plus longue à calculer que ${Math.round(attenteMax)} secondes : elle continue en arrière-plan. ${out.info.message}`,
      },
    };
  }
  const job = await submitLocal(input);
  let file: OutputFile;
  try {
    file = await waitForResult(job.promptId);
  } catch (error) {
    // Délai dépassé : ComfyUI peut encore avoir besoin de l'image, on la garde.
    // On efface seulement si ComfyUI a confirmé l'échec (pas sur un délai ou une coupure).
    if (error instanceof JobFailedError) await cleanupUpload(job);
    // Sinon (délai ou coupure), on surveille en arrière-plan et on efface l'image dès que ComfyUI a fini.
    else void cleanupWhenDone(job);
    throw error;
  }
  await cleanupUpload(job);
  return { pret: true as const, video: await finishLocal(job, file) };
}

export type ParoleInput = MediaInput & {
  /** Son déjà prêt (ta vraie voix, une voix clonée…). */
  audio_path?: string;
  /** Ou un texte, lu d’abord par une voix Piper. */
  texte?: string;
  voix?: string;
  locuteur?: number;
  emotion?: string;
  mouvement_tete?: number;
  output_path?: string;
};

const EMOTIONS = ["default", "neutral", "happy", "sad", "angry", "surprise", "fear", "disgust", "contempt"];

/** Personnage qui parle : talkinghead anime la tête et la bouche d’une image au rythme d’une voix. */
async function submitParole(input: ParoleInput): Promise<LocalJob> {
  if (Boolean(input.audio_path) === Boolean(input.texte)) {
    throw new ToolError("Donne soit audio_path (un son prêt), soit texte (lu par une voix Piper), pas les deux.");
  }
  const emotion = input.emotion ?? "default";
  if (!EMOTIONS.includes(emotion)) throw new ToolError(`Émotion inconnue. Choix : ${EMOTIONS.join(", ")}.`);
  const workflow = await loadWorkflow(false, {
    fichier: config.comfyWorkflowParole,
    marqueurs: ["__IMAGE__", "__AUDIO__"],
  });

  let audioPath = input.audio_path;
  let tmpWav: string | undefined;
  if (input.texte) {
    tmpWav = path.join(os.tmpdir(), `3-2-1-parole-${randomUUID()}.wav`);
    await genererWav(input.texte, tmpWav, input.voix, input.locuteur);
    audioPath = tmpWav;
  }
  const image = await uploadImage(input);
  let audio: string;
  try {
    audio = await uploadAudio(audioPath!);
  } catch (error) {
    await removeUpload(image);
    throw error;
  } finally {
    if (tmpWav) await unlink(tmpWav).catch(() => undefined);
  }
  const uploaded = [image, audio];
  const seed = Math.floor(Math.random() * 2 ** 31);
  const prompt = fillWorkflow(workflow, {
    __IMAGE__: image,
    __AUDIO__: audio,
    __EMOTION__: emotion,
    __MOUVEMENT__: input.mouvement_tete ?? 1,
    __SEED__: seed,
  });
  const started = Date.now();
  const queued = await comfy("/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, client_id: "3-2-1-action" }),
  });
  if (!queued.ok) {
    const detail = await queued.text().catch(() => "");
    for (const u of uploaded) await removeUpload(u);
    throw new ToolError(
      detail.includes("Talkinghead")
        ? "ComfyUI ne connaît pas les nœuds talkinghead. Installe-les (voir workflows/README.md, section « Personnage qui parle »), puis redémarre ComfyUI."
        : `ComfyUI a refusé le workflow (HTTP ${queued.status}). ${detail.slice(0, 400)}`,
    );
  }
  const { prompt_id: promptId } = (await queued.json()) as { prompt_id?: string };
  if (!promptId) {
    for (const u of uploaded) await removeUpload(u);
    throw new ToolError("ComfyUI n’a pas renvoyé d’identifiant de tâche.");
  }
  return {
    promptId,
    uploaded,
    input: { chemin: input.chemin, url: input.url, prompt: input.texte ?? "voix", duree: 0, output_path: input.output_path },
    frames: 0,
    fps: 25,
    seed,
    started,
    mode: "personnage qui parle",
  };
}

/** Lance un personnage qui parle en arrière-plan ; la vidéo se récupère avec recuperer_video. */
export async function startParoleLocal(input: ParoleInput) {
  return registerJob(await submitParole(input), 60);
}

/** Mode parallèle : lance la vidéo et répond tout de suite avec un numéro. */
export async function startAnimationLocal(input: LocalAnimationInput) {
  return registerJob(await submitLocal(input));
}

// Les tâches sont aussi notées sur le disque : si l'IA relance l'outil (nouveau processus)
// pendant le calcul, le numéro reste valide et la vidéo peut quand même être récupérée.
function dossierTaches() {
  return path.join(config.outputDir, ".taches");
}
function fichierTache(numero: string) {
  if (!/^[a-f0-9]{12}$/.test(numero)) throw new ToolError(`Numéro de vidéo invalide : ${numero}.`);
  return path.join(dossierTaches(), `${numero}.json`);
}
/**
 * Vrai s'il reste une vidéo lancée il y a moins de 2 heures et pas encore récupérée.
 * Tant que c'est le cas, l'outil n'éteint pas ComfyUI : il garde la vidéo (et sa liste de vidéos finies).
 */
export function tachesRecentes(maintenant = Date.now()): boolean {
  try {
    const dossier = dossierTaches();
    return readdirSync(dossier).some((f) => {
      if (!f.endsWith(".json")) return false;
      try {
        return maintenant - statSync(path.join(dossier, f)).mtimeMs < 2 * 3600_000;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}
definirGarderComfy(() => tachesRecentes());

async function noterTache(numero: string, job: LocalJob) {
  try {
    await mkdir(dossierTaches(), { recursive: true });
    await writeFile(fichierTache(numero), JSON.stringify(job), "utf8");
  } catch {
    // Pas grave : la tâche reste connue en mémoire.
  }
}
async function oublierTache(numero: string) {
  jobs.delete(numero);
  await unlink(fichierTache(numero)).catch(() => undefined);
}
async function retrouverTache(numero: string): Promise<LocalJob | undefined> {
  const enMemoire = jobs.get(numero);
  if (enMemoire) return enMemoire;
  try {
    const job = JSON.parse(await readFile(fichierTache(numero), "utf8")) as LocalJob;
    if (Date.now() - job.started > config.comfyTimeoutMs + 24 * 3600_000) return undefined;
    jobs.set(numero, job);
    return job;
  } catch (error) {
    if (error instanceof ToolError) throw error;
    return undefined;
  }
}

/** La file de ComfyUI a répondu et ne connaît pas (ou plus) cette tâche. */
const ABSENTE = "absente";

/** Où en est la tâche dans la file de ComfyUI : en calcul, en attente (position), absente, ou inconnue. */
async function positionFile(promptId: string): Promise<string | undefined> {
  const r = await comfy("/queue").catch(() => null);
  if (!r?.ok) return undefined;
  const q = (await r.json().catch(() => null)) as { queue_running?: unknown[][]; queue_pending?: unknown[][] } | null;
  if (!q || !Array.isArray(q.queue_running) || !Array.isArray(q.queue_pending)) return undefined;
  if (q.queue_running?.some((t) => t?.[1] === promptId)) return "en calcul sur la carte graphique";
  const attente = (q.queue_pending ?? [])
    .slice()
    .sort((a, b) => Number(a?.[0]) - Number(b?.[0]))
    .findIndex((t) => t?.[1] === promptId);
  if (attente >= 0) return `en attente (${attente + 1}${attente === 0 ? "re" : "e"} dans la file, une autre vidéo passe avant)`;
  return ABSENTE;
}

function prochaineAction(numero: string) {
  return {
    outil: "recuperer_video",
    numero,
    attente_secondes: 100,
    consigne:
      "C’est normal que ce soit long. Rappelle recuperer_video avec ce numéro tant que statut = en_cours. Ne relance pas la vidéo et n’invente pas de résultat.",
  };
}

async function registerJob(job: LocalJob, estimationSecondes?: number) {
  // Numéro aléatoire : impossible à deviner pour un autre client du serveur.
  const numero = randomUUID().replace(/-/g, "").slice(0, 12);
  job.estimation = estimationSecondes ?? estimationPour(job);
  jobs.set(numero, job);
  await noterTache(numero, job);
  // Un aperçu garde son image dans ComfyUI : la suite (continuer_animation) en a besoin.
  if (job.apercu?.partie !== 1) void cleanupWhenDone(job);
  // Une tâche jamais récupérée est oubliée après le délai max + 24 h, pour ne pas garder de mémoire inutile.
  setTimeout(() => jobs.delete(numero), config.comfyTimeoutMs + 24 * 3600_000).unref();
  const queue = await comfy("/queue").then((r) => (r.ok ? r.json() : null)).catch(() => null) as
    | { queue_pending?: unknown[]; queue_running?: unknown[] }
    | null;
  return {
    statut: "en_cours",
    numero,
    message: `C’est parti ! Vidéo numéro ${numero} lancée. Attends environ ${job.estimation} secondes, puis demande-la avec recuperer_video.`,
    file_attente: queue ? (queue.queue_running?.length ?? 0) + (queue.queue_pending?.length ?? 0) : undefined,
    temps_estime_secondes: job.estimation,
    prochaine_action: prochaineAction(numero),
  };
}

/**
 * Arrête une vidéo en cours de calcul (ou l'enlève de la file d'attente), pour ne pas
 * attendre la fin d'un calcul qu'on sait déjà mauvais.
 */
export async function arreterCalcul(numero: string) {
  const job = await retrouverTache(numero);
  if (!job) {
    throw new ToolError(`Aucune vidéo numéro ${numero} en cours : elle est déjà finie, déjà arrêtée, ou trop vieille.`);
  }
  const position = await positionFile(job.promptId);
  let action = "elle n’était plus dans la file de ComfyUI";
  if (position?.startsWith("en calcul")) {
    const r = await comfy("/interrupt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt_id: job.promptId }),
    });
    if (!r.ok) throw new ToolError(`ComfyUI a refusé d’arrêter le calcul (HTTP ${r.status}).`);
    action = "calcul arrêté sur la carte graphique";
  } else if (position?.startsWith("en attente")) {
    const r = await comfy("/queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delete: [job.promptId] }),
    });
    if (!r.ok) throw new ToolError(`ComfyUI a refusé d’enlever la vidéo de la file (HTTP ${r.status}).`);
    action = "enlevée de la file d’attente";
  } else if (position === undefined) {
    throw new ToolError("ComfyUI ne répond pas : impossible de savoir où en est cette vidéo. Réessaie dans un instant.");
  }
  await oublierTache(numero);
  await cleanupUpload(job);
  return {
    statut: "arrete",
    numero,
    action,
    secondes_ecoulees: Math.round((Date.now() - job.started) / 1000),
    graine: job.seed,
    conseil: "Corrige la description, puis relance (tir_essai=true pour vérifier le mouvement vite).",
  };
}

// Deux demandes en même temps pour le même numéro (l'IA a été interrompue, puis redemande) :
// la deuxième attend la première au lieu d'essayer d'enregistrer le même fichier une deuxième fois.
const recuperations = new Map<string, Promise<unknown>>();

/**
 * La vidéo est prête : on l’enregistre. Pour un aperçu, on garde le numéro et l’image dans ComfyUI,
 * parce que continuer_animation (ou arreter_calcul) s’en sert ensuite.
 */
async function terminer(numero: string, job: LocalJob, file: OutputFile) {
  if (job.apercu?.partie === 1) {
    const video = await finishLocal(job, file);
    return {
      ...video,
      info: {
        ...video.info,
        numero,
        prochaine_action: {
          si_mouvement_bon: { outil: "continuer_animation", numero },
          si_mouvement_mauvais: { outil: "arreter_calcul", numero },
        },
      },
    };
  }
  await cleanupUpload(job);
  const video = await finishLocal(job, file);
  await oublierTache(numero);
  return video;
}

/**
 * Suite d’un aperçu jugé bon : reprend le calcul au même point (même image, même graine,
 * mêmes réglages) et va jusqu’à la vraie vidéo. ComfyUI garde le début en mémoire tant
 * qu’aucun autre calcul n’est passé entre les deux ; sinon il le refait (plus long, même résultat).
 */
export async function continuerAnimationLocal(numero: string) {
  const job = await retrouverTache(numero);
  if (!job) throw new ToolError(`Aucun aperçu numéro ${numero} : il est déjà continué, arrêté, ou trop vieux.`);
  if (job.apercu?.partie !== 1) {
    throw new ToolError(`La vidéo numéro ${numero} n’est pas un aperçu (lance-la avec apercu=true pour pouvoir la continuer).`);
  }
  if (!(await checkOnce(job.promptId))) {
    throw new ToolError("L’aperçu n’a pas fini de se calculer. Récupère-le d’abord avec recuperer_video, regarde-le, puis continue.");
  }
  const suite = await submitLocal({ ...job.input, apercu: false }, { uploaded: job.uploaded, seed: job.seed, etape: job.apercu.etape });
  await oublierTache(numero);
  return registerJob(suite);
}

/** Va chercher une vidéo lancée en mode parallèle, en attendant au plus `attente` secondes. */
export async function fetchAnimationLocal(numero: string, attenteSecondes = 60, plafondSecondes = 100) {
  const avant = recuperations.get(numero);
  if (avant) await avant.catch(() => undefined);
  const travail = recupererUneFois(numero, attenteSecondes, plafondSecondes);
  recuperations.set(numero, travail);
  try {
    return await travail;
  } finally {
    if (recuperations.get(numero) === travail) recuperations.delete(numero);
  }
}

async function recupererUneFois(numero: string, attenteSecondes: number, plafondSecondes: number) {
  const job = await retrouverTache(numero);
  if (!job) {
    throw new ToolError(
      `Aucune vidéo numéro ${numero} : elle a déjà été récupérée (elle est alors enregistrée sur l’ordinateur, à l’endroit demandé ou dans ${config.outputDir}), ou elle est trop vieille.`,
    );
  }
  const deadline = Date.now() + Math.max(0, Math.min(attenteSecondes, plafondSecondes)) * 1000;
  for (;;) {
    let file: OutputFile | null;
    try {
      file = await checkOnce(job.promptId);
    } catch (error) {
      if (error instanceof JobFailedError) {
        await oublierTache(numero);
        await cleanupUpload(job);
      }
      // Coupure passagère : le numéro reste valide, on pourra redemander.
      throw error;
    }
    if (file) {
      // On garde le numéro tant que la vidéo n’est pas bien enregistrée :
      // si le téléchargement échoue, on peut réessayer.
      return { pret: true as const, video: await terminer(numero, job, file) };
    }
    if (Date.now() >= deadline) break;
    await wait(config.comfyPollMs);
  }
  const ecoule = Math.round((Date.now() - job.started) / 1000);
  const estimation = job.estimation ?? estimationPour(job);
  let position = await positionFile(job.promptId);
  if (position === ABSENTE) {
    // Pas dans la file. Elle vient peut-être de finir : on regarde l'historique encore une fois.
    const vu = await historiqueConnait(job.promptId);
    if (vu === "oui") {
      const file = await checkOnce(job.promptId);
      if (file) {
        return { pret: true as const, video: await terminer(numero, job, file) };
      }
    }
    // On n'oublie la vidéo que si ComfyUI a clairement répondu deux fois qu'il ne la connaît pas :
    // ni dans la file, ni dans l'historique. Une réponse ratée ou illisible ne compte pas.
    if (vu === "non" && (await positionFile(job.promptId)) === ABSENTE && (await historiqueConnait(job.promptId)) === "non") {
      await oublierTache(numero);
      throw new ToolError(
        `ComfyUI a redémarré et ne connaît plus la vidéo numéro ${numero}. Si elle avait fini, elle est peut-être dans le dossier de sortie de ComfyUI (output/video, le fichier le plus récent). Sinon, relance l’animation.`,
      );
    }
    position = undefined;
  }
  return {
    pret: false as const,
    info: {
      statut: "en_cours",
      numero,
      etat: position ?? "en calcul",
      ecoule_secondes: ecoule,
      temps_estime_secondes: estimation,
      reste_environ_secondes: Math.max(10, estimation - ecoule),
      progression_estimee: `${Math.min(95, Math.round((100 * ecoule) / Math.max(1, estimation)))} %`,
      message:
        ecoule > estimation
          ? "Pas encore prête : c’est plus long que prévu (première vidéo, ou carte graphique occupée), mais le calcul continue."
          : "Pas encore prête : le calcul continue normalement.",
      prochaine_action: prochaineAction(numero),
    },
  };
}
