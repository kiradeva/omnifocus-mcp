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

export function registerSelectionTools(server: McpServer): void {
  // ── get_selection ────────────────────────────────────────────
  server.tool(
    "get_selection",
    "Get the currently selected tasks, projects, folders, and tags in the front window",
    {},
    async () => {
      try {
        const result = await executeJxa(`
          var win = document.windows[0];
          var sel = win.selection;
          return JSON.stringify({
            tasks: sel.tasks.map(function(t) {
              return { id: t.id.primaryKey, name: t.name, completed: t.completed };
            }),
            projects: sel.projects.map(function(p) {
              return { id: p.id.primaryKey, name: p.name, status: p.status.name };
            }),
            folders: sel.folders.map(function(f) {
              return { id: f.id.primaryKey, name: f.name };
            }),
            tags: sel.tags.map(function(tag) {
              return { id: tag.id.primaryKey, name: tag.name };
            })
          });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── select_objects ───────────────────────────────────────────
  server.tool(
    "select_objects",
    "Select specific objects by ID in the front window",
    {
      taskIds: z.array(z.string()).optional().describe("Task IDs to select"),
      projectIds: z.array(z.string()).optional().describe("Project IDs to select"),
      folderIds: z.array(z.string()).optional().describe("Folder IDs to select"),
      tagIds: z.array(z.string()).optional().describe("Tag IDs to select"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          var win = document.windows[0];
          var objects = [];
          ${params.taskIds ? `
            ${JSON.stringify(params.taskIds)}.forEach(function(id) {
              var t = Task.byIdentifier(id);
              if (t) objects.push(t);
            });
          ` : ""}
          ${params.projectIds ? `
            ${JSON.stringify(params.projectIds)}.forEach(function(id) {
              var p = Project.byIdentifier(id);
              if (p) objects.push(p);
            });
          ` : ""}
          ${params.folderIds ? `
            ${JSON.stringify(params.folderIds)}.forEach(function(id) {
              var f = Folder.byIdentifier(id);
              if (f) objects.push(f);
            });
          ` : ""}
          ${params.tagIds ? `
            ${JSON.stringify(params.tagIds)}.forEach(function(id) {
              var tag = Tag.byIdentifier(id);
              if (tag) objects.push(tag);
            });
          ` : ""}
          win.selectObjects(objects);
          return JSON.stringify({ selected: objects.length });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
