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

const SERIALIZE_TAG = `
function serializeTag(tag) {
  return {
    id: tag.id.primaryKey,
    name: tag.name,
    status: tag.status.name,
    allowsNextAction: tag.allowsNextAction,
    parentTagId: tag.parent ? tag.parent.id.primaryKey : null,
    parentTagName: tag.parent ? tag.parent.name : null,
    childTagCount: tag.children.length,
    taskCount: tag.tasks.length,
    availableTaskCount: tag.availableTasks.length,
    remainingTaskCount: tag.remainingTasks.length,
    added: tag.added ? tag.added.toISOString() : null,
    modified: tag.modified ? tag.modified.toISOString() : null
  };
}
`;

export function registerTagTools(server: McpServer): void {
  // ── create_tag ───────────────────────────────────────────────
  server.tool(
    "create_tag",
    "Create a new tag in OmniFocus",
    {
      name: z.string().describe("Tag name"),
      parentTagId: z.string().optional().describe("Parent tag ID (for nested tags)"),
      allowsNextAction: z.boolean().optional().describe("Whether this tag allows next actions (default: true)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TAG}
          var pos = null;
          ${params.parentTagId ? `
            var parent = Tag.byIdentifier(${JSON.stringify(params.parentTagId)});
            if (!parent) throw new Error("Parent tag not found: " + ${JSON.stringify(params.parentTagId)});
            pos = parent.ending;
          ` : ""}
          var tag = new Tag(${JSON.stringify(params.name)}, pos);
          ${params.allowsNextAction !== undefined ? `tag.allowsNextAction = ${params.allowsNextAction};` : ""}
          return JSON.stringify(serializeTag(tag));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── get_tag ──────────────────────────────────────────────────
  server.tool(
    "get_tag",
    "Get a tag by ID with task and project counts",
    {
      tagId: z.string().describe("Tag ID"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TAG}
          var tag = Tag.byIdentifier(${JSON.stringify(params.tagId)});
          if (!tag) throw new Error("Tag not found: " + ${JSON.stringify(params.tagId)});
          var data = serializeTag(tag);
          data.childTags = tag.children.map(function(c) {
            return { id: c.id.primaryKey, name: c.name, status: c.status.name };
          });
          return JSON.stringify(data);
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── list_tags ────────────────────────────────────────────────
  server.tool(
    "list_tags",
    "List/search tags",
    {
      filter: z.enum(["active", "onHold", "dropped", "all"]).optional().describe("Tag status filter (default: active)"),
      parentTagId: z.string().optional().describe("Filter to children of this tag"),
      searchText: z.string().optional().describe("Search tag names"),
    },
    async (params) => {
      try {
        const filter = params.filter || "active";
        const result = await executeJxa(`
          ${SERIALIZE_TAG}
          var tags;
          ${params.parentTagId ? `
            var parent = Tag.byIdentifier(${JSON.stringify(params.parentTagId)});
            if (!parent) throw new Error("Tag not found: " + ${JSON.stringify(params.parentTagId)});
            tags = parent.children.slice(0);
          ` : `
            tags = flattenedTags.slice(0);
          `}
          var filter = ${JSON.stringify(filter)};
          if (filter === "active") {
            tags = tags.filter(function(t) { return t.status === Tag.Status.Active; });
          } else if (filter === "onHold") {
            tags = tags.filter(function(t) { return t.status === Tag.Status.OnHold; });
          } else if (filter === "dropped") {
            tags = tags.filter(function(t) { return t.status === Tag.Status.Dropped; });
          }

          ${params.searchText ? `
            var searchLower = ${JSON.stringify(params.searchText)}.toLowerCase();
            tags = tags.filter(function(t) { return t.name.toLowerCase().indexOf(searchLower) !== -1; });
          ` : ""}

          return JSON.stringify({
            items: tags.map(serializeTag),
            totalCount: tags.length
          });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── update_tag ───────────────────────────────────────────────
  server.tool(
    "update_tag",
    "Update tag name, status, or allowsNextAction",
    {
      tagId: z.string().describe("Tag ID to update"),
      name: z.string().optional().describe("New tag name"),
      status: z.enum(["active", "onHold", "dropped"]).optional().describe("New tag status"),
      allowsNextAction: z.boolean().optional().describe("Whether tag allows next actions"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TAG}
          var tag = Tag.byIdentifier(${JSON.stringify(params.tagId)});
          if (!tag) throw new Error("Tag not found: " + ${JSON.stringify(params.tagId)});
          ${params.name !== undefined ? `tag.name = ${JSON.stringify(params.name)};` : ""}
          ${params.allowsNextAction !== undefined ? `tag.allowsNextAction = ${params.allowsNextAction};` : ""}
          ${params.status ? `
            var statusMap = { "active": Tag.Status.Active, "onHold": Tag.Status.OnHold, "dropped": Tag.Status.Dropped };
            tag.status = statusMap[${JSON.stringify(params.status)}];
          ` : ""}
          return JSON.stringify(serializeTag(tag));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── delete_tag ───────────────────────────────────────────────
  server.tool(
    "delete_tag",
    "Permanently delete a tag from the database",
    { tagId: z.string().describe("Tag ID to delete") },
    async (params) => {
      try {
        await executeJxa(`
          var tag = Tag.byIdentifier(${JSON.stringify(params.tagId)});
          if (!tag) throw new Error("Tag not found: " + ${JSON.stringify(params.tagId)});
          deleteObject(tag);
          return JSON.stringify({ deleted: true });
        `);
        return ok({ deleted: true, tagId: params.tagId });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── move_tag ─────────────────────────────────────────────────
  server.tool(
    "move_tag",
    "Move a tag to a different parent tag or top-level",
    {
      tagId: z.string().describe("Tag ID to move"),
      parentTagId: z.string().nullable().optional().describe("Destination parent tag ID (null/omit for top-level)"),
      position: z.enum(["beginning", "ending"]).optional().describe("Position (default: ending)"),
    },
    async (params) => {
      try {
        const pos = params.position || "ending";
        const result = await executeJxa(`
          ${SERIALIZE_TAG}
          var tag = Tag.byIdentifier(${JSON.stringify(params.tagId)});
          if (!tag) throw new Error("Tag not found: " + ${JSON.stringify(params.tagId)});
          ${params.parentTagId ? `
            var parent = Tag.byIdentifier(${JSON.stringify(params.parentTagId)});
            if (!parent) throw new Error("Destination tag not found: " + ${JSON.stringify(params.parentTagId)});
            moveTags([tag], parent.${pos});
          ` : `
            moveTags([tag], tags.${pos});
          `}
          return JSON.stringify(serializeTag(tag));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
