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
      prompts.push(req.body.prompt);
      res.json({ prompt_id: `tache-${prompts.length}` });
    });
    app.get("/history/:id", (req, res) =>
      res.json({
        [req.params.id]: {
          status: { status_str: "success" },
          outputs: { "9": { gifs: [{ filename: `${req.params.id}.mp4`, subfolder: "", type: "output" }] } },
        },
      }),
    );
    app.get("/queue", (_req, res) => res.json({ queue_running: [], queue_pending: [] }));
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
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    await writeFile(path.join(tmp, "a.png"), png);
    await writeFile(path.join(tmp, "b.png"), png);

    transport = new StdioClientTransport({
      command: process.execPath,
      args: ["dist/index.js"],
      env: {
        ...(process.env as Record<string, string>),
        ELECTRON_RUN_AS_NODE: "1",
        VIDEO_BACKEND: "local",
        COMFYUI_URL: `http://127.0.0.1:${port}`,
        COMFYUI_WORKFLOW: path.join(tmp, "wf.json"),
        COMFYUI_WORKFLOW_DEBUT_FIN: path.join(tmp, "wf-fin.json"),
        COMFYUI_POLL_MS: "50",
        SORTIE_VIDEOS: path.join(tmp, "videos"),
      },
      stderr: "pipe",
    });
    client = new Client({ name: "test-film", version: "0.1.0" });
    await client.connect(transport);
  }, 30_000);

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
