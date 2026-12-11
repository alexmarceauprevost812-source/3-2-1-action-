import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import express from "express";
import { mkdtemp, readdir } from "node:fs/promises";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { trouverImage } from "../src/image.js";

// PNG 1×1 valide : ce que le faux ComfyUI renvoie.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

let faux: Server;
let tmp = "";
let dernierWorkflow: Record<string, { class_type: string; inputs: Record<string, unknown> }> | null = null;
let client: Client;
let transport: StdioClientTransport;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: "5mb" }));
  app.post("/prompt", (req, res) => {
    dernierWorkflow = req.body.prompt;
    res.json({ prompt_id: "img-1" });
  });
  let polls = 0;
  app.get("/history/:id", (req, res) => {
    polls += 1;
    if (polls < 2) return res.json({});
    res.json({
      [req.params.id]: {
        status: { status_str: "success" },
        outputs: { "10": { images: [{ filename: "3-2-1-action-image_00001_.png", subfolder: "", type: "output" }] } },
      },
    });
  });
  app.get("/view", (_req, res) => res.type("image/png").send(PNG));
  await new Promise<void>((ok) => {
    faux = app.listen(0, "127.0.0.1", () => ok());
  });
  const port = (faux.address() as { port: number }).port;
  tmp = await mkdtemp(path.join(os.tmpdir(), "321-img-"));

  transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    env: {
      ...(process.env as Record<string, string>),
      ELECTRON_RUN_AS_NODE: "1",
      VIDEO_BACKEND: "local",
      COMFYUI_URL: `http://127.0.0.1:${port}`,
      COMFYUI_POLL_MS: "50",
      COMFYUI_DEMARRAGE_AUTO: "non",
      SORTIE_VIDEOS: path.join(tmp, "sorties"),
    },
    stderr: "pipe",
  });
  client = new Client({ name: "test-image", version: "0.1.0" });
  await client.connect(transport);
}, 20_000);

async function serveurSansImage() {
  const port = (faux.address() as { port: number }).port;
  const t = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    env: {
      ...(process.env as Record<string, string>),
      ELECTRON_RUN_AS_NODE: "1",
      COMFYUI_URL: `http://127.0.0.1:${port}`,
      COMFYUI_POLL_MS: "50",
      COMFYUI_DEMARRAGE_AUTO: "non",
      SORTIE_VIDEOS: path.join(tmp, "sorties-kimi"),
      IMAGE_DANS_CHAT: "non",
    },
    stderr: "pipe",
  });
  const c = new Client({ name: "test-kimi", version: "0.1.0" });
  await c.connect(t);
  return { c, t };
}

afterAll(async () => {
  await transport?.close();
  faux?.close();
});

describe("creer_image (Z-Image-Turbo)", () => {
  it("trouve l’image parmi les sorties de ComfyUI", () => {
    expect(trouverImage({ "1": { images: [{ filename: "a.png", type: "temp" }] } })).toBeNull();
    expect(trouverImage({ "10": { images: [{ filename: "b.png", type: "output" }] } })).toEqual({
      filename: "b.png",
      type: "output",
    });
  });

  it("envoie le bon workflow et renvoie l’image dans la réponse", async () => {
    const r = (await client.callTool({
      name: "creer_image",
      arguments: { prompt: "un lutin québécois avec une tuque rouge", format: "horizontal", graine: 42 },
    })) as { isError?: boolean; content: Array<{ type: string; text?: string; data?: string; mimeType?: string }> };

    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    const image = r.content.find((c) => c.type === "image");
    expect(image?.mimeType).toBe("image/png");
    expect(Buffer.from(image!.data!, "base64").equals(PNG)).toBe(true);

    const info = JSON.parse(r.content[0]!.text!);
    expect(info).toMatchObject({ largeur: 1344, hauteur: 768, graine: 42 });
    expect(await readdir(path.join(tmp, "sorties"))).toHaveLength(1);

    // Les marqueurs sont remplacés par de vraies valeurs (nombres pour la taille et la graine).
    expect(dernierWorkflow!["5"]!.inputs.text).toBe("un lutin québécois avec une tuque rouge");
    expect(dernierWorkflow!["7"]!.inputs).toMatchObject({ width: 1344, height: 768 });
    expect(dernierWorkflow!["8"]!.inputs.seed).toBe(42);
    expect(dernierWorkflow!["1"]!.inputs.unet_name).toBe("z_image_turbo_bf16.safetensors");
  });

  it("ne met pas l’image dans la réponse quand IMAGE_DANS_CHAT=non (Kimi)", async () => {
    const { c, t } = await serveurSansImage();
    try {
      const r = (await c.callTool({ name: "creer_image", arguments: { prompt: "un sapin" } })) as {
        isError?: boolean;
        content: Array<{ type: string }>;
      };
      expect(r.isError).toBeFalsy();
      expect(r.content.some((x) => x.type === "image")).toBe(false);
      expect(r.content.some((x) => x.type === "resource_link")).toBe(false);
      expect(r.content).toHaveLength(1);
      expect(await readdir(path.join(tmp, "sorties-kimi"))).toHaveLength(1);
    } finally {
      await t.close();
    }
  }, 20_000);
});
