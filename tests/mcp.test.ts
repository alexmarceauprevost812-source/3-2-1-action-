import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let client: Client;
let transport: StdioClientTransport;

beforeAll(async () => {
  transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    stderr: "pipe",
  });
  transport.stderr?.on("data", (chunk: Buffer) => {
    console.error(`Serveur MCP de test : ${chunk.toString()}`);
  });
  client = new Client({ name: "test-action", version: "0.1.0" });
  await client.connect(transport);
}, 20_000);

afterAll(async () => {
  await transport?.close();
});

describe("serveur MCP réel", () => {
  it("expose les outils attendus", async () => {
    const response = await client.listTools();
    expect(response.tools.map((tool) => tool.name).sort()).toEqual([
      "animer_image",
      "cloner_voix",
      "creer_image",
      "enregistrer_voix",
      "extraire_image",
      "faire_parler",
      "faire_parler_personnage",
      "lancer_animation",
      "lister_micros",
      "lister_voix",
      "monter_film",
      "questionner_video",
      "recuperer_video",
      "regarder_video",
      "transcrire",
      "verifier_configuration",
    ]);
  });

  it("répond au diagnostic sans révéler de clé", async () => {
    const response = await client.callTool({
      name: "verifier_configuration",
      arguments: {},
    });
    const text = response.content[0]?.type === "text" ? response.content[0].text : "";
    const status = JSON.parse(text);
    // L’outil est signé : nom, auteur et licence.
    expect(status.outil).toMatchObject({ auteur: "Alex Marceau Prevost", licence: "MIT" });
    expect(client.getServerVersion()?.name).toBe("3-2-1-action");
    expect(status.animation).toHaveProperty("configuree");
    expect(status.analyse_video).toHaveProperty("configuree");
    expect(text).not.toContain(process.env.FAL_KEY || "cle-inexistante");
    expect(text).not.toContain(process.env.GEMINI_API_KEY || "cle-inexistante");
  });
});
