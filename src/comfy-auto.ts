// Démarrage automatique de ComfyUI, en arrière-plan et sans fenêtre.
// Comme Tor dans OnionNav : si le moteur vidéo ne répond pas, l'outil le lance lui-même,
// attend qu'il soit prêt, puis l'arrête après un moment sans travail.
// Il n'arrête JAMAIS un ComfyUI qu'il n'a pas lancé lui-même (ex. Comfy Desktop ouvert à la main).
import { execFile, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { config } from "./config.js";
import { ToolError } from "./errors.js";
import type { ReglagesRelais } from "./relais-comfy.js";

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
    lance_par_l_outil: Boolean(enfant?.vivant()) || pidAdopte !== null,
    arret_apres_inactivite_min: reglagesAuto.arretInactifMs > 0 ? reglagesAuto.arretInactifMs / 60_000 : "jamais",
  };
}

// ---------- Démarrage / arrêt ----------

/** Le programme lancé par l'outil : ComfyUI lui-même, ou son relais sur Windows. */
interface Lance {
  pid: number;
  programme: string;
  vivant: () => boolean;
  tuer: () => void;
}
let enfant: Lance | null = null;
/** ComfyUI lancé par un ancien processus de l'outil, repris par celui-ci (voir adopterComfy). */
let pidAdopte: number | null = null;
let adoptionTentee = false;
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

// Le numéro (PID) du ComfyUI lancé par l'outil est noté dans un petit fichier. Si l'outil redémarre
// pendant qu'une vidéo se calcule, on laisse ComfyUI tourner, et le nouveau processus de l'outil
// le « reprend » grâce à ce fichier : il pourra l'arrêter plus tard, quand il n'y aura plus de travail.
function fichierPid() {
  let port = "8188";
  try {
    port = new URL(config.comfyUrl).port || "80";
  } catch {
    // adresse invalide : on garde le nom par défaut
  }
  return path.join(os.tmpdir(), `3-2-1-action-comfyui-${port}.pid`);
}

function noterPid(pid: number, programme: string) {
  try {
    fs.writeFileSync(fichierPid(), JSON.stringify({ pid, url: config.comfyUrl, programme }), "utf8");
  } catch {
    // Pas grave : ComfyUI ne sera simplement pas repris après un redémarrage de l'outil.
  }
}

function oublierPid() {
  try {
    fs.unlinkSync(fichierPid());
  } catch {
    // déjà absent
  }
}

/** Vrai si le processus `pid` existe encore et s'appelle bien comme le programme qu'on avait lancé. */
function estNotreProcessus(pid: number, programme: string): boolean {
  try {
    if (process.platform === "win32") {
      const r = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { windowsHide: true, encoding: "utf8" });
      return (r.stdout ?? "").toLowerCase().includes(programme.toLowerCase());
    }
    const r = spawnSync("ps", ["-p", String(pid), "-o", "args="], { encoding: "utf8" });
    return (r.stdout ?? "").includes(programme);
  } catch {
    return false;
  }
}

/** Reprend un ComfyUI laissé en marche par un ancien processus de l'outil (une seule tentative). */
function adopterComfy() {
  if (adoptionTentee || enfant) return;
  adoptionTentee = true;
  try {
    const note = JSON.parse(fs.readFileSync(fichierPid(), "utf8")) as { pid?: number; url?: string; programme?: string };
    if (!note.pid || !note.programme || note.url !== config.comfyUrl) return;
    if (estNotreProcessus(note.pid, note.programme)) pidAdopte = note.pid;
    else oublierPid();
  } catch {
    // pas de fichier : rien à reprendre
  }
}

function fermerEnfant() {
  const e = enfant;
  const adopte = pidAdopte;
  enfant = null;
  pidAdopte = null;
  if (minuterieInactivite) clearTimeout(minuterieInactivite);
  minuterieInactivite = null;
  // Le nom est revérifié : Windows peut redonner le numéro d'un programme fini à un autre.
  const pid = e?.vivant() && estNotreProcessus(e.pid, e.programme) ? e.pid : adopte;
  if (!pid) return;
  oublierPid();
  if (process.platform === "win32") {
    // /T : ferme aussi les petits programmes que ComfyUI a lancés.
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } else if (e) {
    e.tuer();
  } else {
    try {
      process.kill(pid);
    } catch {
      // déjà arrêté
    }
  }
}

/** Dit s'il faut laisser ComfyUI en marche (une vidéo en calcul ou pas encore récupérée). */
let garderComfy: () => boolean = () => false;
export function definirGarderComfy(fn: () => boolean) {
  garderComfy = fn;
}

/**
 * Ferme ComfyUI quand l'outil s'arrête, SAUF s'il reste une vidéo en calcul ou pas encore récupérée :
 * sinon la vidéo serait perdue. Le prochain processus de l'outil reprendra ce ComfyUI (adopterComfy).
 */
function fermerSiLibre() {
  let garder = false;
  try {
    garder = garderComfy();
  } catch {
    garder = false;
  }
  if (!garder) fermerEnfant();
}

let nettoyageInstalle = false;
function installerNettoyage() {
  if (nettoyageInstalle) return;
  nettoyageInstalle = true;
  // Quand l'IA ferme l'outil, le ComfyUI qu'on a lancé s'arrête avec lui.
  process.once("exit", fermerSiLibre);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => {
      fermerSiLibre();
      process.exit(0);
    });
  }
}

/**
 * Mode stdio seulement : quand l'IA coupe la connexion (souvent le cas sur Windows),
 * on ferme aussi le ComfyUI que l'outil a lancé — sauf s'il reste une vidéo à finir ou à récupérer.
 */
export function arreterComfyALaDeconnexion(entree: NodeJS.ReadableStream = process.stdin) {
  entree.once("close", fermerSiLibre);
  entree.once("end", fermerSiLibre);
}

/** À appeler à chaque échange avec ComfyUI : repousse l'arrêt automatique. */
export function noterActiviteComfy() {
  adopterComfy();
  if ((!enfant && !pidAdopte) || reglagesAuto.arretInactifMs <= 0) return;
  try {
    const maintenant = new Date();
    fs.utimesSync(fichierPid(), maintenant, maintenant); // le relais lit cette date (voir relais-comfy.ts)
  } catch {
    // pas grave
  }
  if (minuterieInactivite) clearTimeout(minuterieInactivite);
  minuterieInactivite = setTimeout(() => void arreterSiInactif(), reglagesAuto.arretInactifMs);
  minuterieInactivite.unref();
}

async function arreterSiInactif() {
  if (!enfant && !pidAdopte) return;
  // Ne coupe jamais une vidéo en cours de calcul, ni une vidéo finie que l'IA n'a pas encore récupérée.
  try {
    if (garderComfy()) {
      noterActiviteComfy();
      return;
    }
  } catch {
    // on continue avec la vérification de la file
  }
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

// ComfyUI doit survivre à la fermeture de l'IA quand une vidéo se calcule. Sur Windows, l'application
// Claude garde tous ses programmes, et ceux qu'ils lancent, dans un même « job » (groupe de processus) :
// « detached: true » ne suffit pas pour en sortir. On demande donc à Windows (WMI) de créer le relais :
// il n'a alors ni le même groupe, ni le même parent que l'outil.
const CREATION_WMI = `
$ErrorActionPreference = 'Stop'
$ligne = $env:RELAIS_LIGNE; $dossier = $env:RELAIS_DOSSIER
Remove-Item Env:RELAIS_LIGNE, Env:RELAIS_DOSSIER
$variables = [string[]](Get-ChildItem Env: | ForEach-Object { $_.Name + '=' + $_.Value })
# 0x01000000 = sortir du job, 0x8 = sans console ; ShowWindow 0 = caché
$options = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0; CreateFlags = [uint32]0x01000008; EnvironmentVariables = $variables }
$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $ligne; CurrentDirectory = $dossier; ProcessStartupInformation = $options }
if ($r.ReturnValue -ne 0) { throw ('Win32_Process.Create : ' + $r.ReturnValue) }
[Console]::Out.Write('PID=' + $r.ProcessId)
`;

function cheminRelais() {
  const aCote = fileURLToPath(new URL("./relais-comfy.js", import.meta.url));
  // Lancé avec tsx (src/), le relais compilé est dans dist/.
  return fs.existsSync(aCote) ? aCote : fileURLToPath(new URL("../dist/relais-comfy.js", import.meta.url));
}

function pidVivant(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function lancerHorsDuJob(lancement: LancementComfy): Promise<Lance> {
  const reglages: ReglagesRelais = {
    programme: lancement.python,
    args: lancement.args,
    journal: fichierJournal,
    url: config.comfyUrl,
    fichierPid: fichierPid(),
    dossierTaches: path.join(config.outputDir, ".taches"),
    arretInactifMs: reglagesAuto.arretInactifMs,
    verifierMs: Math.max(500, Math.min(60_000, reglagesAuto.arretInactifMs / 4)),
  };
  const ligne = `"${process.execPath}" "${cheminRelais()}" ${Buffer.from(JSON.stringify(reglages)).toString("base64url")}`;
  const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const { stdout } = await promisify(execFile)(
    powershell,
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(CREATION_WMI, "utf16le").toString("base64")],
    {
      windowsHide: true,
      timeout: 30_000,
      env: { ...process.env, PYTHONIOENCODING: "utf-8", ELECTRON_RUN_AS_NODE: "1", RELAIS_LIGNE: ligne, RELAIS_DOSSIER: lancement.cwd },
    },
  );
  const pid = Number(/PID=(\d+)/.exec(stdout)?.[1]);
  if (!pid) throw new Error("Windows n'a pas donné le numéro du relais de ComfyUI.");
  return { pid, programme: path.basename(process.execPath), vivant: () => pidVivant(pid), tuer: () => process.kill(pid) };
}

function lancerDirectement(lancement: LancementComfy): Lance {
  const journal = fs.openSync(fichierJournal, "w");
  const e = spawn(lancement.python, lancement.args, {
    cwd: lancement.cwd,
    windowsHide: true,
    stdio: ["ignore", journal, journal],
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  fs.closeSync(journal);
  let fini = false;
  e.once("exit", () => (fini = true));
  e.once("error", () => (fini = true));
  return { pid: e.pid ?? 0, programme: path.basename(lancement.python), vivant: () => !fini && Boolean(e.pid), tuer: () => void e.kill() };
}

async function lancerProgramme(lancement: LancementComfy): Promise<Lance> {
  if (process.platform !== "win32") return lancerDirectement(lancement);
  try {
    return await lancerHorsDuJob(lancement);
  } catch (error) {
    // PowerShell ou WMI bloqué : ComfyUI démarre quand même, mais il se fermera avec l'IA.
    console.error(`[3-2-1-action] ComfyUI lancé sans relais : il se fermera en même temps que l'IA (${String(error).split("\n")[0]}).`);
    return lancerDirectement(lancement);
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
      installerNettoyage();
      const e = await lancerProgramme(lancement);
      enfant = e;
      if (e.pid) noterPid(e.pid, e.programme);

      const limite = Date.now() + reglagesAuto.attenteMaxMs;
      while (Date.now() < limite) {
        if (!e.vivant()) {
          if (enfant === e) enfant = null;
          oublierPid();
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
