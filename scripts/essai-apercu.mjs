// Essai : ComfyUI donne-t-il des aperçus PENDANT le calcul d'une vidéo, et peut-on l'arrêter ?
// Usage :  node scripts/essai-apercu.mjs "C:\chemin\image.png"
// Il lance un brouillon de 3 s, écoute ComfyUI pendant 70 s, garde les aperçus reçus
// dans le dossier apercus-essai/, puis ARRÊTE le calcul. Rien n'est gardé dans ComfyUI.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../dist/config.js";
import { fillWorkflow, frameCount, TAILLES, ETAPES_BROUILLON } from "../dist/local.js";

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const image = process.argv[2];
const methode = process.argv[3] ?? "latent2rgb"; // ou : auto, taesd, none
const ecoute = Number(process.argv[4] ?? 70);
if (!image) {
  console.log('Donne une image :  node scripts/essai-apercu.mjs "C:\\chemin\\image.png"');
  process.exit(1);
}
const dossier = path.join(racine, "apercus-essai");
await mkdir(dossier, { recursive: true });

const base = config.comfyUrl.replace(/\/$/, "");
const client = `essai-apercu-${Date.now()}`;
const dire = (...t) => console.log(...t);

// 1) On écoute ComfyUI.
const ws = new WebSocket(`${base.replace(/^http/, "ws")}/ws?clientId=${client}`);
ws.binaryType = "arraybuffer";
const recu = { textes: {}, binaires: [], progression: [] };
let etape = 0;
ws.addEventListener("message", (m) => {
  if (typeof m.data === "string") {
    const j = JSON.parse(m.data);
    recu.textes[j.type] = (recu.textes[j.type] ?? 0) + 1;
    if (j.type === "progress") {
      etape = j.data.value;
      recu.progression.push(`${j.data.value}/${j.data.max}`);
    }
    return;
  }
  const b = Buffer.from(m.data);
  const genre = b.readUInt32BE(0);
  const format = b.readUInt32BE(4);
  recu.binaires.push({ etape, genre, format, octets: b.length, secondes: Math.round((Date.now() - debut) / 1000) });
  const n = recu.binaires.length;
  const ext = format === 2 ? "png" : "jpg";
  // Les messages de genre 1 et 2 portent une image après 8 octets d'en-tête ; les autres sont gardés bruts.
  const nom = genre === 1 || genre === 2 ? `apercu-${String(n).padStart(3, "0")}-etape${etape}.${ext}` : `message-${n}-genre${genre}.bin`;
  writeFile(path.join(dossier, nom), genre === 1 || genre === 2 ? b.subarray(8) : b).catch(() => {});
});
await new Promise((ok, non) => {
  ws.addEventListener("open", ok);
  ws.addEventListener("error", () => non(new Error(`ComfyUI ne répond pas sur ${base}. Est-il démarré ?`)));
});

// 2) On prépare le même brouillon que l'outil.
const donnees = await readFile(image);
const form = new FormData();
form.append("image", new Blob([new Uint8Array(donnees)]), `essai-apercu${path.extname(image) || ".png"}`);
form.append("overwrite", "true");
const envoi = await fetch(`${base}/upload/image`, { method: "POST", body: form });
const { name } = await envoi.json();
const taille = TAILLES.vertical;
const workflow = fillWorkflow(JSON.parse(await readFile(config.comfyWorkflow, "utf8")), {
  __IMAGE__: name,
  __PROMPT__: "the character slowly raises one hand and waves, smooth motion",
  __NEGATIVE__: "static, blurry, low quality",
  __FRAMES__: frameCount(3, config.localFps),
  __FPS__: config.localFps,
  __SEED__: 321,
  __LARGEUR__: taille.largeur,
  __HAUTEUR__: taille.hauteur,
  __ETAPES__: ETAPES_BROUILLON,
});

const debut = Date.now();
const lance = await fetch(`${base}/prompt`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ prompt: workflow, client_id: client, extra_data: { preview_method: methode } }),
});
const reponse = await lance.json();
if (!lance.ok) {
  dire("ComfyUI a refusé le brouillon :", JSON.stringify(reponse).slice(0, 600));
  process.exit(1);
}
dire(`Brouillon lancé (méthode d'aperçu demandée : ${methode}). J'écoute ${ecoute} secondes…`);
await new Promise((ok) => setTimeout(ok, ecoute * 1000));

// 3) On arrête le calcul, et on vérifie que la file est vide.
const arret = await fetch(`${base}/interrupt`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ prompt_id: reponse.prompt_id }),
});
await new Promise((ok) => setTimeout(ok, 6000));
const file = await (await fetch(`${base}/queue`)).json();
const stats = await (await fetch(`${base}/system_stats`)).json().catch(() => null);
ws.close();

const parEtape = {};
for (const b of recu.binaires) parEtape[b.etape] = (parEtape[b.etape] ?? 0) + 1;
dire("\n===== RÉSULTAT (copie tout ça à Claude) =====");
dire(JSON.stringify({
  comfyui: stats?.system?.comfyui_version ?? "inconnue",
  arguments: stats?.system?.argv ?? null,
  methode_demandee: methode,
  messages_texte: recu.textes,
  progression: recu.progression.slice(0, 3).concat(recu.progression.length > 3 ? ["…", recu.progression.at(-1)] : []),
  apercus_recus: recu.binaires.length,
  apercus_par_etape: parEtape,
  premiers_apercus: recu.binaires.slice(0, 6),
  arret: { http: arret.status, en_cours_apres: file.queue_running?.length ?? "?", en_attente_apres: file.queue_pending?.length ?? "?" },
  dossier_apercus: dossier,
}, null, 1));
process.exit(0);
