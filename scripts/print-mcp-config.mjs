import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
console.log(
  JSON.stringify(
    {
      mcpServers: {
        "3-2-1-action": {
          command: "node",
          args: [path.join(root, "dist", "index.js")],
          env: {
            FAL_KEY: "RENSEIGNER_DANS_LA_CONFIGURATION",
            GEMINI_API_KEY: "RENSEIGNER_DANS_LA_CONFIGURATION",
          },
        },
      },
    },
    null,
    2,
  ),
);
