// Vérifie si l'application Claude a bien gardé 3-2-1-action, et montre ses journaux.
const fs = require("fs");
const path = require("path");
const base = path.join(process.env.LOCALAPPDATA || "", "Claude-Data", "claude_pzs8sxrjxfjjc");
const fichier = path.join(base, "claude_desktop_config.json");

try {
  const c = JSON.parse(fs.readFileSync(fichier, "utf8"));
  const ok = c.mcpServers && c.mcpServers["3-2-1-action"];
  console.log(ok ? "1) Config : 3-2-1-action est TOUJOURS là." : "1) Config : 3-2-1-action a DISPARU (l'appli a réécrit le fichier).");
} catch (e) {
  console.log("1) Config illisible :", e.message);
}

const dossiers = [path.join(base, "logs"), path.join(process.env.APPDATA || "", "Claude", "logs")];
let trouve = false;
for (const d of dossiers) {
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d).filter((n) => /mcp/i.test(n))) {
    trouve = true;
    const lignes = fs.readFileSync(path.join(d, f), "utf8").trim().split(/\r?\n/).slice(-8);
    console.log(`\n2) Journal ${f} :\n` + lignes.join("\n"));
  }
}
if (!trouve) console.log("2) Aucun journal MCP trouvé : l'appli n'a pas encore essayé de lancer l'outil.");

const dist = path.resolve(__dirname, "..", "dist", "index.js");
console.log(`\n3) Programme de l'outil : ${fs.existsSync(dist) ? "présent" : "ABSENT"} (${dist})`);
