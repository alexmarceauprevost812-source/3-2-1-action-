// Ajoute 3-2-1-action dans la configuration de l'application Claude (Windows).
const fs = require("fs");
const path = require("path");

const candidats = [
  path.join(process.env.LOCALAPPDATA || "", "Claude-Data", "claude_pzs8sxrjxfjjc", "claude_desktop_config.json"),
  path.join(process.env.APPDATA || "", "Claude", "claude_desktop_config.json"),
];
const fichier = candidats.find((f) => fs.existsSync(f));
if (!fichier) {
  console.error("Fichier de configuration de Claude introuvable.");
  process.exit(1);
}

const texte = fs.readFileSync(fichier, "utf8");
const config = JSON.parse(texte);
fs.writeFileSync(fichier + ".sauvegarde", texte);

config.mcpServers = config.mcpServers || {};
config.mcpServers["3-2-1-action"] = {
  command: "node",
  args: [path.resolve(__dirname, "..", "dist", "index.js")],
};
fs.writeFileSync(fichier, JSON.stringify(config, null, 2));

console.log("OK : 3-2-1-action ajouté dans", fichier);
console.log(JSON.stringify(config.mcpServers, null, 2));
