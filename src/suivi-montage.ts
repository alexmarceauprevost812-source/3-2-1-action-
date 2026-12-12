import { randomUUID } from "node:crypto";
import { monterFilm, type MontageInput } from "./montage.js";

/**
 * Suivi des montages longs. Un film d'une minute en mode fluide peut prendre plusieurs minutes,
 * et certaines IA abandonnent un outil qui ne répond pas après environ une minute. Le montage
 * continue donc en arrière-plan, et l'IA vient le chercher avec recuperer_video et son numéro.
 * (Le montage tourne dans l'outil lui-même : si l'outil redémarre, il faut le relancer.)
 */
type Film = Awaited<ReturnType<typeof monterFilm>>;
type Montage = { debut: number; fini: boolean; film?: Film; erreur?: unknown; fin: Promise<void>; etape?: string; details?: Record<string, unknown> };

const montages = new Map<string, Montage>();

/**
 * Lance un travail long en arrière-plan (un montage, ou un film complet : clips puis montage).
 * `dire` permet au travail d'indiquer où il en est (« clip 3 sur 9 »), pour le suivi.
 */
export function lancerTravail(
  travail: (dire: (etape: string, details?: Record<string, unknown>) => void) => Promise<Film>,
  numeroVoulu?: string,
): string {
  // Un film avec aperçus garde le même numéro d'une étape à l'autre (aperçus, corrections, film).
  const numero = numeroVoulu ?? randomUUID().replace(/-/g, "").slice(0, 12);
  const m: Montage = { debut: Date.now(), fini: false, fin: Promise.resolve() };
  const dire = (etape: string, details?: Record<string, unknown>) => {
    m.etape = etape;
    if (details) m.details = details;
  };
  m.fin = travail(dire).then(
    (film) => {
      m.film = film;
      m.fini = true;
    },
    (erreur) => {
      m.erreur = erreur;
      m.fini = true;
    },
  );
  montages.set(numero, m);
  // Un travail jamais récupéré est oublié après 24 h.
  setTimeout(() => montages.delete(numero), 24 * 3600_000).unref();
  return numero;
}

export function lancerMontage(input: MontageInput): string {
  return lancerTravail(() => monterFilm(input));
}

export function estUnMontage(numero: string) {
  return montages.has(numero);
}

/** Attend le montage au plus `attenteSecondes`. Renvoie le film s'il est prêt, sinon où il en est. */
export async function attendreMontage(numero: string, attenteSecondes: number) {
  const m = montages.get(numero);
  if (!m) return undefined;
  if (!m.fini && attenteSecondes > 0) {
    let minuterie: NodeJS.Timeout | undefined;
    const delai = Number.isFinite(attenteSecondes)
      ? new Promise<void>((r) => {
          minuterie = setTimeout(r, attenteSecondes * 1000);
        })
      : new Promise<void>(() => undefined);
    await Promise.race([m.fin, delai]);
    if (minuterie) clearTimeout(minuterie);
  }
  if (m.fini) {
    montages.delete(numero);
    if (m.erreur) throw m.erreur;
    return { pret: true as const, film: m.film! };
  }
  return {
    pret: false as const,
    info: {
      statut: "en_cours",
      type: "film",
      numero,
      ecoule_secondes: Math.round((Date.now() - m.debut) / 1000),
      ...(m.etape ? { etape: m.etape } : {}),
      ...(m.details ?? {}),
      message: m.etape
        ? "Le film se construit en arrière-plan : c’est normal que ce soit long."
        : "Le montage continue en arrière-plan (un film long, surtout en mode fluide, peut prendre quelques minutes).",
      prochaine_action: {
        outil: "recuperer_video",
        numero,
        attente_secondes: 100,
        consigne:
          "Rappelle recuperer_video avec ce numéro tant que statut = en_cours. Ne relance ni monter_film ni faire_film, et n’invente pas de résultat.",
      },
    },
  };
}
