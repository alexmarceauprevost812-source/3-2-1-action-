// Faux ComfyUI pour les tests du démarrage automatique : se lance comme
// « python main.py --listen 127.0.0.1 --port N » et répond aux mêmes adresses.
import http from "node:http";
import fs from "node:fs";

const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]);
const marqueur = process.env.FAUX_COMFY_MARQUEUR;
if (marqueur) fs.writeFileSync(marqueur, String(process.pid));

const MP4 = Buffer.from("00000018667479706d703432faux-mp4-auto", "utf8");
let polls = 0;
// FAUX_COMFY_BLOQUER=1 : la vidéo « calcule » sans jamais finir (elle reste dans la file).
const bloquer = process.env.FAUX_COMFY_BLOQUER === "1";

// Démarre « lentement », comme le vrai ComfyUI qui charge ses nœuds.
setTimeout(() => {
  http
    .createServer((req, res) => {
      const json = (o) => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(o));
      };
      req.resume();
      req.on("end", () => {
        const url = new URL(req.url, "http://x");
        if (url.pathname === "/system_stats") return json({ system: {} });
        if (url.pathname === "/upload/image") return json({ name: "img.png", subfolder: "", type: "input" });
        if (url.pathname === "/prompt") return json({ prompt_id: "auto-1" });
        if (url.pathname === "/queue") return json({ queue_running: bloquer ? [[0, "auto-1"]] : [], queue_pending: [] });
        if (url.pathname.startsWith("/history/")) {
          polls += 1;
          if (polls < 2 || bloquer) return json({});
          return json({
            "auto-1": {
              status: { status_str: "success" },
              outputs: { "9": { gifs: [{ filename: "auto.mp4", subfolder: "", type: "output" }] } },
            },
          });
        }
        if (url.pathname === "/view") {
          res.setHeader("content-type", "video/mp4");
          return res.end(MP4);
        }
        res.statusCode = 404;
        res.end();
      });
    })
    .listen(port, "127.0.0.1");
}, 400);
