// 3, 2, 1… Action ! — créé par Alex Marceau Prevost. Licence MIT (voir LICENSE).
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer } from "./server.js";
import { arreterComfyALaDeconnexion } from "./comfy-auto.js";

const server = createMcpServer();
await server.connect(new StdioServerTransport());
arreterComfyALaDeconnexion();
console.error("3-2-1-action : serveur MCP stdio prêt.");
