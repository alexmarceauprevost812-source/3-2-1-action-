// Essai rapide de faire_parler_personnage, sans passer par un chat.
// Utilisation : node scripts/essai-parole.mjs [image] [voix.wav] [emotion]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const image = path.resolve(process.argv[2] ?? path.join(racine, "images", "lutin.png"));
const voix = path.resolve(process.argv[3] ?? path.join(racine, "sons", "voix-lutin-alex.wav"));
const emotion = process.argv[4] ?? "happy";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(racine, "dist", "index.js")],
  cwd: racine,
  stderr: "ignore",
});
const client = new Client({ name: "essai-parole", version: "1.0.0" });
await client.connect(transport);

console.log(`Image : ${image}\nVoix  : ${voix}\nÉmotion : ${emotion}\n`);
const lance = await client.callTool({
  name: "faire_parler_personnage",
  arguments: { image_path: image, audio_path: voix, emotion },
}, undefined, { timeout: 120_000 });
const texte = lance.content[0].text;
if (lance.isError) {
  console.error("Erreur :", texte);
  await client.close();
  process.exit(1);
}
const { numero } = JSON.parse(texte);
console.log(`Lancé (numéro ${numero}). Ta carte graphique travaille...`);

for (let essai = 1; essai <= 45; essai++) {
  const r = await client.callTool({ name: "recuperer_video", arguments: { numero, attente_secondes: 40 } }, undefined, { timeout: 120_000 });
  const info = r.content[0].text;
  if (r.isError) {
    console.error("Erreur :", info);
    break;
  }
  const json = JSON.parse(info);
  if (json.statut === "termine") {
    console.log("\nTerminé !", JSON.stringify(json, null, 2));
    break;
  }
  console.log(`... encore en calcul (${json.ecoule_secondes} s)`);
}
await client.close();
