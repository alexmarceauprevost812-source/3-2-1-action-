import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import express from "express";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// Faux ComfyUI qui renvoie un vrai petit clip, pour que le montage du film puisse se faire.
let fakeComfy: Server;
let port = 0;
let tmp = "";
let client: Client;
let transport: StdioClientTransport;
const prompts: Array<Record<string, any>> = [];
let uploads = 0;
/** Quand vrai, le faux ComfyUI dit que les tâches calculent encore (pour simuler un redémarrage de l'outil). */
let retenir = false;
/** Nombre de prochains /prompt « suite » (nœud 80) à refuser, pour simuler une panne en chemin. */
let refuserSuites = 0;
let env: Record<string, string> = {};

describe.skipIf(!hasFfmpeg())("faire_film (clips + montage, un seul numéro)", () => {
  beforeAll(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "321-film-"));
    const clip = path.join(tmp, "clip.mp4");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=640x640:rate=24:duration=1", "-pix_fmt", "yuv420p", clip]);
    const octets = await readFile(clip);

    const app = express();
    app.use(express.json({ limit: "10mb" }));
    app.post("/upload/image", (req, res) => {
      uploads += 1;
      req.resume();
      req.on("end", () => res.json({ name: `img-${uploads}.png`, subfolder: "", type: "input" }));
    });
    app.post("/prompt", (req, res) => {
      if (refuserSuites > 0 && req.body.prompt?.["80"] && !req.body.prompt?.["71"]) {
        refuserSuites -= 1;
        res.status(500).json({ error: "panne simulée" });
        return;
      }
      prompts.push(req.body.prompt);
      res.json({ prompt_id: `tache-${prompts.length}` });
    });
    app.get("/history/:id", (req, res) =>
      retenir ? res.json({}) : res.json({
        [req.params.id]: {
          status: { status_str: "success" },
          outputs: { "9": { gifs: [{ filename: `${req.params.id}.mp4`, subfolder: "", type: "output" }] } },
        },
      }),
    );
    app.get("/queue", (_req, res) =>
      res.json({ queue_running: retenir ? prompts.map((_, i) => [i, `tache-${i + 1}`]) : [], queue_pending: [] }),
    );
    app.get("/view", (_req, res) => res.type("video/mp4").send(octets));
    await new Promise<void>((resolve) => {
      fakeComfy = app.listen(0, "127.0.0.1", () => resolve());
    });
    port = (fakeComfy.address() as { port: number }).port;

    const workflow = {
      "1": { class_type: "LoadImage", inputs: { image: "__IMAGE__" } },
      "2": { class_type: "CLIPTextEncode", inputs: { text: "__PROMPT__" } },
      "3": { class_type: "Sampler", inputs: { seed: "__SEED__", length: "__FRAMES__", width: "__LARGEUR__", height: "__HAUTEUR__" } },
    };
    await writeFile(path.join(tmp, "wf.json"), JSON.stringify(workflow));
    await writeFile(path.join(tmp, "wf-fin.json"), JSON.stringify({ ...workflow, "4": { class_type: "LoadImage", inputs: { image: "__IMAGE_FIN__" } } }));
    // Aperçu : début (70), pas d'aperçu (71) et suite (80), comme le vrai workflow.
    const apercu = {
      "1": { class_type: "LoadImage", inputs: { image: "__IMAGE__" } },
      "2": { class_type: "CLIPTextEncode", inputs: { text: "__PROMPT__" } },
      "70": { class_type: "KSamplerAdvanced", inputs: { noise_seed: "__SEED__", end_at_step: "__ETAPE_APERCU__", width: "__LARGEUR__" } },
      "71": { class_type: "KSamplerAdvanced", inputs: { start_at_step: "__ETAPE_APERCU__", end_at_step: "__ETAPE_APERCU_FIN__" } },
      "80": { class_type: "KSamplerAdvanced", inputs: { start_at_step: "__ETAPE_APERCU__", end_at_step: 10000 } },
    };
    await writeFile(path.join(tmp, "wf-apercu.json"), JSON.stringify(apercu));
    await writeFile(path.join(tmp, "wf-apercu-fin.json"), JSON.stringify({ ...apercu, "4": { class_type: "LoadImage", inputs: { image: "__IMAGE_FIN__" } } }));
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    await writeFile(path.join(tmp, "a.png"), png);
    await writeFile(path.join(tmp, "b.png"), png);

    env = {
        ...(process.env as Record<string, string>),
        ELECTRON_RUN_AS_NODE: "1",
        VIDEO_BACKEND: "local",
        COMFYUI_DEMARRAGE_AUTO: "non", // jamais le vrai ComfyUI de l’ordinateur
        COMFYUI_URL: `http://127.0.0.1:${port}`,
        COMFYUI_WORKFLOW: path.join(tmp, "wf.json"),
        COMFYUI_WORKFLOW_DEBUT_FIN: path.join(tmp, "wf-fin.json"),
        COMFYUI_WORKFLOW_APERCU: path.join(tmp, "wf-apercu.json"),
        COMFYUI_WORKFLOW_APERCU_DEBUT_FIN: path.join(tmp, "wf-apercu-fin.json"),
        COMFYUI_POLL_MS: "50",
        SORTIE_VIDEOS: path.join(tmp, "videos"),
    };
    await connecter();
  }, 30_000);

  /** (Re)lance l'outil : un nouveau processus, comme après un redémarrage de l'application d'IA. */
  async function connecter() {
    transport = new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env, stderr: "pipe" });
    client = new Client({ name: "test-film", version: "0.1.0" });
    await client.connect(transport);
  }

  afterAll(async () => {
    await transport?.close();
    fakeComfy?.close();
  });

  it("calcule tous les clips puis monte le film, avec un seul numéro de suivi", async () => {
    const lance = await client.callTool({
      name: "faire_film",
      arguments: {
        plans: [
          { image_path: path.join(tmp, "a.png"), prompt: "il lève la main" },
          { image_path: path.join(tmp, "b.png"), prompt: "il prend le volant" },
        ],
        format: "carre",
        titre: { texte: "Test" },
        generique: { lignes: ["Fin"], duree_secondes: 1 },
        output_path: path.join(tmp, "film.mp4"),
      },
    });
    expect(lance.isError, JSON.stringify(lance.content)).toBeFalsy();
    const depart = JSON.parse((lance.content as Array<{ text: string }>)[0]!.text);
    expect(depart).toMatchObject({ statut: "en_cours", type: "film", plans: 2 });
    expect(depart.numeros_des_clips).toHaveLength(2);
    expect(depart.prochaine_action).toMatchObject({ outil: "recuperer_video", numero: depart.numero });

    // Images clés : le plan 1 part de a.png et finit sur b.png (2 images envoyées) ; le plan 2 n'a pas d'image de fin.
    expect(uploads).toBe(3);
    expect(prompts[0]?.["4"]).toBeTruthy();
    expect(prompts[1]?.["4"]).toBeUndefined();
    expect(prompts[0]?.["2"].inputs.text).toBe("il lève la main");
    expect(prompts[0]?.["3"].inputs.width).toBe(640);

    let fin: { isError?: boolean; content: Array<{ text?: string }> } | undefined;
    for (let i = 0; i < 20; i++) {
      const r = (await client.callTool({ name: "recuperer_video", arguments: { numero: depart.numero, attente_secondes: 5 } })) as typeof fin;
      expect(r!.isError, JSON.stringify(r!.content)).toBeFalsy();
      const info = JSON.parse(r!.content[0]!.text!);
      if (info.statut === "termine") {
        fin = r;
        expect(info.type).toBe("film");
        expect(info.scenes).toBe(2);
        expect(info.clips).toHaveLength(2);
        // 2 clips d'une seconde + 1 seconde de générique.
        expect(info.duree_secondes).toBeGreaterThan(2.8);
        expect(info.duree_secondes).toBeLessThan(3.3);
        break;
      }
      expect(info.statut).toBe("en_cours");
      expect(info.clips_total).toBe(2);
    }
    expect(fin).toBeTruthy();
    const flux = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", path.join(tmp, "film.mp4")]).toString();
    expect(flux).toContain("640,640");
  }, 60_000);

  /** Rappelle recuperer_video jusqu'au statut voulu. */
  async function attendre(numero: string, statut: string) {
    for (let i = 0; i < 30; i++) {
      const r = (await client.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 5 } })) as {
        isError?: boolean;
        content: Array<{ type: string; text?: string; mimeType?: string }>;
      };
      expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
      const info = JSON.parse(r.content[0]!.text!);
      if (info.statut === statut) return { info, r };
      expect(info.statut).toBe("en_cours");
    }
    throw new Error(`jamais arrivé au statut ${statut}`);
  }

  it("aperçus d'un film : planche, correction d'un plan, puis film fini sans tout refaire", async () => {
    const avant = prompts.length;
    const lance = await client.callTool({
      name: "faire_film",
      arguments: {
        plans: [
          { image_path: path.join(tmp, "a.png"), prompt: "il lève la main" },
          { image_path: path.join(tmp, "b.png"), prompt: "il prend le volant" },
        ],
        format: "carre",
        apercu: true,
        output_path: path.join(tmp, "film-apercu.mp4"),
      },
    });
    expect(lance.isError, JSON.stringify(lance.content)).toBeFalsy();
    const depart = JSON.parse((lance.content as Array<{ text: string }>)[0]!.text);
    expect(depart).toMatchObject({ statut: "en_cours", type: "film", plans: 2, apercu: true });
    // Deux aperçus : seulement le début et le pas d'aperçu, pas la suite.
    expect(prompts.length).toBe(avant + 2);
    expect(prompts[avant]!["70"].inputs.end_at_step).toBe(6);
    expect(prompts[avant]!["80"]).toBeUndefined();
    expect(prompts[avant]!["4"]).toBeTruthy(); // le plan 1 finit sur l'image du plan 2

    // 1) La planche : une seule image, une ligne par plan.
    const { info: v1, r: r1 } = await attendre(depart.numero, "apercus_prets");
    expect(v1.numero).toBe(depart.numero);
    expect(v1.plans).toHaveLength(2);
    expect(r1.content.find((c) => c.type === "image")?.mimeType).toBe("image/jpeg");

    // Redemander la planche n'est pas une erreur : la réponse dit d'appeler continuer_film.
    const { info: redite } = await attendre(depart.numero, "apercus_prets");
    expect(redite.message).toContain("continuer_film");
    expect(redite.planche).toBe(v1.planche);
    expect(redite.prochaine_action.si_tout_est_bon).toEqual({ outil: "continuer_film", numero: depart.numero });

    // 2) Le plan 2 est raté : on corrige sa description, seul son aperçu est refait.
    const corrige = await client.callTool({
      name: "continuer_film",
      arguments: { numero: depart.numero, corrections: [{ plan: 2, prompt: "il tourne le volant à droite" }] },
    });
    expect(corrige.isError, JSON.stringify(corrige.content)).toBeFalsy();
    expect(prompts.length).toBe(avant + 3);
    expect(prompts.at(-1)!["2"].inputs.text).toBe("il tourne le volant à droite");
    const { info: v2 } = await attendre(depart.numero, "apercus_prets");
    expect(v2.plans[1].prompt).toBe("il tourne le volant à droite");

    // 3) Tout est bon : chaque plan reprend au point de son aperçu (la suite, pas le pas d'aperçu).
    const fin = await client.callTool({ name: "continuer_film", arguments: { numero: depart.numero } });
    expect(fin.isError, JSON.stringify(fin.content)).toBeFalsy();
    expect(JSON.parse((fin.content as Array<{ text: string }>)[0]!.text).numeros_des_clips).toHaveLength(2);
    const suites = prompts.slice(avant + 3);
    expect(suites).toHaveLength(2);
    for (const s of suites) {
      expect(s["80"]).toBeTruthy();
      expect(s["71"]).toBeUndefined();
    }
    // Le plan corrigé (calculé en dernier) passe en premier : ComfyUI a encore son début en mémoire.
    expect(suites[0]!["2"].inputs.text).toBe("il tourne le volant à droite");

    const { info: film } = await attendre(depart.numero, "termine");
    expect(film).toMatchObject({ type: "film", scenes: 2 });
    expect(film.clips).toHaveLength(2);

    // Le film est fini : continuer_film ne le connaît plus.
    const encore = await client.callTool({ name: "continuer_film", arguments: { numero: depart.numero } });
    expect(encore.isError).toBe(true);
  }, 90_000);

  it("l'outil redémarre pendant les aperçus : recuperer_video reprend le suivi et rend la planche", async () => {
    retenir = true;
    const lance = await client.callTool({
      name: "faire_film",
      arguments: {
        plans: [
          { image_path: path.join(tmp, "a.png"), prompt: "il salue" },
          { image_path: path.join(tmp, "b.png"), prompt: "il sourit" },
        ],
        format: "carre",
        apercu: true,
      },
    });
    expect(lance.isError, JSON.stringify(lance.content)).toBeFalsy();
    const { numero } = JSON.parse((lance.content as Array<{ text: string }>)[0]!.text);

    // L'outil s'arrête pendant les aperçus (Claude fermé ou planté), puis repart.
    await transport.close();
    await connecter();
    retenir = false;

    const { info } = await attendre(numero, "apercus_prets");
    expect(info.numero).toBe(numero);
    expect(info.plans).toHaveLength(2);

    const fin = await client.callTool({ name: "continuer_film", arguments: { numero } });
    expect(fin.isError, JSON.stringify(fin.content)).toBeFalsy();
    const { info: film } = await attendre(numero, "termine");
    expect(film).toMatchObject({ type: "film", scenes: 2 });
  }, 90_000);

  it("une suite échoue en chemin : le 2e continuer_film relance seulement les plans qui restent", async () => {
    const lance = await client.callTool({
      name: "faire_film",
      arguments: {
        plans: [
          { image_path: path.join(tmp, "a.png"), prompt: "il court" },
          { image_path: path.join(tmp, "b.png"), prompt: "il saute" },
        ],
        format: "carre",
        apercu: true,
      },
    });
    const { numero } = JSON.parse((lance.content as Array<{ text: string }>)[0]!.text);
    await attendre(numero, "apercus_prets");

    // La 1re suite passe, la 2e est refusée par ComfyUI.
    const avant = prompts.length;
    refuserSuites = 0;
    let vues = 0;
    const original = prompts.push.bind(prompts);
    prompts.push = (...items) => {
      vues += items.filter((p) => p?.["80"]).length;
      if (vues === 1) refuserSuites = 1;
      return original(...items);
    };
    const rate = await client.callTool({ name: "continuer_film", arguments: { numero } });
    prompts.push = original;
    expect(rate.isError).toBe(true);
    expect((rate.content as Array<{ text: string }>)[0]!.text).toContain("1 plan sur 2 déjà relancé");
    expect(prompts.length).toBe(avant + 1);

    // 2e essai : seul le plan qui reste est relancé, puis le film se finit.
    const encore = await client.callTool({ name: "continuer_film", arguments: { numero } });
    expect(encore.isError, JSON.stringify(encore.content)).toBeFalsy();
    expect(prompts.length).toBe(avant + 2);
    const { info: film } = await attendre(numero, "termine");
    expect(film).toMatchObject({ type: "film", scenes: 2 });
  }, 90_000);

  it("refuse un plan sans description, avant de lancer quoi que ce soit", async () => {
    const avant = prompts.length;
    const r = await client.callTool({
      name: "faire_film",
      arguments: { plans: JSON.stringify([{ image_path: path.join(tmp, "a.png"), prompt: "ok ok" }, { image_path: "relatif.png", prompt: "ok ok" }]) },
    });
    expect(r.isError).toBe(true);
    expect((r.content as Array<{ text: string }>)[0]!.text).toContain("Plan 2");
    expect(prompts.length).toBe(avant);

    // Une image absente au plan 2 : rien n'est lancé, même pas le plan 1.
    const absent = await client.callTool({
      name: "faire_film",
      arguments: {
        plans: [
          { image_path: path.join(tmp, "a.png"), prompt: "ok ok" },
          { image_path: path.join(tmp, "absente.png"), prompt: "ok ok" },
        ],
      },
    });
    expect(absent.isError).toBe(true);
    expect((absent.content as Array<{ text: string }>)[0]!.text).toContain("Plan 2 : image introuvable");
    expect(prompts.length).toBe(avant);
  }, 20_000);
});
