import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import express from "express";
import { mkdtemp, mkdir, writeFile, readFile, readdir } from "node:fs/promises";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fillWorkflow, findVideo, frameCount } from "../src/local.js";

// Une « vidéo » factice : ce que le faux ComfyUI renverra.
const FAKE_MP4 = Buffer.from("00000018667479706d703432faux-mp4-3-2-1", "utf8");

let fakeComfy: Server;
let port = 0;
let lastPrompt: Record<string, any> | null = null;
let bloquer = false;
let perdue = false;
let panneHistorique = false;
let transportEnv: Record<string, string> = {};
let uploads = 0;
let arrets: unknown[] = [];
let tmp = "";
let client: Client;
let transport: StdioClientTransport;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: "10mb" }));
  app.post("/upload/image", async (req, res) => {
    uploads += 1;
    await mkdir(path.join(tmp, "entree"), { recursive: true });
    await writeFile(path.join(tmp, "entree", "main.png"), "x");
    req.resume();
    req.on("end", () => res.json({ name: "main.png", subfolder: "", type: "input" }));
  });
  app.post("/prompt", (req, res) => {
    lastPrompt = req.body.prompt;
    res.json({ prompt_id: "tache-1" });
  });
  let polls = 0;
  // Quand « bloquer » est vrai, le faux ComfyUI fait comme si la vidéo calculait encore.
  app.get("/test/bloquer/:v", (req, res) => {
    bloquer = req.params.v === "1";
    res.json({ bloquer });
  });
  app.get("/history/:id", (req, res) => {
    // « panne » : l'historique ne répond pas correctement (erreur passagère).
    if (panneHistorique) return res.status(500).send("panne");
    polls += 1;
    if (polls < 2 || bloquer) return res.json({}); // encore en calcul
    res.json({
      [req.params.id]: {
        status: { status_str: "success" },
        outputs: { "9": { gifs: [{ filename: "sortie_00001.mp4", subfolder: "", type: "output" }] } },
      },
    });
  });
  // Tant que la vidéo « calcule », ComfyUI la montre dans sa file.
  app.get("/queue", (_req, res) =>
    res.json({ queue_running: bloquer && !perdue ? [[0, "tache-1"]] : [], queue_pending: [] }),
  );
  app.get("/test/panne/:v", (req, res) => {
    panneHistorique = req.params.v === "1";
    res.json({ panneHistorique });
  });
  // « perdue » : ComfyUI a redémarré, il ne connaît plus la tâche (ni file, ni historique).
  app.get("/test/perdue/:v", (req, res) => {
    perdue = req.params.v === "1";
    res.json({ perdue });
  });
  app.post("/interrupt", (req, res) => {
    arrets.push(req.body);
    bloquer = false;
    res.json({});
  });
  app.get("/view", (_req, res) => res.type("video/mp4").send(FAKE_MP4));
  await new Promise<void>((resolve) => {
    fakeComfy = app.listen(0, "127.0.0.1", () => resolve());
  });
  port = (fakeComfy.address() as { port: number }).port;

  tmp = await mkdtemp(path.join(os.tmpdir(), "321-"));
  const workflow = {
    "1": { class_type: "LoadImage", inputs: { image: "__IMAGE__" } },
    "2": { class_type: "CLIPTextEncode", inputs: { text: "__PROMPT__" } },
    "3": { class_type: "Sampler", inputs: { seed: "__SEED__", length: "__FRAMES__", fps: "__FPS__", width: "__LARGEUR__", height: "__HAUTEUR__", steps: "__ETAPES__" } },
  };
  await writeFile(path.join(tmp, "wf.json"), JSON.stringify(workflow));
  const workflowFin = {
    ...workflow,
    "4": { class_type: "LoadImage", inputs: { image: "__IMAGE_FIN__" } },
  };
  await writeFile(path.join(tmp, "wf-fin.json"), JSON.stringify(workflowFin));
  // PNG 1x1 valide
  await writeFile(
    path.join(tmp, "main.png"),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  );

  transportEnv = {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      VIDEO_BACKEND: "local",
      COMFYUI_DEMARRAGE_AUTO: "non", // jamais le vrai ComfyUI de l’ordinateur
      COMFYUI_URL: `http://127.0.0.1:${port}`,
      COMFYUI_WORKFLOW: path.join(tmp, "wf.json"),
      COMFYUI_WORKFLOW_DEBUT_FIN: path.join(tmp, "wf-fin.json"),
      COMFYUI_POLL_MS: "50",
      SORTIE_VIDEOS: path.join(tmp, "videos"),
      COMFYUI_DOSSIER_ENTREE: path.join(tmp, "entree"),
      PIPER_VOIX: path.join(tmp, "voix-absente.onnx"),
  } as Record<string, string>;
  transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    env: transportEnv,
    stderr: "pipe",
  });
  client = new Client({ name: "test-local", version: "0.1.0" });
  await client.connect(transport);
}, 20_000);

afterAll(async () => {
  await transport?.close();
  fakeComfy?.close();
});

describe("moteur local (ComfyUI)", () => {
  it("calcule un nombre d’images valide", () => {
    expect(frameCount(5, 24)).toBe(121);
    expect((frameCount(3, 24) - 1) % 8).toBe(0);
  });

  it("remplit les marqueurs sans toucher au reste", () => {
    const out = fillWorkflow(
      { a: "__FRAMES__", b: "un __PROMPT__ ici", c: 7, d: ["__IMAGE__"] },
      { __FRAMES__: 121, __PROMPT__: "poing", __IMAGE__: "x.png" },
    );
    expect(out).toEqual({ a: 121, b: "un poing ici", c: 7, d: ["x.png"] });
  });

  it("trouve la vidéo parmi les sorties", () => {
    expect(
      findVideo({ "1": { images: [{ filename: "a.png" }] }, "2": { gifs: [{ filename: "b.mp4" }] } }),
    ).toEqual({ filename: "b.mp4" });
  });

  it("fait tout le trajet : photo → ComfyUI → vidéo renvoyée dans la réponse", async () => {
    const response = await client.callTool({
      name: "animer_image",
      arguments: {
        image_path: path.join(tmp, "main.png"),
        prompt: "la main se ferme en poing puis se rouvre",
        duree: 5,
      },
    });
    expect(response.isError).toBeFalsy();
    const content = response.content as Array<Record<string, any>>;

    const info = JSON.parse(content[0].text);
    expect(info.statut).toBe("termine");
    expect(info.images).toBe(121);

    // La vidéo elle-même revient dans la réponse.
    const embedded = content.find((c) => c.type === "resource");
    expect(embedded?.resource.mimeType).toBe("video/mp4");
    expect(Buffer.from(embedded?.resource.blob, "base64").equals(FAKE_MP4)).toBe(true);
    expect(content.some((c) => c.type === "resource_link")).toBe(true);

    // Et une copie est gardée sur le disque.
    // (le dossier caché .taches sert seulement au suivi)
    const saved = (await readdir(path.join(tmp, "videos"))).filter((f) => !f.startsWith("."));
    expect(saved).toHaveLength(1);
    expect((await readFile(path.join(tmp, "videos", saved[0]))).equals(FAKE_MP4)).toBe(true);

    // L’image téléversée dans ComfyUI a été effacée après la génération.
    expect(await readdir(path.join(tmp, "entree"))).toHaveLength(0);

    // Le workflow envoyé à ComfyUI contient les vraies valeurs.
    expect(uploads).toBe(1);
    expect(lastPrompt?.["1"].inputs.image).toBe("main.png");
    expect(lastPrompt?.["2"].inputs.text).toBe("la main se ferme en poing puis se rouvre");
    expect(lastPrompt?.["3"].inputs.length).toBe(121);
    expect(typeof lastPrompt?.["3"].inputs.seed).toBe("number");
    // Format vertical par défaut.
    expect(lastPrompt?.["3"].inputs.width).toBe(480);
    expect(lastPrompt?.["3"].inputs.height).toBe(832);
  }, 20_000);

  it("respecte output_path quand l’utilisateur choisit le fichier", async () => {
    const target = path.join(tmp, "choisi", "ma-main.mp4");
    const response = await client.callTool({
      name: "animer_image",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "poing", output_path: target, format: "horizontal" },
    });
    expect(response.isError).toBeFalsy();
    expect(lastPrompt?.["3"].inputs.width).toBe(832);
    expect(lastPrompt?.["3"].inputs.height).toBe(480);
    expect((await readFile(target)).equals(FAKE_MP4)).toBe(true);
  }, 20_000);

  it("mode brouillon : pleine taille, 3 s au plus et moins d’étapes", async () => {
    const response = await client.callTool({
      name: "animer_image",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "test brouillon", format: "carre", brouillon: true },
    });
    expect(response.isError).toBeFalsy();
    expect(lastPrompt?.["3"].inputs.width).toBe(640);
    expect(lastPrompt?.["3"].inputs.height).toBe(640);
    expect(lastPrompt?.["3"].inputs.steps).toBe(12);
    expect(lastPrompt?.["3"].inputs.length).toBe(73); // 3 s à 24 images/s
    const info = JSON.parse((response.content as Array<{ text: string }>)[0].text);
    expect(info.brouillon).toBe(true);

    // Sans brouillon : pleine taille et 20 étapes.
    await client.callTool({
      name: "animer_image",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "test normal", format: "carre" },
    });
    expect(lastPrompt?.["3"].inputs.width).toBe(640);
    expect(lastPrompt?.["3"].inputs.steps).toBe(20);
    expect(lastPrompt?.["3"].inputs.length).toBe(121); // 5 s
  }, 20_000);

  it("tir d’essai : la vidéo au complet en 6 étapes, avec la graine demandée", async () => {
    const response = await client.callTool({
      name: "animer_image",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "tir d’essai", format: "carre", tir_essai: "true", graine: "77" },
    });
    expect(response.isError).toBeFalsy();
    expect(lastPrompt?.["3"].inputs.steps).toBe(6);
    expect(lastPrompt?.["3"].inputs.length).toBe(121); // 5 s au complet, pas 3 s
    expect(lastPrompt?.["3"].inputs.seed).toBe(77);
    const info = JSON.parse((response.content as Array<{ text: string }>)[0].text);
    expect(info).toMatchObject({ tir_essai: true, graine: 77 });
    expect(info.conseil_tir_essai).toContain("graine=77");
  }, 20_000);

  it("arreter_calcul arrête la vidéo en calcul et oublie son numéro", async () => {
    await fetch(`http://127.0.0.1:${port}/test/bloquer/1`);
    try {
      const lance = await client.callTool({
        name: "lancer_animation",
        arguments: { image_path: path.join(tmp, "main.png"), prompt: "à arrêter", format: "carre" },
      });
      const { numero } = JSON.parse((lance.content as Array<{ text: string }>)[0].text);
      arrets = [];
      const arret = await client.callTool({ name: "arreter_calcul", arguments: { numero } });
      expect(arret.isError, JSON.stringify(arret.content)).toBeFalsy();
      const info = JSON.parse((arret.content as Array<{ text: string }>)[0].text);
      expect(info).toMatchObject({ statut: "arrete", numero, action: "calcul arrêté sur la carte graphique" });
      expect(arrets).toEqual([{ prompt_id: "tache-1" }]);
      // Le numéro n'existe plus : un deuxième arrêt est refusé proprement.
      const encore = await client.callTool({ name: "arreter_calcul", arguments: { numero } });
      expect(encore.isError).toBe(true);
    } finally {
      await fetch(`http://127.0.0.1:${port}/test/bloquer/0`);
    }
  }, 20_000);

  it("aperçu puis suite : le calcul est coupé en deux sans refaire le début", async () => {
    const avant = uploads;
    const lance = await client.callTool({
      name: "lancer_animation",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "aperçu", format: "carre", apercu: true, apercu_etape: "6", graine: 55, output_path: path.join(tmp, "coupe.mp4") },
    });
    expect(lance.isError, JSON.stringify(lance.content)).toBeFalsy();
    const { numero } = JSON.parse((lance.content as Array<{ text: string }>)[0].text);
    // Partie 1 : le début (0→6) et le pas d'aperçu (6→7), pas la suite.
    expect(lastPrompt?.["70"].inputs).toMatchObject({ add_noise: "enable", noise_seed: 55, steps: 20, start_at_step: 0, end_at_step: 6, return_with_leftover_noise: "enable" });
    expect(lastPrompt?.["71"].inputs).toMatchObject({ add_noise: "disable", start_at_step: 6, end_at_step: 7, return_with_leftover_noise: "disable" });
    expect(lastPrompt?.["80"]).toBeUndefined();
    const debut = JSON.stringify(lastPrompt?.["70"]);
    const image = lastPrompt?.["60"].inputs.image;

    const vu = await client.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 5 } });
    expect(vu.isError, JSON.stringify(vu.content)).toBeFalsy();
    const info = JSON.parse((vu.content as Array<{ text: string }>)[0].text);
    expect(info).toMatchObject({ apercu: true, numero, graine: 55 });
    expect(info.fichier_local).toBe(path.join(tmp, "coupe-apercu.mp4"));
    expect(info.prochaine_action.si_mouvement_bon).toEqual({ outil: "continuer_animation", numero });

    // Partie 2 : exactement le même début (ComfyUI le reprend de sa mémoire), puis la suite 6→fin.
    const suite = await client.callTool({ name: "continuer_animation", arguments: { numero } });
    expect(suite.isError, JSON.stringify(suite.content)).toBeFalsy();
    expect(JSON.stringify(lastPrompt?.["70"])).toBe(debut);
    expect(lastPrompt?.["60"].inputs.image).toBe(image);
    expect(lastPrompt?.["71"]).toBeUndefined();
    expect(lastPrompt?.["80"].inputs).toMatchObject({ add_noise: "disable", noise_seed: 55, start_at_step: 6, return_with_leftover_noise: "disable", latent_image: ["76", 0] });
    expect(uploads).toBe(avant + 1); // une seule image envoyée pour les deux parties
    const nouveau = JSON.parse((suite.content as Array<{ text: string }>)[0].text).numero;
    expect(nouveau).not.toBe(numero);
    const fin = await client.callTool({ name: "recuperer_video", arguments: { numero: nouveau, attente_secondes: 5 } });
    const infoFin = JSON.parse((fin.content as Array<{ text: string }>)[0].text);
    expect(infoFin).toMatchObject({ statut: "termine", suite_d_un_apercu: true, graine: 55 });
    expect(infoFin.fichier_local).toBe(path.join(tmp, "coupe.mp4"));
    // L'ancien numéro ne sert plus.
    const encore = await client.callTool({ name: "continuer_animation", arguments: { numero } });
    expect(encore.isError).toBe(true);
  }, 30_000);

  it("aperçu avec une image de fin : les deux images restent les mêmes pour la suite", async () => {
    const avant = uploads;
    const lance = await client.callTool({
      name: "lancer_animation",
      arguments: {
        image_path: path.join(tmp, "main.png"), image_fin_path: path.join(tmp, "main.png"),
        prompt: "aperçu début + fin", format: "carre", apercu: true, graine: 9,
      },
    });
    expect(lance.isError, JSON.stringify(lance.content)).toBeFalsy();
    const { numero } = JSON.parse((lance.content as Array<{ text: string }>)[0].text);
    expect(lastPrompt?.["55"].class_type).toBe("Wan22FirstLastFrameToVideoLatent");
    expect(lastPrompt?.["61"].inputs.image).toBeTruthy();
    // L'image de début ET l'image de fin sont remises propres avant l'aperçu.
    expect(lastPrompt?.["78"].inputs).toMatchObject({ destination: ["76", 0], source: ["77", 0], index: -1 });
    expect(lastPrompt?.["71"].inputs.latent_image).toEqual(["78", 0]);
    expect(lastPrompt?.["70"].inputs.end_at_step).toBe(6); // étape par défaut
    expect(uploads).toBe(avant + 2);
    const fin = lastPrompt?.["61"].inputs.image;

    await client.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 5 } });
    const suite = await client.callTool({ name: "continuer_animation", arguments: { numero } });
    expect(suite.isError, JSON.stringify(suite.content)).toBeFalsy();
    expect(lastPrompt?.["61"].inputs.image).toBe(fin);
    expect(lastPrompt?.["80"].inputs.latent_image).toEqual(["78", 0]);
    expect(uploads).toBe(avant + 2); // rien de renvoyé pour la suite
    const nouveau = JSON.parse((suite.content as Array<{ text: string }>)[0].text).numero;
    await client.callTool({ name: "recuperer_video", arguments: { numero: nouveau, attente_secondes: 5 } });
  }, 30_000);

  it("accepte « true » en texte pour un booléen (IA avec une vieille liste d’outils)", async () => {
    const response = await client.callTool({
      name: "animer_image",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "brouillon en texte", format: "carre", brouillon: "true" },
    });
    expect(response.isError, JSON.stringify(response.content)).toBeFalsy();
    expect(lastPrompt?.["3"].inputs.steps).toBe(12);
    // La liste des outils annonce toujours un vrai booléen.
    const outils = await client.listTools();
    const animer = outils.tools.find((t) => t.name === "animer_image")!;
    expect((animer.inputSchema.properties as Record<string, { type?: string }>).brouillon?.type).toBe("boolean");
  }, 20_000);

  it("mode parallèle : lance, répond tout de suite, puis récupère la vidéo", async () => {
    const started = await client.callTool({
      name: "lancer_animation",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "en parallèle", duree: 5 },
    });
    expect(started.isError).toBeFalsy();
    const info = JSON.parse((started.content as Array<{ text: string }>)[0].text);
    expect(info.statut).toBe("en_cours");
    expect(info.numero).toBeTruthy();

    const got = await client.callTool({
      name: "recuperer_video",
      arguments: { numero: info.numero, attente_secondes: 5 },
    });
    expect(got.isError).toBeFalsy();
    const content = got.content as Array<Record<string, any>>;
    expect(JSON.parse(content[0].text).statut).toBe("termine");
    const embedded = content.find((c) => c.type === "resource");
    expect(Buffer.from(embedded?.resource.blob, "base64").equals(FAKE_MP4)).toBe(true);

    const unknown = await client.callTool({ name: "recuperer_video", arguments: { numero: "999" } });
    expect(unknown.isError).toBe(true);
  }, 20_000);

  it("suivi : progression + prochaine action, et le numéro survit à un redémarrage de l’outil", async () => {
    await fetch(`http://127.0.0.1:${port}/test/bloquer/1`);
    const started = await client.callTool({
      name: "lancer_animation",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "suivi", duree: 5 },
    });
    const { numero, prochaine_action } = JSON.parse((started.content as Array<{ text: string }>)[0].text);
    expect(prochaine_action).toMatchObject({ outil: "recuperer_video", numero, attente_secondes: 100 });

    const attente = await client.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 0 } });
    const info = JSON.parse((attente.content as Array<{ text: string }>)[0].text);
    expect(info).toMatchObject({ statut: "en_cours", numero });
    expect(info.progression_estimee).toMatch(/%$/);
    expect(info.prochaine_action.outil).toBe("recuperer_video");

    // Un tout nouveau processus de l’outil (comme quand l’IA le relance) retrouve la tâche.
    const t2 = new StdioClientTransport({
      command: process.execPath,
      args: ["dist/index.js"],
      env: transportEnv,
      stderr: "pipe",
    });
    const c2 = new Client({ name: "test-redemarrage", version: "0.1.0" });
    await c2.connect(t2);
    try {
      await fetch(`http://127.0.0.1:${port}/test/bloquer/0`);
      const got = await c2.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 5 } });
      expect(got.isError, JSON.stringify(got.content)).toBeFalsy();
      expect(JSON.parse((got.content as Array<{ text: string }>)[0].text).statut).toBe("termine");
      // Une fois récupérée, la tâche est oubliée.
      const encore = await c2.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 0 } });
      expect(encore.isError).toBe(true);
    } finally {
      await t2.close();
    }
  }, 30_000);

  it("animer_image répond avec un numéro quand la vidéo est trop longue (Kimi)", async () => {
    await fetch(`http://127.0.0.1:${port}/test/bloquer/1`);
    const t3 = new StdioClientTransport({
      command: process.execPath,
      args: ["dist/index.js"],
      env: { ...transportEnv, ANIMER_ATTENTE_MAX_S: "1" },
      stderr: "pipe",
    });
    const c3 = new Client({ name: "test-attente-max", version: "0.1.0" });
    await c3.connect(t3);
    try {
      const debut = Date.now();
      const response = await c3.callTool({
        name: "animer_image",
        arguments: { image_path: path.join(tmp, "main.png"), prompt: "long", duree: 5 },
      });
      expect(response.isError).toBeFalsy();
      expect(Date.now() - debut).toBeLessThan(10_000);
      const info = JSON.parse((response.content as Array<{ text: string }>)[0].text);
      expect(info).toMatchObject({ statut: "en_cours" });
      expect(info.prochaine_action).toMatchObject({ outil: "recuperer_video", numero: info.numero });

      await fetch(`http://127.0.0.1:${port}/test/bloquer/0`);
      const got = await c3.callTool({ name: "recuperer_video", arguments: { numero: info.numero, attente_secondes: 5 } });
      expect(got.isError, JSON.stringify(got.content)).toBeFalsy();
      expect(JSON.parse((got.content as Array<{ text: string }>)[0].text).statut).toBe("termine");
    } finally {
      await fetch(`http://127.0.0.1:${port}/test/bloquer/0`);
      await t3.close();
    }
  }, 30_000);

  it("dit clairement quand ComfyUI a redémarré et a oublié la vidéo", async () => {
    await fetch(`http://127.0.0.1:${port}/test/bloquer/1`);
    const started = await client.callTool({
      name: "lancer_animation",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "perdue", duree: 5 },
    });
    const { numero } = JSON.parse((started.content as Array<{ text: string }>)[0].text);
    await fetch(`http://127.0.0.1:${port}/test/perdue/1`);
    try {
      // Historique en panne passagère : on ne conclut rien, le numéro reste valide.
      await fetch(`http://127.0.0.1:${port}/test/panne/1`);
      const doute = await client.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 0 } });
      expect(doute.isError).toBeFalsy();
      expect(JSON.parse((doute.content as Array<{ text: string }>)[0].text).statut).toBe("en_cours");
      await fetch(`http://127.0.0.1:${port}/test/panne/0`);

      const r = await client.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 0 } });
      expect(r.isError).toBe(true);
      expect((r.content as Array<{ text: string }>)[0].text).toContain("redémarré");
      // Le numéro est oublié : on ne tourne pas en rond.
      const encore = await client.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 0 } });
      expect((encore.content as Array<{ text: string }>)[0].text).toContain("Aucune vidéo");
    } finally {
      await fetch(`http://127.0.0.1:${port}/test/panne/0`);
      await fetch(`http://127.0.0.1:${port}/test/perdue/0`);
      await fetch(`http://127.0.0.1:${port}/test/bloquer/0`);
    }
  }, 20_000);

  it("faire_parler explique quoi installer quand la voix manque", async () => {
    const response = await client.callTool({ name: "faire_parler", arguments: { texte: "Attention!" } });
    expect(response.isError).toBe(true);
    expect((response.content as Array<{ text: string }>)[0].text).toContain("download_voices");
  }, 20_000);

  it("utilise le workflow « début + fin » quand on donne une image de fin", async () => {
    const avant = uploads;
    const response = await client.callTool({
      name: "animer_image",
      arguments: {
        image_path: path.join(tmp, "main.png"),
        image_fin_path: path.join(tmp, "main.png"),
        prompt: "le chapeau tombe par terre",
        duree: 3,
      },
    });
    expect(response.isError).toBeFalsy();
    const info = JSON.parse((response.content as Array<{ text: string }>)[0].text);
    expect(info.mode).toBe("image de début + image de fin");
    expect(uploads - avant).toBe(2);
    expect(lastPrompt?.["1"].inputs.image).toBe("main.png");
    expect(lastPrompt?.["4"].inputs.image).toBe("main.png");
  }, 20_000);

  it("explique clairement quand ComfyUI n’est pas lancé", async () => {
    fakeComfy.close();
    const response = await client.callTool({
      name: "animer_image",
      arguments: { image_path: path.join(tmp, "main.png"), prompt: "test arrêt" },
    });
    expect(response.isError).toBe(true);
    const text = (response.content as Array<{ text: string }>)[0].text;
    expect(text).toContain("ComfyUI");
  }, 20_000);
});
