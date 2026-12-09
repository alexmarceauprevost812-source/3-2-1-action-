import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer } from "./server.js";

const server = createMcpServer();
await server.connect(new StdioServerTransport());
console.error("3-2-1-action : serveur MCP stdio prêt.");
