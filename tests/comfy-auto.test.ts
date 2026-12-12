import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFile } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { decouperArgs, trouverLancementComfy, type EnvComfy } from "../src/comfy-auto.js";

const temporaires: string[] = [];
function dossierTemp() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "comfy-auto-"));
  temporaires.push(d);
  return d;
}
function fichier(p: string, contenu = "") {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, contenu);
}
afterEach(() => {
  for (const d of temporaires.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function envWin(racine: string, variables: Record<string, string> = {}): EnvComfy {
  return {
    plateforme: "win32",
    appData: path.join(racine, "Roaming"),
    localAppData: path.join(racine, "Local"),
    variables,
  };
}

describe("trouver ComfyUI", () => {
  it("lit l'installation de Comfy Desktop comme sur l'Alienware", () => {
    const r = dossierTemp();
    const install = path.join(r, "Local", "Comfy-Desktop", "ComfyUI-Installs", "ComfyUI");
    fichier(path.join(install, "ComfyUI", ".venv", "Scripts", "python.exe"));
    fichier(path.join(install, "ComfyUI", "main.py"));
    const desktop = path.join(r, "Roaming", "Comfy Desktop");
    fichier(path.join(desktop, "instance-model-paths", "inst-1.yaml"));
    fichier(
      path.join(desktop, "installations.json"),
      JSON.stringify([
        { id: "inst-0", installPath: path.join(r, "absent"), status: "installed", lastLaunchedAt: 9 },
        { id: "inst-1", installPath: install, status: "installed", lastLaunchedAt: 1 },
      ]),
    );
    fichier(
      path.join(desktop, "settings.json"),
      JSON.stringify({ autoLaunchOnStartup: "inst-1", inputDir: "C:\\in", outputDir: "C:\\out" }),
    );

    const l = trouverLancementComfy(envWin(r), "http://127.0.0.1:8188")!;
    expect(l.source).toBe("Comfy Desktop");
    expect(l.python).toBe(path.join(install, "ComfyUI", ".venv", "Scripts", "python.exe"));
    expect(l.cwd).toBe(install);
    expect(l.args).toEqual([
      "-s",
      path.join(install, "ComfyUI", "main.py"),
      "--extra-model-paths-config",
      path.join(desktop, "instance-model-paths", "inst-1.yaml"),
      "--input-directory",
      "C:\\in",
      "--output-directory",
      "C:\\out",
      "--listen",
      "127.0.0.1",
      "--port",
      "8188",
    ]);
  });

  it("ne lance rien si les fichiers de Comfy Desktop manquent", () => {
    const r = dossierTemp();
    fichier(
      path.join(r, "Roaming", "Comfy Desktop", "installations.json"),
      JSON.stringify([{ id: "x", installPath: path.join(r, "vide"), status: "installed" }]),
    );
    expect(trouverLancementComfy(envWin(r))).toBeNull();
    expect(trouverLancementComfy({ ...envWin(r), plateforme: "linux" })).toBeNull();
  });

  it("préfère les réglages manuels du .env", () => {
    const r = dossierTemp();
    const l = trouverLancementComfy(
      envWin(r, { COMFYUI_PYTHON: "py.exe", COMFYUI_MAIN: "D:\\Comfy\\main.py", COMFYUI_ARGS: '--lowvram --x "a b"' }),
      "http://127.0.0.1:9000",
    )!;
    expect(l.args).toEqual(["D:\\Comfy\\main.py", "--lowvram", "--x", "a b", "--listen", "127.0.0.1", "--port", "9000"]);
  });

  it("découpe les arguments entre guillemets", () => {
    expect(decouperArgs('--a "C:\\Mon dossier\\x.yaml" --b')).toEqual(["--a", "C:\\Mon dossier\\x.yaml", "--b"]);
  });
});

async function portLibre(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

async function repond(port: number) {
  try {
    return (await fetch(`http://127.0.0.1:${port}/system_stats`, { signal: AbortSignal.timeout(800) })).ok;
  } catch {
    return false;
  }
}

describe("démarrage automatique (vrai serveur MCP)", () => {
  it("démarre ComfyUI tout seul, fait la vidéo, puis l'arrête avec l'outil", async () => {
    const tmp = dossierTemp();
    const port = await portLibre();
    const marqueur = path.join(tmp, "faux-comfy.pid");
    fs.writeFileSync(path.join(tmp, "wf.json"), JSON.stringify({ "1": { inputs: { image: "__IMAGE__" } }, "2": { inputs: { text: "__PROMPT__" } } }));
    fs.writeFileSync(
      path.join(tmp, "img.png"),
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    );
    expect(await repond(port)).toBe(false);

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["dist/index.js"],
      env: {
        ...(process.env as Record<string, string>),
        ELECTRON_RUN_AS_NODE: "1",
        VIDEO_BACKEND: "local",
        COMFYUI_URL: `http://127.0.0.1:${port}`,
        COMFYUI_WORKFLOW: path.join(tmp, "wf.json"),
        COMFYUI_POLL_MS: "50",
        COMFYUI_PYTHON: process.execPath,
        COMFYUI_MAIN: path.resolve("tests/fixtures/faux-comfy.mjs"),
        COMFYUI_DEMARRAGE_AUTO: "oui",
        COMFYUI_DEMARRAGE_MAX_S: "15",
        FAUX_COMFY_MARQUEUR: marqueur,
        SORTIE_VIDEOS: path.join(tmp, "videos"),
      },
      stderr: "pipe",
    });
    const client = new Client({ name: "test-auto", version: "0.1.0" });
    await client.connect(transport);
    try {
      const etat = (await client.callTool({ name: "verifier_configuration", arguments: {} })) as {
        content: Array<{ text: string }>;
      };
      const statut = JSON.parse(etat.content[0]!.text);
      expect(statut.demarrage_auto_comfyui.actif).toBe(true);
      expect(statut.demarrage_auto_comfyui.trouve).toContain(".env");

      const r = (await client.callTool({
        name: "animer_image",
        arguments: { image_path: path.join(tmp, "img.png"), prompt: "il sourit", duree: 3 },
      })) as { isError?: boolean; content: Array<{ type: string; text?: string }> };
      expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
      expect(fs.existsSync(marqueur)).toBe(true);
      expect(await repond(port)).toBe(true);
      expect(fs.readdirSync(path.join(tmp, "videos")).some((f) => f.endsWith(".mp4"))).toBe(true);
    } finally {
      await transport.close();
    }

    // L'outil fermé, le ComfyUI qu'il avait lancé s'arrête aussi.
    let encore = true;
    for (let i = 0; i < 20 && encore; i++) {
      await new Promise((r) => setTimeout(r, 200));
      encore = await repond(port);
    }
    expect(encore).toBe(false);
  }, 40_000);

  it("ne ferme pas ComfyUI s'il reste une vidéo en calcul, et le reprend au redémarrage de l'outil", async () => {
    const tmp = dossierTemp();
    const port = await portLibre();
    const marqueur = path.join(tmp, "faux-comfy.pid");
    fs.writeFileSync(path.join(tmp, "wf.json"), JSON.stringify({ "1": { inputs: { image: "__IMAGE__" } }, "2": { inputs: { text: "__PROMPT__" } } }));
    fs.writeFileSync(
      path.join(tmp, "img.png"),
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    );
    const env = {
      ...(process.env as Record<string, string>),
      ELECTRON_RUN_AS_NODE: "1",
      VIDEO_BACKEND: "local",
      COMFYUI_URL: `http://127.0.0.1:${port}`,
      COMFYUI_WORKFLOW: path.join(tmp, "wf.json"),
      COMFYUI_POLL_MS: "50",
      COMFYUI_PYTHON: process.execPath,
      COMFYUI_MAIN: path.resolve("tests/fixtures/faux-comfy.mjs"),
      COMFYUI_DEMARRAGE_AUTO: "oui",
      COMFYUI_DEMARRAGE_MAX_S: "15",
      FAUX_COMFY_MARQUEUR: marqueur,
      FAUX_COMFY_BLOQUER: "1",
      SORTIE_VIDEOS: path.join(tmp, "videos"),
    };
    const ouvrir = async (nom: string) => {
      const transport = new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env, stderr: "pipe" });
      const client = new Client({ name: nom, version: "0.1.0" });
      await client.connect(transport);
      return { client, transport };
    };
    const texte = (r: unknown) => (r as { content: Array<{ text: string }> }).content[0]!.text;

    try {
      // Premier processus de l'outil : il démarre ComfyUI et lance une vidéo qui ne finit pas.
      const a = await ouvrir("test-garder-a");
      const lance = JSON.parse(
        texte(await a.client.callTool({ name: "lancer_animation", arguments: { image_path: path.join(tmp, "img.png"), prompt: "longue vidéo", duree: 3 } })),
      );
      expect(lance.statut).toBe("en_cours");
      await a.transport.close();

      // L'outil est fermé, mais ComfyUI tourne encore : la vidéo n'est pas perdue.
      await new Promise((r) => setTimeout(r, 1500));
      expect(await repond(port)).toBe(true);

      // Deuxième processus : il retrouve la vidéo et reprend ce ComfyUI comme le sien.
      const b = await ouvrir("test-garder-b");
      try {
        const suivi = JSON.parse(texte(await b.client.callTool({ name: "recuperer_video", arguments: { numero: lance.numero, attente_secondes: 0 } })));
        expect(suivi.statut).toBe("en_cours");
        const etat = JSON.parse(texte(await b.client.callTool({ name: "verifier_configuration", arguments: {} })));
        expect(etat.demarrage_auto_comfyui.lance_par_l_outil).toBe(true);
      } finally {
        await b.transport.close();
      }
    } finally {
      // Ménage : on arrête le faux ComfyUI resté en marche.
      try {
        process.kill(Number(fs.readFileSync(marqueur, "utf8")));
      } catch {
        // déjà arrêté
      }
    }
  }, 40_000);

  // L'application Claude garde ses outils dans un job Windows : on détruit un tel job de force.
  // ARRET_INACTIF_MIN très court : le relais, seul survivant, doit aussi savoir arrêter ComfyUI.
  it.runIf(process.platform === "win32")("Windows : ComfyUI survit à la destruction du job de l'IA, puis s'arrête seul sans travail", async () => {
    const tmp = dossierTemp();
    const port = await portLibre();
    const marqueur = path.join(tmp, "faux-comfy.pid");
    const reponse = path.join(tmp, "reponse.json");
    fs.writeFileSync(path.join(tmp, "wf.json"), JSON.stringify({ "1": { inputs: { image: "__IMAGE__" } }, "2": { inputs: { text: "__PROMPT__" } } }));
    fs.writeFileSync(path.join(tmp, "img.png"), "x");
    const env = {
      ...(process.env as Record<string, string>),
      ELECTRON_RUN_AS_NODE: "1",
      VIDEO_BACKEND: "local",
      COMFYUI_URL: `http://127.0.0.1:${port}`,
      COMFYUI_WORKFLOW: path.join(tmp, "wf.json"),
      COMFYUI_POLL_MS: "50",
      COMFYUI_PYTHON: process.execPath,
      COMFYUI_MAIN: path.resolve("tests/fixtures/faux-comfy.mjs"),
      COMFYUI_DEMARRAGE_AUTO: "oui",
      COMFYUI_DEMARRAGE_MAX_S: "20",
      COMFYUI_ARRET_INACTIF_MIN: "0.05",
      FAUX_COMFY_MARQUEUR: marqueur,
      SORTIE_VIDEOS: path.join(tmp, "videos"),
      ESSAI_IMAGE: path.join(tmp, "img.png"),
      ESSAI_REPONSE: reponse,
    };
    try {
      await new Promise<void>((fini) => {
        execFile(
          "powershell.exe",
          ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.resolve("tests/fixtures/dans-un-job.ps1"), process.execPath, path.resolve("tests/fixtures/ia-qui-lance.mjs"), reponse],
          { env, windowsHide: true },
          () => fini(), // le job est détruit : PowerShell finit toujours « en erreur »
        );
      });
      const lance = JSON.parse(fs.readFileSync(reponse, "utf8"));
      expect(lance.statut).toBe("en_cours");
      // L'outil est bien mort avec le job…
      const pidOutil = Number(fs.readFileSync(`${reponse}.pid`, "utf8"));
      expect(() => process.kill(pidOutil, 0)).toThrow();
      // … mais ComfyUI est resté, même après le délai d'inactivité : la vidéo n'est pas récupérée.
      await new Promise((r) => setTimeout(r, 5000));
      expect(await repond(port)).toBe(true);

      // Plus aucune vidéo à garder : le relais arrête ComfyUI tout seul.
      fs.rmSync(path.join(tmp, "videos", ".taches"), { recursive: true });
      let encore = true;
      for (let i = 0; i < 50 && encore; i++) {
        await new Promise((r) => setTimeout(r, 300));
        encore = await repond(port);
      }
      expect(encore).toBe(false);
    } finally {
      try {
        process.kill(Number(fs.readFileSync(marqueur, "utf8")));
      } catch {
        // déjà arrêté
      }
    }
  }, 90_000);
});
