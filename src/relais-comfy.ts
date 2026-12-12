// Petit programme lancé par comfy-auto.ts sur Windows. Il vit HORS du groupe de processus de l'IA
// (voir lancerHorsDuJob) : il démarre ComfyUI sans fenêtre, s'arrête en même temps que lui, et
// l'arrête après un moment sans travail même si l'outil, lui, a été fermé entre-temps.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface ReglagesRelais {
  programme: string;
  args: string[];
  journal: string;
  url: string;
  /** L'outil touche ce fichier à chaque échange avec ComfyUI : sa date dit la dernière activité. */
  fichierPid: string;
  dossierTaches: string;
  /** 0 = ne jamais arrêter. */
  arretInactifMs: number;
  verifierMs: number;
}

const GARDER_TACHE_MS = 2 * 3600_000;

/** Même règle que l'outil : une vidéo lancée il y a moins de 2 h et pas récupérée garde ComfyUI ouvert. */
function tacheRecente(dossier: string) {
  try {
    return fs
      .readdirSync(dossier)
      .some((f) => f.endsWith(".json") && Date.now() - fs.statSync(path.join(dossier, f)).mtimeMs < GARDER_TACHE_MS);
  } catch {
    return false;
  }
}

async function fileVide(url: string) {
  try {
    const r = await fetch(new URL("/queue", url), { signal: AbortSignal.timeout(10_000) });
    const file = (await r.json()) as { queue_running?: unknown[]; queue_pending?: unknown[] };
    return (file.queue_running?.length ?? 0) + (file.queue_pending?.length ?? 0) === 0;
  } catch {
    return false; // ComfyUI démarre ou est très occupé : dans le doute, on ne coupe rien.
  }
}

function demarrer(r: ReglagesRelais) {
  const journal = fs.openSync(r.journal, "w");
  const e = spawn(r.programme, r.args, { windowsHide: true, stdio: ["ignore", journal, journal] });
  e.once("exit", (code) => process.exit(code ?? 1));
  e.once("error", (err) => {
    fs.writeSync(journal, `${String(err)}\n`);
    process.exit(1);
  });
  if (r.arretInactifMs <= 0) return;

  let derniereActivite = Date.now();
  setInterval(async () => {
    try {
      derniereActivite = Math.max(derniereActivite, fs.statSync(r.fichierPid).mtimeMs);
    } catch {
      // fichier absent : on garde la dernière date connue
    }
    if (!(await fileVide(r.url)) || tacheRecente(r.dossierTaches)) derniereActivite = Date.now();
    if (Date.now() - derniereActivite < r.arretInactifMs) return;
    try {
      const note = JSON.parse(fs.readFileSync(r.fichierPid, "utf8")) as { pid?: number };
      if (note.pid === process.pid) fs.unlinkSync(r.fichierPid);
    } catch {
      // déjà absent
    }
    // /T : ferme aussi les petits programmes que ComfyUI a lancés.
    if (e.pid) spawnSync("taskkill", ["/pid", String(e.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    process.exit(0);
  }, r.verifierMs);
}

demarrer(JSON.parse(Buffer.from(process.argv[2] ?? "", "base64url").toString("utf8")) as ReglagesRelais);
