import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { executeJxa } from "../jxa/executor.js";

function errorResult(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text" as const, text: JSON.stringify({ error: msg }) }], isError: true as const };
}

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

export function registerPerspectiveTools(server: McpServer): void {
  // ── list_perspectives ────────────────────────────────────────
  server.tool(
    "list_perspectives",
    "List all built-in and custom perspectives",
    {},
    async () => {
      try {
        const result = await executeJxa(`
          var builtins = [
            { id: "inbox", name: "Inbox", type: "builtin" },
            { id: "projects", name: "Projects", type: "builtin" },
            { id: "tags", name: "Tags", type: "builtin" },
            { id: "flagged", name: "Flagged", type: "builtin" },
            { id: "forecast", name: "Forecast", type: "builtin" },
            { id: "review", name: "Review", type: "builtin" }
          ];
          var customs = Perspective.Custom.all.map(function(p) {
            return { id: p.id.primaryKey, name: p.name, type: "custom" };
          });
          return JSON.stringify({ perspectives: builtins.concat(customs) });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── show_perspective ─────────────────────────────────────────
  server.tool(
    "show_perspective",
    "Navigate the front window to a perspective",
    {
      name: z.string().describe("Perspective name (e.g. 'Inbox', 'Flagged', or a custom perspective name)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          var win = document.windows[0];
          var builtinMap = {
            "inbox": Perspective.BuiltIn.Inbox,
            "projects": Perspective.BuiltIn.Projects,
            "tags": Perspective.BuiltIn.Tags,
            "flagged": Perspective.BuiltIn.Flagged,
            "forecast": Perspective.BuiltIn.Forecast,
            "review": Perspective.BuiltIn.Review
          };
          var nameLower = ${JSON.stringify(params.name)}.toLowerCase();
          var perspective = builtinMap[nameLower];
          if (!perspective) {
            perspective = Perspective.Custom.byName(${JSON.stringify(params.name)});
          }
          if (!perspective) throw new Error("Perspective not found: " + ${JSON.stringify(params.name)});
          win.perspective = perspective;
          return JSON.stringify({ shown: true, name: ${JSON.stringify(params.name)} });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
