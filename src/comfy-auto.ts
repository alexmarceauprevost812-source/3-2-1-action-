// Démarrage automatique de ComfyUI, en arrière-plan et sans fenêtre.
// Comme Tor dans OnionNav : si le moteur vidéo ne répond pas, l'outil le lance lui-même,
// attend qu'il soit prêt, puis l'arrête après un moment sans travail.
// Il n'arrête JAMAIS un ComfyUI qu'il n'a pas lancé lui-même (ex. Comfy Desktop ouvert à la main).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "./config.js";
import { ToolError } from "./errors.js";

export interface LancementComfy {
  source: string;
  python: string;
  args: string[];
  cwd: string;
}

export interface EnvComfy {
  plateforme: NodeJS.Platform;
  appData: string;
  localAppData: string;
  variables: Record<string, string | undefined>;
}

function envComfyActuel(): EnvComfy {
  const maison = os.homedir();
  return {
    plateforme: process.platform,
    appData: process.env.APPDATA || path.join(maison, "AppData", "Roaming"),
    localAppData: process.env.LOCALAPPDATA || path.join(maison, "AppData", "Local"),
    variables: process.env,
  };
}

function lireJson<T>(fichier: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(fichier, "utf8").replace(/^﻿/, "")) as T;
  } catch {
    return null;
  }
}

function portDe(url: string): string {
  try {
    const u = new URL(url);
    return u.port || (u.protocol === "https:" ? "443" : "80");
  } catch {
    return "8188";
  }
}

/** Découpe une ligne d'arguments en gardant les "morceaux entre guillemets". */
export function decouperArgs(ligne: string): string[] {
  const out: string[] = [];
  for (const m of ligne.matchAll(/"([^"]*)"|(\S+)/g)) out.push(m[1] ?? m[2]!);
  return out;
}

interface InstallationDesktop {
  id?: string;
  installPath?: string;
  status?: string;
  lastLaunchedAt?: number;
}

/**
 * Trouve comment lancer ComfyUI sur cet ordinateur, sans rien lancer.
 * 1. Réglages manuels dans .env (COMFYUI_PYTHON + COMFYUI_MAIN)
 * 2. Comfy Desktop récent (dossier « Comfy Desktop », installations autonomes)
 * 3. Ancienne application ComfyUI Desktop (config.json avec basePath)
 */
export function trouverLancementComfy(env: EnvComfy = envComfyActuel(), url = config.comfyUrl): LancementComfy | null {
  const port = portDe(url);
  const reseau = ["--listen", "127.0.0.1", "--port", port];
  const v = env.variables;

  const pythonManuel = v.COMFYUI_PYTHON?.trim();
  const mainManuel = v.COMFYUI_MAIN?.trim();
  if (pythonManuel && mainManuel) {
    return {
      source: "réglages .env (COMFYUI_PYTHON, COMFYUI_MAIN)",
      python: pythonManuel,
      args: [mainManuel, ...decouperArgs(v.COMFYUI_ARGS?.trim() ?? ""), ...reseau],
      cwd: path.dirname(mainManuel),
    };
  }
  if (env.plateforme !== "win32") return null;

  // Comfy Desktop récent
  const dossierDesktop = path.join(env.appData, "Comfy Desktop");
  const installations = lireJson<InstallationDesktop[]>(path.join(dossierDesktop, "installations.json"));
  if (Array.isArray(installations)) {
    const reglages = lireJson<{ autoLaunchOnStartup?: string; inputDir?: string; outputDir?: string }>(
      path.join(dossierDesktop, "settings.json"),
    ) ?? {};
    const valides = installations.filter((i) => i.installPath && (!i.status || i.status === "installed"));
    const choisie =
      valides.find((i) => i.id && i.id === reglages.autoLaunchOnStartup) ??
      [...valides].sort((a, b) => (b.lastLaunchedAt ?? 0) - (a.lastLaunchedAt ?? 0))[0];
    if (choisie?.installPath) {
      const python = path.join(choisie.installPath, "ComfyUI", ".venv", "Scripts", "python.exe");
      const main = path.join(choisie.installPath, "ComfyUI", "main.py");
      if (fs.existsSync(python) && fs.existsSync(main)) {
        const args = ["-s", main];
        const modeles = path.join(dossierDesktop, "instance-model-paths", `${choisie.id}.yaml`);
        if (choisie.id && fs.existsSync(modeles)) args.push("--extra-model-paths-config", modeles);
        if (reglages.inputDir) args.push("--input-directory", reglages.inputDir);
        if (reglages.outputDir) args.push("--output-directory", reglages.outputDir);
        return { source: "Comfy Desktop", python, args: [...args, ...reseau], cwd: choisie.installPath };
      }
    }
  }

  // Ancienne application ComfyUI Desktop
  const ancienne = lireJson<{ basePath?: string }>(path.join(env.appData, "ComfyUI", "config.json"));
  if (ancienne?.basePath) {
    const python = path.join(ancienne.basePath, ".venv", "Scripts", "python.exe");
    const mains = [
      path.join(env.localAppData, "Programs", "@comfyorgcomfyui-electron", "resources", "ComfyUI", "main.py"),
      path.join(env.localAppData, "Programs", "ComfyUI", "resources", "ComfyUI", "main.py"),
    ];
    const main = mains.find((m) => fs.existsSync(m));
    if (main && fs.existsSync(python)) {
      const args = ["-s", main, "--base-directory", ancienne.basePath];
      const modeles = path.join(env.appData, "ComfyUI", "extra_models_config.yaml");
      if (fs.existsSync(modeles)) args.push("--extra-model-paths-config", modeles);
      return { source: "ComfyUI Desktop (ancienne version)", python, args: [...args, ...reseau], cwd: ancienne.basePath };
    }
  }
  return null;
}

// ---------- Réglages ----------

function oui(valeur: string | undefined, parDefaut: boolean): boolean {
  if (valeur === undefined || valeur.trim() === "") return parDefaut;
  return ["oui", "o", "1", "true", "yes", "on"].includes(valeur.trim().toLowerCase());
}

export const reglagesAuto = {
  get actif() {
    return oui(process.env.COMFYUI_DEMARRAGE_AUTO, true);
  },
  get attenteMaxMs() {
    return Number.parseFloat(process.env.COMFYUI_DEMARRAGE_MAX_S || "180") * 1000;
  },
  get arretInactifMs() {
    return Number.parseFloat(process.env.COMFYUI_ARRET_INACTIF_MIN || "20") * 60_000;
  },
};

function urlLocale(url: string): boolean {
  try {
    return ["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** Ce que verifier_configuration montre. */
export function etatDemarrageAuto() {
  if (!reglagesAuto.actif) return { actif: false, raison: "COMFYUI_DEMARRAGE_AUTO=non" };
  if (!urlLocale(config.comfyUrl)) return { actif: false, raison: "ComfyUI n'est pas sur cet ordinateur" };
  const lancement = trouverLancementComfy();
  return {
    actif: Boolean(lancement),
    trouve: lancement ? lancement.source : "aucune installation de ComfyUI trouvée",
    lance_par_l_outil: enfant !== null,
    arret_apres_inactivite_min: reglagesAuto.arretInactifMs > 0 ? reglagesAuto.arretInactifMs / 60_000 : "jamais",
  };
}

// ---------- Démarrage / arrêt ----------

let enfant: ChildProcess | null = null;
let demarrageEnCours: Promise<boolean> | null = null;
let minuterieInactivite: NodeJS.Timeout | null = null;
let fichierJournal = "";

async function repond(url: string, delaiMs = 2000): Promise<boolean> {
  try {
    const r = await fetch(new URL("/system_stats", url), { signal: AbortSignal.timeout(delaiMs) });
    return r.ok;
  } catch {
    return false;
  }
}

function fermerEnfant() {
  const e = enfant;
  enfant = null;
  if (minuterieInactivite) clearTimeout(minuterieInactivite);
  minuterieInactivite = null;
  if (!e?.pid || e.exitCode !== null) return;
  if (process.platform === "win32") {
    // /T : ferme aussi les petits programmes que ComfyUI a lancés.
    spawnSync("taskkill", ["/pid", String(e.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } else {
    e.kill();
  }
}

let nettoyageInstalle = false;
function installerNettoyage() {
  if (nettoyageInstalle) return;
  nettoyageInstalle = true;
  // Quand l'IA ferme l'outil, le ComfyUI qu'on a lancé s'arrête avec lui.
  process.once("exit", fermerEnfant);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => {
      fermerEnfant();
      process.exit(0);
    });
  }
}

/**
 * Mode stdio seulement : quand l'IA coupe la connexion (souvent le cas sur Windows),
 * on ferme aussi le ComfyUI que l'outil a lancé.
 */
export function arreterComfyALaDeconnexion(entree: NodeJS.ReadableStream = process.stdin) {
  entree.once("close", fermerEnfant);
  entree.once("end", fermerEnfant);
}

/** À appeler à chaque échange avec ComfyUI : repousse l'arrêt automatique. */
export function noterActiviteComfy() {
  if (!enfant || reglagesAuto.arretInactifMs <= 0) return;
  if (minuterieInactivite) clearTimeout(minuterieInactivite);
  minuterieInactivite = setTimeout(() => void arreterSiInactif(), reglagesAuto.arretInactifMs);
  minuterieInactivite.unref();
}

async function arreterSiInactif() {
  if (!enfant) return;
  // Ne coupe jamais une vidéo en cours de calcul.
  try {
    const r = await fetch(new URL("/queue", config.comfyUrl), { signal: AbortSignal.timeout(5000) });
    const file = (await r.json()) as { queue_running?: unknown[]; queue_pending?: unknown[] };
    if ((file.queue_running?.length ?? 0) + (file.queue_pending?.length ?? 0) > 0) {
      noterActiviteComfy();
      return;
    }
  } catch {
    // ComfyUI ne répond plus : on le ferme quand même.
  }
  fermerEnfant();
}

function finDuJournal(): string {
  try {
    const lignes = fs.readFileSync(fichierJournal, "utf8").trim().split(/\r?\n/);
    return lignes.slice(-6).join("\n");
  } catch {
    return "";
  }
}

/**
 * Lance ComfyUI en arrière-plan s'il ne répond pas et qu'on sait comment le lancer.
 * Renvoie true si ComfyUI répond au retour. Plusieurs appels en même temps partagent le même démarrage.
 */
export async function demarrerComfySiBesoin(): Promise<boolean> {
  if (!reglagesAuto.actif || !urlLocale(config.comfyUrl)) return false;
  if (await repond(config.comfyUrl)) return true;
  if (demarrageEnCours) return demarrageEnCours;

  const lancement = trouverLancementComfy();
  if (!lancement) return false;

  demarrageEnCours = (async () => {
    try {
      fichierJournal = path.join(os.tmpdir(), "3-2-1-action-comfyui.log");
      const journal = fs.openSync(fichierJournal, "w");
      installerNettoyage();
      const e = spawn(lancement.python, lancement.args, {
        cwd: lancement.cwd,
        windowsHide: true,
        stdio: ["ignore", journal, journal],
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      });
      fs.closeSync(journal);
      enfant = e;
      const etat: { sortie: number | null } = { sortie: null };
      e.once("exit", (code) => {
        etat.sortie = code ?? -1;
        if (enfant === e) enfant = null;
      });
      e.once("error", () => {
        etat.sortie = -1;
        if (enfant === e) enfant = null;
      });

      const limite = Date.now() + reglagesAuto.attenteMaxMs;
      while (Date.now() < limite) {
        if (etat.sortie !== null) {
          throw new ToolError(
            `ComfyUI s'est arrêté pendant son démarrage automatique (${lancement.source}). ` +
              `Ouvre Comfy Desktop à la main pour voir l'erreur. Fin du journal (${fichierJournal}) :\n${finDuJournal()}`,
          );
        }
        if (await repond(config.comfyUrl, 1500)) {
          noterActiviteComfy();
          return true;
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
      fermerEnfant();
      throw new ToolError(
        `ComfyUI n'a pas fini de démarrer en ${Math.round(reglagesAuto.attenteMaxMs / 1000)} secondes. ` +
          `Ouvre Comfy Desktop à la main, ou augmente COMFYUI_DEMARRAGE_MAX_S dans .env. Journal : ${fichierJournal}`,
      );
    } finally {
      demarrageEnCours = null;
    }
  })();
  return demarrageEnCours;
}
