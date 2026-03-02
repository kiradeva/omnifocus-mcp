import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { executeJxa } from "../jxa/executor.js";

function errorResult(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text" as const, text: JSON.stringify({ error: msg }) }], isError: true as const };
}

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

export function registerDatabaseTools(server: McpServer): void {
  // ── save_database ────────────────────────────────────────────
  server.tool(
    "save_database",
    "Save the OmniFocus database (triggers sync)",
    {},
    async () => {
      try {
        await executeJxa(`
          save();
          return JSON.stringify({ saved: true });
        `);
        return ok({ saved: true });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── sync_database ────────────────────────────────────────────
  server.tool(
    "sync_database",
    "Trigger an OmniFocus sync",
    {},
    async () => {
      try {
        await executeJxa(`
          document.sync();
          return JSON.stringify({ syncing: true });
        `);
        return ok({ syncing: true });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── undo ─────────────────────────────────────────────────────
  server.tool(
    "undo",
    "Undo the last action in OmniFocus",
    {},
    async () => {
      try {
        const result = await executeJxa(`
          if (!canUndo) throw new Error("Nothing to undo");
          undo();
          return JSON.stringify({ undone: true });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── redo ─────────────────────────────────────────────────────
  server.tool(
    "redo",
    "Redo the last undone action in OmniFocus",
    {},
    async () => {
      try {
        const result = await executeJxa(`
          if (!canRedo) throw new Error("Nothing to redo");
          redo();
          return JSON.stringify({ redone: true });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
