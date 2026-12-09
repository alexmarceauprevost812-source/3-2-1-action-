import express from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer } from "./server.js";
import { configurationStatus } from "./config.js";

const app = express();
app.use(express.json({ limit: "2mb" }));

app.get("/sante", (_request, response) => {
  response.json({ statut: "pret", configuration: configurationStatus() });
});

app.post("/mcp", async (request, response) => {
  const server = createMcpServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  response.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  } catch (error) {
    console.error("Erreur de requête MCP :", error);
    if (!response.headersSent) {
      response.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Erreur interne du serveur MCP." },
        id: null,
      });
    }
  }
});

app.get("/mcp", (_request, response) => {
  response.status(405).json({ erreur: "Utilise POST pour ce connecteur MCP sans état." });
});

const port = Number.parseInt(process.env.MCP_HTTP_PORT || "3100", 10);
const host = process.env.MCP_HTTP_HOST || "127.0.0.1";
app.listen(port, host, () => {
  console.log(`3-2-1-action : MCP HTTP prêt sur http://${host}:${port}/mcp`);
});
