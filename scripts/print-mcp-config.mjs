import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
console.log(
  JSON.stringify(
    {
      mcpServers: {
        "3-2-1-action": {
          command: process.execPath,
          args: [path.join(root, "dist", "index.js")],
        },
      },
    },
    null,
    2,
  ),
);
