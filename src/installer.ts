// 3, 2, 1… Action ! — créé par Alex Marceau Prevost. Licence MIT (voir LICENSE).
// Installateur : branche 3-2-1-action dans les IA trouvées sur l'ordinateur.
// Il ne change RIEN sans permission :
//   - dans un terminal, il demande « oui / non » pour chaque IA ;
//   - lancé par une IA (pas de terminal interactif), il montre seulement le plan,
//     et l'IA doit relancer avec --pour <ia,...> après avoir eu le « oui » de l'utilisateur.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export const NOM_SERVEUR = "3-2-1-action";

export type FormatConfig = "json" | "toml";

export interface ClientIA {
  id: string;
  nom: string;
  fichier: string;
  format: FormatConfig;
  /** Le logiciel semble installé (son dossier existe). */
  present: boolean;
  /** 3-2-1-action est déjà branché dans ce fichier. */
  dejaBranche: boolean;
}

export interface Environnement {
  plateforme: NodeJS.Platform;
  maison: string;
  appData?: string;
  localAppData?: string;
}

export function environnementActuel(): Environnement {
  return {
    plateforme: process.platform,
    maison: os.homedir(),
    appData: process.env.APPDATA,
    localAppData: process.env.LOCALAPPDATA,
  };
}

export function racineProjet(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

/**
 * Ce qu'on écrit dans la configuration de chaque IA.
 * Pas de « cwd » : l'outil trouve .env, workflows et voix à partir de son propre dossier,
 * et certaines IA refusent les réglages qu'elles ne connaissent pas.
 */
/** IA qui refusent une image ou une vidéo dans la réponse d'un outil (« invalid request »). */
const IA_SANS_MEDIA_DANS_CHAT = new Set(["kimi", "kimi-work"]);

export function entreeServeur(
  racine: string,
  node: string = process.execPath,
  idIA?: string,
  maison: string = os.homedir(),
) {
  // Dossier de sortie écrit en entier : certaines IA lancent l'outil avec un autre dossier personnel.
  const env: Record<string, string> = { SORTIE_VIDEOS: path.join(maison, "Videos", "3-2-1-action") };
  if (idIA && IA_SANS_MEDIA_DANS_CHAT.has(idIA)) {
    env.IMAGE_DANS_CHAT = "non";
    env.VIDEO_DANS_CHAT_MAX_MB = "0";
  }
  return {
    // Chemin complet de Node : certaines IA (ex. Kimi Work) ne trouvent pas « node » tout seul.
    command: node,
    args: [path.join(racine, "dist", "index.js")],
    env,
  };
}

interface Candidat {
  id: string;
  nom: string;
  format: FormatConfig;
  /** Fichiers possibles, du plus probable au moins probable. */
  fichiers: string[];
  /** Dossier dont la présence montre que le logiciel est installé. */
  dossierPreuve: (fichier: string) => string;
}

function candidats(env: Environnement): Candidat[] {
  const { maison, plateforme } = env;
  const appData = env.appData || path.join(maison, "AppData", "Roaming");
  const localAppData = env.localAppData || path.join(maison, "AppData", "Local");

  const claude: string[] = [];
  if (plateforme === "win32") {
    // Version Microsoft Store : dossier Claude-Data\claude_xxxx
    const data = path.join(localAppData, "Claude-Data");
    try {
      for (const nom of fs.readdirSync(data)) {
        if (nom.startsWith("claude_")) claude.push(path.join(data, nom, "claude_desktop_config.json"));
      }
    } catch {
      // pas de version Store
    }
    claude.push(path.join(appData, "Claude", "claude_desktop_config.json"));
  } else if (plateforme === "darwin") {
    claude.push(path.join(maison, "Library", "Application Support", "Claude", "claude_desktop_config.json"));
  } else {
    claude.push(path.join(maison, ".config", "Claude", "claude_desktop_config.json"));
  }

  // Kimi Work garde sa config MCP dans son propre dossier, pas dans ~/.kimi-code.
  const dossierKimiDesktop =
    plateforme === "win32"
      ? path.join(appData, "kimi-desktop")
      : plateforme === "darwin"
        ? path.join(maison, "Library", "Application Support", "kimi-desktop")
        : path.join(maison, ".config", "kimi-desktop");

  return [
    {
      id: "claude",
      nom: "Claude (application de bureau)",
      format: "json",
      fichiers: claude,
      dossierPreuve: (f) => path.dirname(f),
    },
    {
      id: "kimi",
      nom: "Kimi Code (terminal kimi et application Kimi Code)",
      format: "json",
      fichiers: [path.join(maison, ".kimi-code", "mcp.json")],
      dossierPreuve: (f) => path.dirname(f),
    },
    {
      id: "kimi-work",
      nom: "Kimi Work (mode Work de l'application Kimi)",
      format: "json",
      fichiers: [path.join(dossierKimiDesktop, "daimon-share", "daimon", "runtime", "kimi-code", "home", "mcp.json")],
      dossierPreuve: (f) => path.dirname(f),
    },
    {
      id: "codex",
      nom: "ChatGPT Codex (application et terminal)",
      format: "toml",
      fichiers: [path.join(maison, ".codex", "config.toml")],
      dossierPreuve: (f) => path.dirname(f),
    },
    {
      id: "cursor",
      nom: "Cursor",
      format: "json",
      fichiers: [path.join(maison, ".cursor", "mcp.json")],
      dossierPreuve: (f) => path.dirname(f),
    },
  ];
}

/** Trouve les IA installées et dit si 3-2-1-action y est déjà. */
export function detecterIA(env: Environnement = environnementActuel()): ClientIA[] {
  return candidats(env).map((c) => {
    const existant = c.fichiers.find((f) => fs.existsSync(f));
    const fichier = existant ?? c.fichiers.find((f) => fs.existsSync(c.dossierPreuve(f))) ?? c.fichiers[0]!;
    const present = fs.existsSync(c.dossierPreuve(fichier));
    let dejaBranche = false;
    if (existant) {
      try {
        const texte = fs.readFileSync(existant, "utf8");
        dejaBranche =
          c.format === "json"
            ? Boolean(lireJson(texte).mcpServers?.[NOM_SERVEUR])
            : trouverSectionToml(texte) !== null;
      } catch {
        dejaBranche = false;
      }
    }
    return { id: c.id, nom: c.nom, fichier, format: c.format, present, dejaBranche };
  });
}

// ---------- JSON ----------

type ConfigJson = { mcpServers?: Record<string, unknown> } & Record<string, unknown>;

function lireJson(texte: string): ConfigJson {
  const propre = texte.replace(/^\uFEFF/, "").trim();
  if (!propre) return {};
  const valeur = JSON.parse(propre) as unknown;
  if (!valeur || typeof valeur !== "object" || Array.isArray(valeur)) {
    throw new Error("le fichier ne contient pas un objet JSON");
  }
  return valeur as ConfigJson;
}

/** Ajoute (ou remplace) 3-2-1-action en gardant tous les autres serveurs. */
export function fusionnerJson(texte: string, racine: string, idIA?: string): string {
  const config = lireJson(texte);
  const serveurs =
    config.mcpServers && typeof config.mcpServers === "object" && !Array.isArray(config.mcpServers)
      ? config.mcpServers
      : {};
  config.mcpServers = { ...serveurs, [NOM_SERVEUR]: entreeServeur(racine, undefined, idIA) };
  return JSON.stringify(config, null, 2) + "\n";
}

// ---------- TOML (Codex) ----------

const ENTETE_TOML = /^\s*\[\s*mcp_servers\s*\.\s*(?:"3-2-1-action"|'3-2-1-action'|3-2-1-action)\s*\]\s*$/;
const AUTRE_ENTETE = /^\s*\[/;

/** Début et fin (exclus) des lignes de la section [mcp_servers.3-2-1-action]. */
function trouverSectionToml(texte: string): { debut: number; fin: number } | null {
  const lignes = texte.split(/\r?\n/);
  const debut = lignes.findIndex((l) => ENTETE_TOML.test(l));
  if (debut < 0) return null;
  let fin = debut + 1;
  while (fin < lignes.length && !AUTRE_ENTETE.test(lignes[fin]!)) fin++;
  return { debut, fin };
}

/** Chaîne TOML littérale ('...') : pas d'échappement, parfait pour C:\chemins. */
function chaineToml(valeur: string): string {
  if (!valeur.includes("'") && !/[\r\n]/.test(valeur)) return `'${valeur}'`;
  return JSON.stringify(valeur);
}

export function fusionnerToml(texte: string, racine: string, idIA?: string): string {
  const e = entreeServeur(racine, undefined, idIA);
  const envToml = Object.entries(e.env)
    .map(([k, v]) => `${k} = ${chaineToml(v)}`)
    .join(", ");
  const section = [
    `[mcp_servers."${NOM_SERVEUR}"]`,
    `command = ${chaineToml(e.command)}`,
    `args = [${e.args.map(chaineToml).join(", ")}]`,
    `env = { ${envToml} }`,
  ];
  const lignes = texte.replace(/^\uFEFF/, "").split(/\r?\n/);
  const trouve = trouverSectionToml(texte.replace(/^\uFEFF/, ""));
  if (trouve) {
    lignes.splice(trouve.debut, trouve.fin - trouve.debut, ...section, "");
  } else {
    while (lignes.length && lignes[lignes.length - 1]!.trim() === "") lignes.pop();
    if (lignes.length) lignes.push("");
    lignes.push(...section, "");
  }
  while (lignes.length > 1 && lignes[lignes.length - 1] === "" && lignes[lignes.length - 2] === "") lignes.pop();
  return lignes.join("\n");
}

// ---------- Écriture ----------

export interface ResultatBranchement {
  id: string;
  fichier: string;
  sauvegarde: string | null;
}

/** Branche 3-2-1-action dans une IA, avec une sauvegarde du fichier avant de le changer. */
export function brancher(client: ClientIA, racine: string, maintenant = new Date()): ResultatBranchement {
  const existe = fs.existsSync(client.fichier);
  const ancien = existe ? fs.readFileSync(client.fichier, "utf8") : "";
  // On vérifie le nouveau contenu AVANT de toucher au disque : un fichier illisible n'est jamais écrasé.
  const nouveau =
    client.format === "json" ? fusionnerJson(ancien, racine, client.id) : fusionnerToml(ancien, racine, client.id);

  let sauvegarde: string | null = null;
  if (existe) {
    const horodatage = maintenant.toISOString().replace(/[:.]/g, "-");
    sauvegarde = `${client.fichier}.sauvegarde-${horodatage}`;
    fs.copyFileSync(client.fichier, sauvegarde);
  } else {
    fs.mkdirSync(path.dirname(client.fichier), { recursive: true });
  }
  fs.writeFileSync(client.fichier, nouveau, "utf8");
  return { id: client.id, fichier: client.fichier, sauvegarde };
}

// ---------- Vérifications ----------

export interface Verification {
  nom: string;
  ok: boolean;
  detail: string;
}

export function verifierPrerequis(racine: string): Verification[] {
  const majeur = Number(process.versions.node.split(".")[0]);
  const nodeOk = majeur >= 22;
  const dist = path.join(racine, "dist", "index.js");
  const envFichier = path.join(racine, ".env");
  return [
    {
      nom: "Node.js 22 ou plus",
      ok: nodeOk,
      detail: nodeOk ? `v${process.versions.node}` : `v${process.versions.node} : installe Node.js 22 LTS ou plus récent`,
    },
    {
      nom: "Outil compilé (dist/index.js)",
      ok: fs.existsSync(dist),
      detail: fs.existsSync(dist) ? "présent" : "lance d'abord : npm ci puis npm run build",
    },
    {
      nom: "Fichier de réglages .env",
      ok: fs.existsSync(envFichier),
      detail: fs.existsSync(envFichier)
        ? "présent (son contenu n'est jamais affiché)"
        : "absent : copie .env.example vers .env (mode local gratuit par défaut)",
    },
  ];
}

/** Démarre l'outil comme le ferait une IA et appelle verifier_configuration. */
export async function testerOutil(racine: string): Promise<{ ok: boolean; detail: string }> {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(racine, "dist", "index.js")],
    cwd: racine,
    env: { ...(process.env as Record<string, string>), ELECTRON_RUN_AS_NODE: "1" },
    stderr: "ignore",
  });
  const client = new Client({ name: "installateur-3-2-1-action", version: "1.0.0" });
  try {
    await client.connect(transport);
    const outils = await client.listTools();
    const reponse = (await client.callTool({ name: "verifier_configuration", arguments: {} })) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const texte = reponse.content?.find((c) => c.type === "text")?.text ?? "{}";
    const statut = JSON.parse(texte) as {
      moteur_video?: string;
      animation_locale?: { comfyui?: string };
      demarrage_auto_comfyui?: { actif?: boolean; trouve?: string };
    };
    let comfy = "";
    if (statut.moteur_video === "local" && statut.animation_locale?.comfyui) {
      const auto = statut.demarrage_auto_comfyui;
      comfy = (await comfyRepond(statut.animation_locale.comfyui))
        ? " · ComfyUI répond"
        : auto?.actif
          ? ` · ComfyUI est éteint : il démarrera tout seul à la première vidéo (${auto.trouve})`
          : " · ComfyUI ne répond pas (ouvre Comfy Desktop avant de faire une vidéo)";
    }
    return {
      ok: true,
      detail: `${outils.tools.length} outils · moteur vidéo : ${statut.moteur_video ?? "?"}${comfy}`,
    };
  } catch (erreur) {
    return { ok: false, detail: erreur instanceof Error ? erreur.message : String(erreur) };
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function comfyRepond(url: string): Promise<boolean> {
  try {
    const r = await fetch(new URL("/system_stats", url), { signal: AbortSignal.timeout(3000) });
    return r.ok;
  } catch {
    return false;
  }
}

// ---------- Ligne de commande ----------

interface Options {
  liste: boolean;
  pour: string[] | null;
  tester: boolean;
  aide: boolean;
}

export function lireOptions(argv: string[]): Options {
  const o: Options = { liste: false, pour: null, tester: true, aide: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--liste" || a === "--plan") o.liste = true;
    else if (a === "--sans-test") o.tester = false;
    else if (a === "--aide" || a === "-h" || a === "--help") o.aide = true;
    else if (a === "--pour") o.pour = (argv[++i] ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    else if (a.startsWith("--pour=")) o.pour = a.slice(7).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  }
  return o;
}

const AIDE = `Installateur de 3-2-1-action

  npm run installer                 demande « oui / non » pour chaque IA trouvée
  npm run installer -- --liste      montre seulement le plan, ne change rien
  npm run installer -- --pour kimi,claude
                                    branche les IA nommées (après le « oui » de l'utilisateur)
  --sans-test                       ne lance pas le test final

IA reconnues : claude, kimi, kimi-work, codex, cursor
Chaque fichier modifié est d'abord sauvegardé (.sauvegarde-<date>).`;

function afficherPlan(clients: ClientIA[], racine: string) {
  console.log("\nIA trouvées sur cet ordinateur :");
  for (const c of clients) {
    const etat = !c.present ? "pas installée" : c.dejaBranche ? "déjà branchée (sera mise à jour)" : "prête à brancher";
    console.log(`  [${c.id}] ${c.nom} — ${etat}`);
    if (c.present) console.log(`         fichier : ${c.fichier}`);
  }
  console.log(`\nCe qui sera ajouté (serveur « ${NOM_SERVEUR} ») :`);
  console.log(JSON.stringify(entreeServeur(racine), null, 2));
}

async function principal(argv: string[]): Promise<number> {
  const options = lireOptions(argv);
  if (options.aide) {
    console.log(AIDE);
    return 0;
  }
  const racine = racineProjet();

  console.log("3, 2, 1… Action ! — installateur\n");
  const prerequis = verifierPrerequis(racine);
  for (const v of prerequis) console.log(`  ${v.ok ? "✔" : "✘"} ${v.nom} : ${v.detail}`);
  const bloquant = prerequis.slice(0, 2).some((v) => !v.ok);

  const clients = detecterIA();
  const presents = clients.filter((c) => c.present);
  afficherPlan(clients, racine);

  if (options.liste) {
    console.log("\nMode --liste : rien n'a été changé.");
    return 0;
  }
  if (bloquant) {
    console.log("\nRègle d'abord les points marqués ✘, puis relance l'installateur.");
    return 1;
  }
  if (presents.length === 0) {
    console.log("\nAucune IA compatible trouvée. Ajoute ce serveur à la main dans ta configuration MCP.");
    return 1;
  }

  let choisis: ClientIA[];
  if (options.pour) {
    const inconnus = options.pour.filter((id) => !clients.some((c) => c.id === id));
    if (inconnus.length) {
      console.log(`\nIA inconnue : ${inconnus.join(", ")}. Choix possibles : ${clients.map((c) => c.id).join(", ")}`);
      return 1;
    }
    choisis = clients.filter((c) => options.pour!.includes(c.id));
    const absents = choisis.filter((c) => !c.present);
    if (absents.length) {
      console.log(`\nPas installée sur cet ordinateur : ${absents.map((c) => c.id).join(", ")}. Rien n'a été changé.`);
      return 1;
    }
  } else if (process.stdin.isTTY && process.stdout.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    choisis = [];
    console.log("");
    for (const c of presents) {
      const r = (await rl.question(`Brancher 3-2-1-action dans ${c.nom} ? (o/N) `)).trim().toLowerCase();
      if (["o", "oui", "y", "yes"].includes(r)) choisis.push(c);
    }
    rl.close();
  } else {
    console.log(
      "\nPas de terminal interactif : rien n'a été changé." +
        "\nDemande à l'utilisateur quelles IA brancher, puis relance avec : npm run installer -- --pour " +
        presents.map((c) => c.id).join(","),
    );
    return 0;
  }

  if (choisis.length === 0) {
    console.log("\nAucune IA choisie : rien n'a été changé.");
    return 0;
  }

  console.log("");
  let erreurs = 0;
  for (const c of choisis) {
    try {
      const r = brancher(c, racine);
      console.log(`  ✔ ${c.nom} : branché dans ${r.fichier}`);
      if (r.sauvegarde) console.log(`     sauvegarde : ${r.sauvegarde}`);
    } catch (erreur) {
      erreurs++;
      const message = erreur instanceof Error ? erreur.message : String(erreur);
      console.log(`  ✘ ${c.nom} : fichier non modifié (${message})`);
    }
  }

  if (options.tester) {
    console.log("\nTest de l'outil…");
    const t = await testerOutil(racine);
    console.log(`  ${t.ok ? "✔" : "✘"} ${t.detail}`);
    if (!t.ok) erreurs++;
  }

  console.log("\nRedémarre les IA branchées pour qu'elles voient les nouveaux outils.");
  return erreurs ? 1 : 0;
}

const lanceDirectement = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (lanceDirectement) {
  principal(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (erreur) => {
      console.error(erreur);
      process.exit(1);
    },
  );
}
