import { randomUUID } from "node:crypto";
import { monterFilm, type MontageInput } from "./montage.js";

/**
 * Suivi des montages longs. Un film d'une minute en mode fluide peut prendre plusieurs minutes,
 * et certaines IA abandonnent un outil qui ne répond pas après environ une minute. Le montage
 * continue donc en arrière-plan, et l'IA vient le chercher avec recuperer_video et son numéro.
 * (Le montage tourne dans l'outil lui-même : si l'outil redémarre, il faut le relancer.)
 */
type Film = Awaited<ReturnType<typeof monterFilm>>;
type Montage = { debut: number; fini: boolean; film?: Film; erreur?: unknown; fin: Promise<void> };

const montages = new Map<string, Montage>();

export function lancerMontage(input: MontageInput): string {
  const numero = randomUUID().replace(/-/g, "").slice(0, 12);
  const m: Montage = { debut: Date.now(), fini: false, fin: Promise.resolve() };
  m.fin = monterFilm(input).then(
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
  // Un montage jamais récupéré est oublié après 24 h.
  setTimeout(() => montages.delete(numero), 24 * 3600_000).unref();
  return numero;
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
      message:
        "Le montage continue en arrière-plan (un film long, surtout en mode fluide, peut prendre quelques minutes).",
      prochaine_action: {
        outil: "recuperer_video",
        numero,
        attente_secondes: 100,
        consigne:
          "Rappelle recuperer_video avec ce numéro tant que statut = en_cours. Ne relance pas monter_film et n’invente pas de résultat.",
      },
    },
  };
}
