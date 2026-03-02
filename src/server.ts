import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTaskTools } from "./tools/tasks.js";
import { registerProjectTools } from "./tools/projects.js";
import { registerFolderTools } from "./tools/folders.js";
import { registerTagTools } from "./tools/tags.js";
import { registerPerspectiveTools } from "./tools/perspectives.js";
import { registerForecastTools } from "./tools/forecast.js";
import { registerDatabaseTools } from "./tools/database.js";
import { registerSelectionTools } from "./tools/selection.js";
import { registerSettingsTools } from "./tools/settings.js";

export function createServer(): McpServer {
  const server = new McpServer({
    name: "omnifocus-mcp",
    version: "0.1.0",
  });

  registerTaskTools(server);
  registerProjectTools(server);
  registerFolderTools(server);
  registerTagTools(server);
  registerPerspectiveTools(server);
  registerForecastTools(server);
  registerDatabaseTools(server);
  registerSelectionTools(server);
  registerSettingsTools(server);

  return server;
}
