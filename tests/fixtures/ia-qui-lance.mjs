// Joue le rôle de l'IA : ouvre l'outil, lance une vidéo, note la réponse, puis reste ouverte.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "node:fs";

const transport = new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env: process.env, stderr: "inherit" });
const client = new Client({ name: "ia-dans-un-job", version: "0.1.0" });
await client.connect(transport);
const r = await client.callTool({
  name: "lancer_animation",
  arguments: { image_path: process.env.ESSAI_IMAGE, prompt: "longue vidéo", duree: 3 },
});
fs.writeFileSync(`${process.env.ESSAI_REPONSE}.tmp`, r.content[0].text);
fs.writeFileSync(`${process.env.ESSAI_REPONSE}.pid`, String(transport.pid));
fs.renameSync(`${process.env.ESSAI_REPONSE}.tmp`, process.env.ESSAI_REPONSE);
setInterval(() => {}, 1000);
