import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  brancher,
  detecterIA,
  fusionnerJson,
  fusionnerToml,
  lireOptions,
  type Environnement,
} from "../src/installer.js";

const RACINE = "C:\\Users\\Alex\\3-2-1-action-";
let maison: string;
let env: Environnement;

beforeEach(() => {
  maison = fs.mkdtempSync(path.join(os.tmpdir(), "installateur-"));
  env = { plateforme: "win32", maison, appData: path.join(maison, "Roaming"), localAppData: path.join(maison, "Local") };
});

afterEach(() => {
  fs.rmSync(maison, { recursive: true, force: true });
});

describe("fusion JSON", () => {
  it("garde les autres serveurs et réglages", () => {
    const avant = JSON.stringify({ theme: "noir", mcpServers: { autre: { command: "x" } } });
    const apres = JSON.parse(fusionnerJson(avant, RACINE));
    expect(apres.theme).toBe("noir");
    expect(apres.mcpServers.autre).toEqual({ command: "x" });
    expect(apres.mcpServers["3-2-1-action"]).toEqual({
      command: process.execPath,
      args: [path.join(RACINE, "dist", "index.js")],
      env: { SORTIE_VIDEOS: path.join(os.homedir(), "Videos", "3-2-1-action") },
    });
  });

  it("coupe l'image et la vidéo dans la réponse pour Kimi", () => {
    const env = JSON.parse(fusionnerJson("{}", RACINE, "kimi-work")).mcpServers["3-2-1-action"].env;
    expect(env).toMatchObject({ IMAGE_DANS_CHAT: "non", VIDEO_DANS_CHAT_MAX_MB: "0" });
    const claude = JSON.parse(fusionnerJson("{}", RACINE, "claude")).mcpServers["3-2-1-action"].env;
    expect(claude.IMAGE_DANS_CHAT).toBeUndefined();
  });

  it("crée la config à partir d'un fichier vide ou avec BOM", () => {
    expect(JSON.parse(fusionnerJson("", RACINE)).mcpServers["3-2-1-action"]).toBeTruthy();
    expect(JSON.parse(fusionnerJson("\uFEFF{}", RACINE)).mcpServers["3-2-1-action"]).toBeTruthy();
  });

  it("refuse un fichier illisible au lieu de l'écraser", () => {
    expect(() => fusionnerJson("{ pas du json", RACINE)).toThrow();
    expect(() => fusionnerJson("[1,2]", RACINE)).toThrow();
  });
});

describe("fusion TOML (Codex)", () => {
  it("ajoute la section à la fin sans toucher au reste", () => {
    const avant = 'model = "gpt"\n\n[mcp_servers.autre]\ncommand = "x"\n';
    const apres = fusionnerToml(avant, RACINE);
    expect(apres.startsWith('model = "gpt"\n\n[mcp_servers.autre]\ncommand = "x"\n')).toBe(true);
    expect(apres).toContain('[mcp_servers."3-2-1-action"]');
    expect(apres).not.toContain("cwd");
    expect(apres).toContain(`command = '${process.execPath}'`);
    expect(apres).toContain("env = { SORTIE_VIDEOS = '");
    expect(apres).toContain(`args = ['${path.join(RACINE, "dist", "index.js")}']`);
  });

  it("remplace une ancienne section au lieu d'en ajouter une deuxième", () => {
    const avant = '[mcp_servers.3-2-1-action]\ncommand = "vieux"\nargs = []\n\n[profil]\nnom = "a"\n';
    const apres = fusionnerToml(avant, RACINE);
    expect(apres.match(/3-2-1-action"?\]/g)).toHaveLength(1);
    expect(apres).not.toContain("vieux");
    expect(apres).toContain('[profil]\nnom = "a"');
  });

  it("est stable si on l'applique deux fois", () => {
    const une = fusionnerToml("", RACINE);
    expect(fusionnerToml(une, RACINE)).toBe(une);
  });
});

describe("détection et branchement", () => {
  it("ne voit que les IA installées", () => {
    fs.mkdirSync(path.join(maison, ".kimi-code"));
    const ia = detecterIA(env);
    expect(ia.find((c) => c.id === "kimi")?.present).toBe(true);
    expect(ia.find((c) => c.id === "cursor")?.present).toBe(false);
    expect(ia.find((c) => c.id === "claude")?.present).toBe(false);
  });

  it("trouve Kimi Work dans son propre dossier, séparé de Kimi Code", () => {
    const home = path.join(maison, "Roaming", "kimi-desktop", "daimon-share", "daimon", "runtime", "kimi-code", "home");
    fs.mkdirSync(home, { recursive: true });
    const ia = detecterIA(env);
    const work = ia.find((c) => c.id === "kimi-work")!;
    expect(work.present).toBe(true);
    expect(work.fichier).toBe(path.join(home, "mcp.json"));
    expect(ia.find((c) => c.id === "kimi")?.present).toBe(false);
    const r = brancher(work, RACINE);
    expect(r.sauvegarde).toBeNull();
    expect(JSON.parse(fs.readFileSync(work.fichier, "utf8")).mcpServers["3-2-1-action"].args[0]).toContain("index.js");
  });

  it("trouve Claude version Microsoft Store", () => {
    const dossier = path.join(maison, "Local", "Claude-Data", "claude_abc123");
    fs.mkdirSync(dossier, { recursive: true });
    fs.writeFileSync(path.join(dossier, "claude_desktop_config.json"), "{}");
    const claude = detecterIA(env).find((c) => c.id === "claude")!;
    expect(claude.present).toBe(true);
    expect(claude.fichier).toBe(path.join(dossier, "claude_desktop_config.json"));
  });

  it("sauvegarde avant de modifier, puis voit l'outil branché", () => {
    const fichier = path.join(maison, ".kimi-code", "mcp.json");
    fs.mkdirSync(path.dirname(fichier));
    fs.writeFileSync(fichier, JSON.stringify({ mcpServers: { autre: {} } }));
    const kimi = detecterIA(env).find((c) => c.id === "kimi")!;
    expect(kimi.dejaBranche).toBe(false);

    const r = brancher(kimi, RACINE, new Date("2026-12-11T12:00:00Z"));
    expect(r.sauvegarde && fs.readFileSync(r.sauvegarde, "utf8")).toBe(JSON.stringify({ mcpServers: { autre: {} } }));
    expect(detecterIA(env).find((c) => c.id === "kimi")!.dejaBranche).toBe(true);
  });

  it("n'écrit rien si le fichier existant est cassé", () => {
    const fichier = path.join(maison, ".cursor", "mcp.json");
    fs.mkdirSync(path.dirname(fichier));
    fs.writeFileSync(fichier, "{ cassé");
    const cursor = detecterIA(env).find((c) => c.id === "cursor")!;
    expect(() => brancher(cursor, RACINE)).toThrow();
    expect(fs.readFileSync(fichier, "utf8")).toBe("{ cassé");
    expect(fs.readdirSync(path.dirname(fichier))).toEqual(["mcp.json"]);
  });

  it("crée le fichier Codex s'il n'existe pas encore", () => {
    fs.mkdirSync(path.join(maison, ".codex"));
    const codex = detecterIA(env).find((c) => c.id === "codex")!;
    const r = brancher(codex, RACINE);
    expect(r.sauvegarde).toBeNull();
    expect(fs.readFileSync(codex.fichier, "utf8")).toContain('[mcp_servers."3-2-1-action"]');
  });
});

describe("options", () => {
  it("lit --pour et --liste", () => {
    expect(lireOptions(["--pour", "Kimi, claude"]).pour).toEqual(["kimi", "claude"]);
    expect(lireOptions(["--pour=codex"]).pour).toEqual(["codex"]);
    expect(lireOptions(["--liste"]).liste).toBe(true);
    expect(lireOptions([]).pour).toBeNull();
  });
});
