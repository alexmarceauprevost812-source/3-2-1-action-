// 3, 2, 1… Action ! — créé par Alex Marceau Prevost. Licence MIT (voir LICENSE).
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import { fetchAnimationLocal, startAnimationLocal, TAILLES, type FormatVideo } from "./local.js";
import { monterFilm, type MontageInput } from "./montage.js";
import { lancerTravail } from "./suivi-montage.js";

/**
 * Film complet en un seul appel : l'IA donne les plans (une image clé et une description par plan),
 * l'outil met tous les clips dans la file de ComfyUI, les récupère un par un, puis monte le film.
 * Un seul numéro de suivi pour tout le film, au lieu de dizaines d'appels d'outils.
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
};

export async function lancerFilm(input: FilmInput) {
  const plans = input.plans ?? [];
  if (!plans.length) throw new ToolError("Donne au moins un plan (image_path + prompt).");
  if (plans.length > 24) throw new ToolError("24 plans au maximum par film.");
  for (const [i, p] of plans.entries()) {
    if (!p.image_path || !path.isAbsolute(p.image_path)) {
      throw new ToolError(`Plan ${i + 1} : image_path doit être un chemin absolu.`);
    }
    if (!p.prompt?.trim()) throw new ToolError(`Plan ${i + 1} : il manque le prompt (ce qui se passe dans ce plan).`);
  }
  const format = input.format ?? "vertical";
  const enchainer = input.enchainer !== false;

  // 1) Tous les clips partent dans la file de ComfyUI tout de suite : même si l'outil redémarre,
  //    ils continuent de se calculer, et leurs numéros permettent de les récupérer un par un.
  const clips: Array<{ numero: string; estimation: number }> = [];
  for (const [i, p] of plans.entries()) {
    const fin = enchainer ? (plans[i + 1]?.image_path ?? input.image_finale_path) : i === plans.length - 1 ? input.image_finale_path : undefined;
    const lance = await startAnimationLocal({
      chemin: p.image_path,
      prompt: p.prompt.trim(),
      duree: Math.max(3, Math.min(Math.round(p.duree ?? 5), 15)),
      negative_prompt: p.negative_prompt,
      format,
      fin: fin ? { chemin: fin } : undefined,
    });
    clips.push({ numero: lance.numero, estimation: lance.temps_estime_secondes });
  }
  const estimation = clips.reduce((n, c) => n + c.estimation, 0) + 60;

  // 2) En arrière-plan : on récupère chaque clip dans l'ordre, puis on monte le film.
  const { plans: _plans, format: _format, enchainer: _enchainer, image_finale_path: _finale, ...montage } = input;
  const numero = lancerTravail(async (dire) => {
    const scenes: Array<{ video_path: string }> = [];
    for (const [i, clip] of clips.entries()) {
      dire(`clip ${i + 1} sur ${clips.length} en calcul`, { clips_prets: i, clips_total: clips.length, temps_estime_secondes: estimation });
      const limite = Date.now() + config.comfyTimeoutMs * 2;
      for (;;) {
        const out = await fetchAnimationLocal(clip.numero, 100);
        if (out.pret) {
          scenes.push({ video_path: out.video.savedPath });
          break;
        }
        if (Date.now() > limite) throw new ToolError(`Le clip ${i + 1} n’était toujours pas prêt après une très longue attente.`);
      }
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
  });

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
