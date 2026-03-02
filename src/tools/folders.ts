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

const SERIALIZE_FOLDER = `
function serializeFolder(f) {
  return {
    id: f.id.primaryKey,
    name: f.name,
    status: f.status.name,
    parentFolderId: f.parent ? f.parent.id.primaryKey : null,
    parentFolderName: f.parent ? f.parent.name : null,
    projectCount: f.projects.length,
    folderCount: f.folders.length,
    added: f.added ? f.added.toISOString() : null,
    modified: f.modified ? f.modified.toISOString() : null
  };
}
`;

export function registerFolderTools(server: McpServer): void {
  // ── create_folder ────────────────────────────────────────────
  server.tool(
    "create_folder",
    "Create a new folder in OmniFocus",
    {
      name: z.string().describe("Folder name"),
      parentFolderId: z.string().optional().describe("Parent folder ID (omit for top-level)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_FOLDER}
          var pos = null;
          ${params.parentFolderId ? `
            var parent = Folder.byIdentifier(${JSON.stringify(params.parentFolderId)});
            if (!parent) throw new Error("Parent folder not found: " + ${JSON.stringify(params.parentFolderId)});
            pos = parent.ending;
          ` : ""}
          var f = new Folder(${JSON.stringify(params.name)}, pos);
          return JSON.stringify(serializeFolder(f));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── get_folder ───────────────────────────────────────────────
  server.tool(
    "get_folder",
    "Get a folder by ID with its contents summary",
    {
      folderId: z.string().describe("Folder ID"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_FOLDER}
          var f = Folder.byIdentifier(${JSON.stringify(params.folderId)});
          if (!f) throw new Error("Folder not found: " + ${JSON.stringify(params.folderId)});
          var data = serializeFolder(f);
          data.projects = f.projects.map(function(p) {
            return { id: p.id.primaryKey, name: p.name, status: p.status.name };
          });
          data.folders = f.folders.map(function(child) {
            return { id: child.id.primaryKey, name: child.name, status: child.status.name };
          });
          return JSON.stringify(data);
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── list_folders ─────────────────────────────────────────────
  server.tool(
    "list_folders",
    "List/search folders",
    {
      filter: z.enum(["active", "dropped", "all"]).optional().describe("Folder status filter (default: active)"),
      parentFolderId: z.string().optional().describe("Filter to children of this folder"),
      searchText: z.string().optional().describe("Search folder names"),
    },
    async (params) => {
      try {
        const filter = params.filter || "active";
        const result = await executeJxa(`
          ${SERIALIZE_FOLDER}
          var folders;
          ${params.parentFolderId ? `
            var parent = Folder.byIdentifier(${JSON.stringify(params.parentFolderId)});
            if (!parent) throw new Error("Folder not found: " + ${JSON.stringify(params.parentFolderId)});
            folders = parent.folders.slice(0);
          ` : `
            folders = flattenedFolders.slice(0);
          `}
          var filter = ${JSON.stringify(filter)};
          if (filter === "active") {
            folders = folders.filter(function(f) { return f.status === Folder.Status.Active; });
          } else if (filter === "dropped") {
            folders = folders.filter(function(f) { return f.status === Folder.Status.Dropped; });
          }

          ${params.searchText ? `
            var searchLower = ${JSON.stringify(params.searchText)}.toLowerCase();
            folders = folders.filter(function(f) { return f.name.toLowerCase().indexOf(searchLower) !== -1; });
          ` : ""}

          return JSON.stringify({
            items: folders.map(serializeFolder),
            totalCount: folders.length
          });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── update_folder ────────────────────────────────────────────
  server.tool(
    "update_folder",
    "Update folder name and/or status",
    {
      folderId: z.string().describe("Folder ID to update"),
      name: z.string().optional().describe("New folder name"),
      status: z.enum(["active", "dropped"]).optional().describe("New folder status"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_FOLDER}
          var f = Folder.byIdentifier(${JSON.stringify(params.folderId)});
          if (!f) throw new Error("Folder not found: " + ${JSON.stringify(params.folderId)});
          ${params.name !== undefined ? `f.name = ${JSON.stringify(params.name)};` : ""}
          ${params.status ? `
            f.status = ${params.status === "active" ? "Folder.Status.Active" : "Folder.Status.Dropped"};
          ` : ""}
          return JSON.stringify(serializeFolder(f));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── delete_folder ────────────────────────────────────────────
  server.tool(
    "delete_folder",
    "Permanently delete a folder from the database",
    { folderId: z.string().describe("Folder ID to delete") },
    async (params) => {
      try {
        await executeJxa(`
          var f = Folder.byIdentifier(${JSON.stringify(params.folderId)});
          if (!f) throw new Error("Folder not found: " + ${JSON.stringify(params.folderId)});
          deleteObject(f);
          return JSON.stringify({ deleted: true });
        `);
        return ok({ deleted: true, folderId: params.folderId });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── move_folder ──────────────────────────────────────────────
  server.tool(
    "move_folder",
    "Move a folder to a different parent folder",
    {
      folderId: z.string().describe("Folder ID to move"),
      parentFolderId: z.string().nullable().optional().describe("Destination folder ID (null/omit for top-level)"),
      position: z.enum(["beginning", "ending"]).optional().describe("Position in destination (default: ending)"),
    },
    async (params) => {
      try {
        const pos = params.position || "ending";
        const result = await executeJxa(`
          ${SERIALIZE_FOLDER}
          var f = Folder.byIdentifier(${JSON.stringify(params.folderId)});
          if (!f) throw new Error("Folder not found: " + ${JSON.stringify(params.folderId)});
          ${params.parentFolderId ? `
            var parent = Folder.byIdentifier(${JSON.stringify(params.parentFolderId)});
            if (!parent) throw new Error("Destination folder not found: " + ${JSON.stringify(params.parentFolderId)});
            moveSections([f], parent.${pos});
          ` : `
            moveSections([f], library.${pos});
          `}
          return JSON.stringify(serializeFolder(f));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
