// 3, 2, 1… Action ! — créé par Alex Marceau Prevost. Licence MIT (voir LICENSE).
import { randomUUID } from "node:crypto";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { publicError, ToolError } from "./errors.js";
import { assemblerPlanches, plancheContact } from "./extraire.js";
import {
  arreterCalcul,
  continuerAnimationLocal,
  fetchAnimationLocal,
  startAnimationLocal,
  TAILLES,
  type FormatVideo,
} from "./local.js";
import { monterFilm, type MontageInput } from "./montage.js";
import { estUnMontage, lancerTravail } from "./suivi-montage.js";

/**
 * Film complet en un seul appel : l'IA donne les plans (une image clé et une description par plan),
 * l'outil met tous les clips dans la file de ComfyUI, les récupère un par un, puis monte le film.
 * Un seul numéro de suivi pour tout le film, au lieu de dizaines d'appels d'outils.
 *
 * Avec apercu=true, on « ajuste le tir » plan par plan avant de tout calculer : chaque plan ne
 * calcule que son début, l'IA regarde une planche (une ligne d'images par plan), corrige les
 * plans ratés avec continuer_film, puis continuer_film sans corrections finit le film.
 */
export type Plan = {
  image_path: string;
  /** Ce qui se passe dans ce plan. */
  prompt: string;
  /** Durée du clip en secondes (5 par défaut). */
  duree?: number;
  negative_prompt?: string;
};

export type FilmInput = Omit<MontageInput, "scenes" | "largeur" | "hauteur_video" | "images_par_seconde"> & {
  plans: Plan[];
  format?: FormatVideo;
  /** Méthode des images clés : chaque plan finit exactement sur l'image du plan suivant (oui par défaut). */
  enchainer?: boolean;
  /** Image sur laquelle le dernier plan doit finir (facultatif). */
  image_finale_path?: string;
  /** Ajuster le tir : d'abord un aperçu de chaque plan, puis continuer_film. */
  apercu?: boolean;
  /** Étape (sur 20) où les aperçus sont pris. */
  apercu_etape?: number;
};

export type Correction = { plan: number; prompt: string; negative_prompt?: string; graine?: number };

type Montage = Omit<FilmInput, "plans" | "format" | "enchainer" | "image_finale_path" | "apercu" | "apercu_etape">;

/** Ce qu'on garde sur le disque entre faire_film (aperçus) et continuer_film. */
type EtatFilm = {
  numero: string;
  plans: Plan[];
  format: FormatVideo;
  enchainer: boolean;
  image_finale_path?: string;
  apercu_etape?: number;
  montage: Montage;
  /** Par plan : le numéro de son aperçu et la vidéo d'aperçu quand elle est prête. */
  apercus: Array<{ numero: string; video?: string }>;
  /** Plan dont l'aperçu a été calculé en dernier : ComfyUI a encore son début en mémoire. */
  dernier: number;
  /** La planche des aperçus, une fois faite. */
  planche?: string;
  /**
   * Après continuer_film sans corrections : par plan, le numéro de la suite lancée. Gardé sur le disque
   * jusqu'à la fin du montage, pour qu'un redémarrage de l'outil ou un 2e essai ne perde rien.
   */
  suites?: Array<string | null>;
};

function verifierPlans(plans: Plan[]) {
  if (!plans.length) throw new ToolError("Donne au moins un plan (image_path + prompt).");
  if (plans.length > 24) throw new ToolError("24 plans au maximum par film.");
  for (const [i, p] of plans.entries()) {
    if (!p.image_path || !path.isAbsolute(p.image_path)) {
      throw new ToolError(`Plan ${i + 1} : image_path doit être un chemin absolu.`);
    }
    if (!p.prompt?.trim()) throw new ToolError(`Plan ${i + 1} : il manque le prompt (ce qui se passe dans ce plan).`);
  }
}

function imageDeFin(plans: Plan[], i: number, enchainer: boolean, finale?: string) {
  return enchainer ? (plans[i + 1]?.image_path ?? finale) : i === plans.length - 1 ? finale : undefined;
}

function demandeDuPlan(etat: Pick<EtatFilm, "plans" | "format" | "enchainer" | "image_finale_path">, i: number) {
  const p = etat.plans[i]!;
  const fin = imageDeFin(etat.plans, i, etat.enchainer, etat.image_finale_path);
  return {
    chemin: p.image_path,
    prompt: p.prompt.trim(),
    duree: Math.max(3, Math.min(Math.round(p.duree ?? 5), 15)),
    negative_prompt: p.negative_prompt,
    format: etat.format,
    fin: fin ? { chemin: fin } : undefined,
  };
}

// ------------------------------------------------------------ état sur le disque

function fichierEtat(numero: string) {
  if (!/^[a-f0-9]{12}$/.test(numero)) throw new ToolError(`Numéro de film invalide : ${numero}.`);
  return path.join(config.outputDir, ".films", `${numero}.json`);
}

async function noterEtat(etat: EtatFilm) {
  await mkdir(path.dirname(fichierEtat(etat.numero)), { recursive: true });
  await writeFile(fichierEtat(etat.numero), JSON.stringify(etat), "utf8");
}

async function lireEtat(numero: string): Promise<EtatFilm> {
  try {
    return JSON.parse(await readFile(fichierEtat(numero), "utf8")) as EtatFilm;
  } catch (error) {
    if (error instanceof ToolError) throw error;
    throw new ToolError(
      `Aucun film en vérification avec le numéro ${numero} : il est déjà fini, ou il n’a pas été lancé avec apercu=true.`,
    );
  }
}

/**
 * Film dont la planche est déjà faite et qui attend continuer_film. Sert à répondre quoi faire
 * quand l'IA redemande ce numéro à recuperer_video. Rien si le numéro n'est pas un tel film.
 */
export async function filmEnVerification(numero: string) {
  const etat = await lireEtat(numero).catch(() => undefined);
  if (!etat?.planche || etat.apercus.some((a) => !a.video)) return undefined;
  return {
    statut: "apercus_prets",
    type: "film",
    numero,
    planche: etat.planche,
    message:
      "La planche de ce film est déjà rendue, et le film n’est pas fini : recuperer_video n’a rien de plus à donner. Appelle continuer_film avec ce numéro, sans corrections si tous les plans sont bons, ou avec corrections pour refaire les plans ratés.",
    prochaine_action: prochaineActionFilm(numero),
  };
}

/**
 * Après un redémarrage de l'outil, le suivi en mémoire d'un film est perdu, mais son état est sur le
 * disque et ses calculs continuent dans ComfyUI. On relance le suivi là où il en était.
 * Renvoie true si un suivi a été relancé.
 */
export async function reprendreFilm(numero: string): Promise<boolean> {
  if (!/^[a-f0-9]{12}$/.test(numero)) return false;
  const etat = await lireEtat(numero).catch(() => undefined);
  if (!etat) return false;
  const suites = etat.suites;
  if (suites && suites.length === etat.plans.length && suites.every(Boolean)) {
    lancerTravail((dire) => finirFilm(dire, etat, suites as string[], 60), numero);
    return true;
  }
  if (suites?.some(Boolean)) return false;   // suite à moitié lancée : continuer_film la complète
  if (etat.apercus.some((a) => !a.video) || !etat.planche) {
    lancerTravail((dire) => preparerVerification(dire, etat, 60) as never, numero);
    return true;
  }
  return false;
}

/** Attend les clips, monte le film, puis oublie l'état du film (seulement quand tout a réussi). */
async function finirFilm(dire: Dire, etat: EtatFilm, clips: string[], estimation: number) {
  const film = await attendreEtMonter(dire, clips, etat.format, etat.montage, estimation);
  await unlink(fichierEtat(etat.numero)).catch(() => undefined);
  return film;
}

function prochaineActionFilm(numero: string) {
  return {
    si_tout_est_bon: { outil: "continuer_film", numero },
    si_des_plans_sont_rates: {
      outil: "continuer_film",
      numero,
      corrections: "[{ plan: <numéro>, prompt: \"description corrigée\" }]",
      note: "Seuls les plans corrigés refont leur aperçu ; la planche revient ensuite.",
    },
  };
}

// ------------------------------------------------------------ attendre et monter

type Dire = (etape: string, details?: Record<string, unknown>) => void;

/** Attend une vidéo lancée (clip ou aperçu) et rend son chemin sur le disque. */
async function attendreVideo(numero: string, nom: string) {
  const limite = Date.now() + config.comfyTimeoutMs * 2;
  for (;;) {
    const out = await fetchAnimationLocal(numero, 100);
    if (out.pret) return out.video.savedPath;
    if (Date.now() > limite) throw new ToolError(`${nom} n’était toujours pas prêt après une très longue attente.`);
  }
}

/** Attend les clips dans l'ordre des plans, puis monte le film. */
async function attendreEtMonter(dire: Dire, clips: string[], format: FormatVideo, montage: Montage, estimation: number) {
  const scenes: Array<{ video_path: string }> = [];
  for (const [i, clip] of clips.entries()) {
    dire(`clip ${i + 1} sur ${clips.length} en calcul`, { clips_prets: i, clips_total: clips.length, temps_estime_secondes: estimation });
    scenes.push({ video_path: await attendreVideo(clip, `Le clip ${i + 1}`) });
  }
  dire("montage du film", { clips_prets: clips.length, clips_total: clips.length, temps_estime_secondes: estimation });
  const film = await monterFilm({
    ...montage,
    scenes,
    largeur: TAILLES[format].largeur,
    hauteur_video: TAILLES[format].hauteur,
    images_par_seconde: config.localFps,
  });
  return { ...film, info: { ...film.info, clips: scenes.map((s) => s.video_path) } } as typeof film;
}

/**
 * Attend les aperçus encore en calcul, puis fait UNE planche : une ligne de 6 images par plan,
 * dans l'ordre des plans. C'est ce que l'IA regarde pour juger tout le film d'un coup.
 */
async function preparerVerification(dire: Dire, etat: EtatFilm, estimation: number) {
  for (const [i, a] of etat.apercus.entries()) {
    if (a.video) continue;
    dire(`aperçu du plan ${i + 1} sur ${etat.plans.length} en calcul`, {
      apercus_prets: etat.apercus.filter((x) => x.video).length,
      plans: etat.plans.length,
      temps_estime_secondes: estimation,
    });
    a.video = await attendreVideo(a.numero, `L’aperçu du plan ${i + 1}`);
    await noterEtat(etat);
  }
  dire("planche des aperçus");
  const lignes: string[] = [];
  for (const a of etat.apercus) {
    lignes.push((await plancheContact({ video_path: a.video!, images: 6, colonnes: 6, largeur_image: 160 })).savedPath);
  }
  const planche = await assemblerPlanches(lignes, path.join(config.outputDir, `film-${etat.numero}-apercus-${randomUUID().slice(0, 6)}.jpg`));
  for (const ligne of lignes) await unlink(ligne).catch(() => undefined);
  etat.planche = planche.savedPath;
  await noterEtat(etat);
  return {
    data: planche.data,
    mimeType: "image/jpeg",
    savedPath: planche.savedPath,
    estImage: true,
    info: {
      statut: "apercus_prets",
      type: "film",
      numero: etat.numero,
      planche: planche.savedPath,
      lecture: "Une ligne par plan, dans l’ordre (ligne 1 = plan 1). Chaque ligne va du début à la fin du plan, de gauche à droite.",
      plans: etat.plans.map((p, i) => ({ plan: i + 1, prompt: p.prompt, apercu: etat.apercus[i]!.video })),
      prochaine_action: prochaineActionFilm(etat.numero),
    },
  };
}

// ------------------------------------------------------------------- les outils

export async function lancerFilm(input: FilmInput) {
  const plans = input.plans ?? [];
  verifierPlans(plans);
  if (input.image_finale_path && !path.isAbsolute(input.image_finale_path)) {
    throw new ToolError("image_finale_path doit être un chemin absolu.");
  }
  // On vérifie TOUTES les images avant de lancer le premier clip : sinon une image manquante au plan 5
  // laisserait quatre clips en calcul sur la carte graphique pour rien.
  const images = [...plans.map((p, i) => ({ chemin: p.image_path, nom: `Plan ${i + 1}` }))];
  if (input.image_finale_path) images.push({ chemin: input.image_finale_path, nom: "Image finale" });
  for (const image of images) {
    const infos = await stat(image.chemin).catch(() => null);
    if (!infos?.isFile() || infos.size === 0) throw new ToolError(`${image.nom} : image introuvable ou vide (${image.chemin}).`);
  }
  const format = input.format ?? "vertical";
  const enchainer = input.enchainer !== false;
  const { plans: _p, format: _f, enchainer: _e, image_finale_path: _i, apercu, apercu_etape, ...montage } = input;
  const base = { plans, format, enchainer, image_finale_path: input.image_finale_path };

  // 1) Tous les clips (ou tous les aperçus) partent dans la file de ComfyUI tout de suite : même si
  //    l'outil redémarre, ils continuent de se calculer, et leurs numéros permettent de les récupérer.
  const clips: Array<{ numero: string; estimation: number }> = [];
  for (const [i] of plans.entries()) {
    try {
      const lance = await startAnimationLocal({ ...demandeDuPlan(base, i), ...(apercu ? { apercu: true, apercu_etape } : {}) });
      clips.push({ numero: lance.numero, estimation: lance.temps_estime_secondes });
    } catch (error) {
      // Les clips déjà lancés continuent de se calculer : on donne leurs numéros pour ne pas les perdre.
      const deja = clips.length
        ? ` Les ${clips.length} premiers ${apercu ? "aperçus" : "clips"} sont déjà lancés (numéros ${clips.map((c) => c.numero).join(", ")}) : arrête-les avec arreter_calcul ou récupère-les avec recuperer_video.`
        : "";
      throw new ToolError(`Plan ${i + 1} : ${publicError(error)}${deja}`);
    }
  }

  if (apercu) {
    const numero = randomUUID().replace(/-/g, "").slice(0, 12);
    const etat: EtatFilm = {
      numero, ...base, apercu_etape, montage,
      apercus: clips.map((c) => ({ numero: c.numero })),
      dernier: plans.length - 1,
    };
    await noterEtat(etat);
    const estimation = clips.reduce((n, c) => n + c.estimation, 0) + 10;
    lancerTravail((dire) => preparerVerification(dire, etat, estimation) as never, numero);
    return {
      statut: "en_cours",
      type: "film",
      numero,
      plans: plans.length,
      apercu: true,
      temps_estime_secondes: estimation,
      message: `Aperçus lancés pour les ${plans.length} plans. Compte environ ${Math.max(1, Math.round(estimation / 60))} minutes, puis une planche montre tous les plans d’un coup.`,
      prochaine_action: {
        outil: "recuperer_video",
        numero,
        attente_secondes: 100,
        consigne:
          "Rappelle recuperer_video avec ce numéro tant que statut = en_cours. Quand statut = apercus_prets, regarde la planche et appelle continuer_film (avec ou sans corrections).",
      },
    };
  }

  const estimation = clips.reduce((n, c) => n + c.estimation, 0) + 60;
  const numero = lancerTravail((dire) => attendreEtMonter(dire, clips.map((c) => c.numero), format, montage, estimation));
  return {
    statut: "en_cours",
    type: "film",
    numero,
    plans: plans.length,
    numeros_des_clips: clips.map((c) => c.numero),
    temps_estime_secondes: estimation,
    message: `C’est parti ! ${plans.length} clip${plans.length > 1 ? "s" : ""} dans la file, puis le montage. Compte environ ${Math.max(1, Math.round(estimation / 60))} minutes.`,
    prochaine_action: {
      outil: "recuperer_video",
      numero,
      attente_secondes: 100,
      consigne:
        "Rappelle recuperer_video avec ce numéro tant que statut = en_cours (la réponse dit quel clip est en calcul). Ne relance pas faire_film et n’invente pas de résultat. Si l’outil redémarre, les clips restent récupérables un par un avec numeros_des_clips, puis monter_film.",
    },
  };
}

/**
 * Après les aperçus d'un film : avec des corrections, refait l'aperçu des plans corrigés seulement ;
 * sans corrections, finit tous les plans à partir de leur aperçu et monte le film.
 */
export async function continuerFilm(numero: string, corrections: Correction[] = []) {
  const etat = await lireEtat(numero);
  if (etat.apercus.some((a) => !a.video)) {
    throw new ToolError("Les aperçus ne sont pas tous prêts. Attends la planche avec recuperer_video, puis continue.");
  }
  const dejaLances = etat.suites?.filter(Boolean).length ?? 0;

  if (corrections.length) {
    if (dejaLances) {
      throw new ToolError("La fin de ce film est déjà lancée : on ne peut plus corriger ses plans. Appelle continuer_film sans corrections pour finir, ou recuperer_video pour suivre le calcul.");
    }
    const vus = new Set<number>();
    for (const c of corrections) {
      if (!Number.isInteger(c.plan) || c.plan < 1 || c.plan > etat.plans.length) {
        throw new ToolError(`Correction : le plan ${c.plan} n’existe pas (1 à ${etat.plans.length}).`);
      }
      if (vus.has(c.plan)) throw new ToolError(`Correction : le plan ${c.plan} est donné deux fois.`);
      if (!c.prompt?.trim()) throw new ToolError(`Correction du plan ${c.plan} : il manque le prompt corrigé.`);
      vus.add(c.plan);
    }
    let estimation = 10;
    for (const c of corrections) {
      const i = c.plan - 1;
      await arreterCalcul(etat.apercus[i]!.numero).catch(() => undefined);   // libère l'ancien aperçu
      etat.plans[i] = { ...etat.plans[i]!, prompt: c.prompt.trim(), negative_prompt: c.negative_prompt ?? etat.plans[i]!.negative_prompt };
      const lance = await startAnimationLocal({
        ...demandeDuPlan(etat, i),
        apercu: true,
        apercu_etape: etat.apercu_etape,
        graine: c.graine,
      });
      etat.apercus[i] = { numero: lance.numero };
      etat.planche = undefined;
      etat.dernier = i;
      estimation += lance.temps_estime_secondes;
      await noterEtat(etat);
    }
    lancerTravail((dire) => preparerVerification(dire, etat, estimation) as never, numero);
    return {
      statut: "en_cours",
      type: "film",
      numero,
      plans_corriges: corrections.map((c) => c.plan),
      temps_estime_secondes: estimation,
      message: `Nouvel aperçu pour ${corrections.length === 1 ? "le plan" : "les plans"} ${corrections.map((c) => c.plan).join(", ")}. La planche revient ensuite avec tous les plans.`,
      prochaine_action: { outil: "recuperer_video", numero, attente_secondes: 100 },
    };
  }

  // Tout est bon : chaque plan reprend au point de son aperçu. Le plan calculé en dernier passe
  // en premier, parce que ComfyUI a encore son début en mémoire et n'a pas à le refaire.
  // Chaque suite lancée est notée sur le disque tout de suite : si une suite échoue en chemin, un
  // 2e appel à continuer_film reprend seulement les plans qui restent (l'aperçu d'un plan déjà
  // continué n'existe plus, on ne peut pas le relancer).
  const ordre = [etat.dernier, ...etat.plans.map((_, i) => i).filter((i) => i !== etat.dernier)];
  const clips: Array<string | null> = etat.suites?.length === etat.plans.length ? [...etat.suites] : new Array(etat.plans.length).fill(null);
  let estimation = 60;
  for (const i of ordre) {
    if (clips[i]) continue;
    try {
      const suite = await continuerAnimationLocal(etat.apercus[i]!.numero);
      clips[i] = suite.numero;
      etat.suites = clips;
      await noterEtat(etat);
      // Seul le premier plan profite de la mémoire de ComfyUI ; les autres refont leur début (~35 % de plus).
      estimation += suite.temps_estime_secondes + (i === etat.dernier ? 0 : Math.round(suite.temps_estime_secondes * 0.35));
    } catch (error) {
      const faits = clips.filter(Boolean).length;
      throw new ToolError(
        `Plan ${i + 1} : ${publicError(error)} ${faits} plan${faits > 1 ? "s" : ""} sur ${etat.plans.length} déjà relancé${faits > 1 ? "s" : ""} et noté${faits > 1 ? "s" : ""}. Rappelle continuer_film sans corrections avec le même numéro : seuls les plans qui restent seront relancés.`,
      );
    }
  }
  if (dejaLances === etat.plans.length) {
    estimation = 60;
    // Fin déjà lancée et suivie : on ne lance pas un 2e montage du même film.
    if (estUnMontage(numero)) {
      return {
        statut: "en_cours",
        type: "film",
        numero,
        message: "La fin de ce film est déjà en calcul. Suis-la avec recuperer_video et ce numéro.",
        prochaine_action: { outil: "recuperer_video", numero, attente_secondes: 100 },
      };
    }
  }
  lancerTravail((dire) => finirFilm(dire, etat, clips as string[], estimation), numero);
  return {
    statut: "en_cours",
    type: "film",
    numero,
    plans: etat.plans.length,
    numeros_des_clips: clips,
    temps_estime_secondes: estimation,
    message: `Tous les plans sont bons : la suite de chaque plan est lancée, puis le montage. Compte environ ${Math.max(1, Math.round(estimation / 60))} minutes.`,
    prochaine_action: {
      outil: "recuperer_video",
      numero,
      attente_secondes: 100,
      consigne: "Rappelle recuperer_video avec ce numéro tant que statut = en_cours. Le film monté revient à la fin.",
    },
  };
}
