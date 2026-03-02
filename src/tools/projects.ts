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

const SERIALIZE_PROJECT = `
function serializeProject(p) {
  return {
    id: p.id.primaryKey,
    name: p.name,
    note: p.task.note,
    status: p.status.name,
    completed: p.completed,
    completionDate: p.completionDate ? p.completionDate.toISOString() : null,
    dueDate: p.dueDate ? p.dueDate.toISOString() : null,
    deferDate: p.deferDate ? p.deferDate.toISOString() : null,
    effectiveDueDate: p.effectiveDueDate ? p.effectiveDueDate.toISOString() : null,
    effectiveDeferDate: p.effectiveDeferDate ? p.effectiveDeferDate.toISOString() : null,
    flagged: p.flagged,
    sequential: p.sequential,
    completedByChildren: p.completedByChildren,
    containsSingletonActions: p.containsSingletonActions,
    defaultSingletonActionHolder: p.defaultSingletonActionHolder,
    taskCount: p.flattenedTasks.length,
    nextTaskId: p.nextTask ? p.nextTask.id.primaryKey : null,
    nextTaskName: p.nextTask ? p.nextTask.name : null,
    parentFolderId: p.parentFolder ? p.parentFolder.id.primaryKey : null,
    parentFolderName: p.parentFolder ? p.parentFolder.name : null,
    tags: p.tags.map(function(tag) { return { id: tag.id.primaryKey, name: tag.name }; }),
    added: p.task.added ? p.task.added.toISOString() : null,
    modified: p.task.modified ? p.task.modified.toISOString() : null,
    lastReviewDate: p.lastReviewDate ? p.lastReviewDate.toISOString() : null,
    nextReviewDate: p.nextReviewDate ? p.nextReviewDate.toISOString() : null,
    shouldUseFloatingTimeZone: p.shouldUseFloatingTimeZone
  };
}
`;

export function registerProjectTools(server: McpServer): void {
  // ── create_project ───────────────────────────────────────────
  server.tool(
    "create_project",
    "Create a new project in OmniFocus",
    {
      name: z.string().describe("Project name"),
      folderId: z.string().optional().describe("Folder ID to create in"),
      folderName: z.string().optional().describe("Folder name to create in (looked up, not auto-created)"),
      sequential: z.boolean().optional().describe("Sequential project (default: false)"),
      containsSingletonActions: z.boolean().optional().describe("Single-action list (default: false)"),
      note: z.string().optional().describe("Project note"),
      dueDate: z.string().optional().describe("Due date (ISO 8601)"),
      deferDate: z.string().optional().describe("Defer date (ISO 8601)"),
      flagged: z.boolean().optional().describe("Flagged state"),
      tagNames: z.array(z.string()).optional().describe("Tag names to assign"),
      tagIds: z.array(z.string()).optional().describe("Tag IDs to assign"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_PROJECT}
          var pos = null;
          ${params.folderId ? `
            var folder = Folder.byIdentifier(${JSON.stringify(params.folderId)});
            if (!folder) throw new Error("Folder not found: " + ${JSON.stringify(params.folderId)});
            pos = folder.ending;
          ` : params.folderName ? `
            var folder = flattenedFolders.byName(${JSON.stringify(params.folderName)});
            if (!folder) throw new Error("Folder not found: " + ${JSON.stringify(params.folderName)});
            pos = folder.ending;
          ` : ""}
          var p = new Project(${JSON.stringify(params.name)}, pos);
          ${params.sequential !== undefined ? `p.sequential = ${params.sequential};` : ""}
          ${params.containsSingletonActions !== undefined ? `p.containsSingletonActions = ${params.containsSingletonActions};` : ""}
          ${params.note !== undefined ? `p.task.note = ${JSON.stringify(params.note)};` : ""}
          ${params.dueDate ? `p.dueDate = new Date(${JSON.stringify(params.dueDate)});` : ""}
          ${params.deferDate ? `p.deferDate = new Date(${JSON.stringify(params.deferDate)});` : ""}
          ${params.flagged !== undefined ? `p.flagged = ${params.flagged};` : ""}
          ${params.tagIds ? params.tagIds.map(id => `
            var tag = Tag.byIdentifier(${JSON.stringify(id)});
            if (tag) p.addTag(tag);
          `).join("\n") : ""}
          ${params.tagNames ? params.tagNames.map(name => `
            var tag = flattenedTags.byName(${JSON.stringify(name)});
            if (!tag) tag = new Tag(${JSON.stringify(name)});
            p.addTag(tag);
          `).join("\n") : ""}
          return JSON.stringify(serializeProject(p));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── get_project ──────────────────────────────────────────────
  server.tool(
    "get_project",
    "Get a project by ID with all its properties",
    {
      projectId: z.string().describe("Project ID"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_PROJECT}
          var p = Project.byIdentifier(${JSON.stringify(params.projectId)});
          if (!p) throw new Error("Project not found: " + ${JSON.stringify(params.projectId)});
          return JSON.stringify(serializeProject(p));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── list_projects ────────────────────────────────────────────
  server.tool(
    "list_projects",
    "List/search projects with filters. Returns paginated results.",
    {
      filter: z.enum(["active", "done", "dropped", "onHold", "all"]).optional().describe("Project status filter (default: active)"),
      folderId: z.string().optional().describe("Filter to projects in this folder"),
      flagged: z.boolean().optional().describe("Filter to flagged/unflagged projects"),
      searchText: z.string().optional().describe("Search project names"),
      limit: z.number().optional().describe("Max projects to return (default: 100)"),
      offset: z.number().optional().describe("Number of projects to skip (default: 0)"),
    },
    async (params) => {
      try {
        const filter = params.filter || "active";
        const limit = params.limit ?? 100;
        const offset = params.offset ?? 0;
        const result = await executeJxa(`
          ${SERIALIZE_PROJECT}
          var projects = flattenedProjects.slice(0);
          var filter = ${JSON.stringify(filter)};
          if (filter === "active") {
            projects = projects.filter(function(p) { return p.status === Project.Status.Active; });
          } else if (filter === "done") {
            projects = projects.filter(function(p) { return p.status === Project.Status.Done; });
          } else if (filter === "dropped") {
            projects = projects.filter(function(p) { return p.status === Project.Status.Dropped; });
          } else if (filter === "onHold") {
            projects = projects.filter(function(p) { return p.status === Project.Status.OnHold; });
          }

          ${params.folderId ? `
            projects = projects.filter(function(p) {
              return p.parentFolder && p.parentFolder.id.primaryKey === ${JSON.stringify(params.folderId)};
            });
          ` : ""}

          ${params.flagged !== undefined ? `
            projects = projects.filter(function(p) { return p.flagged === ${params.flagged}; });
          ` : ""}

          ${params.searchText ? `
            var searchLower = ${JSON.stringify(params.searchText)}.toLowerCase();
            projects = projects.filter(function(p) { return p.name.toLowerCase().indexOf(searchLower) !== -1; });
          ` : ""}

          var totalCount = projects.length;
          var sliced = projects.slice(${offset}, ${offset + limit});
          return JSON.stringify({
            items: sliced.map(serializeProject),
            totalCount: totalCount,
            hasMore: ${offset} + ${limit} < totalCount
          });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── update_project ───────────────────────────────────────────
  server.tool(
    "update_project",
    "Update properties of an existing project",
    {
      projectId: z.string().describe("Project ID to update"),
      name: z.string().optional(),
      note: z.string().optional(),
      sequential: z.boolean().optional(),
      containsSingletonActions: z.boolean().optional(),
      defaultSingletonActionHolder: z.boolean().optional(),
      dueDate: z.string().nullable().optional(),
      deferDate: z.string().nullable().optional(),
      flagged: z.boolean().optional(),
      status: z.enum(["active", "onHold", "dropped", "done"]).optional(),
      completedByChildren: z.boolean().optional(),
      shouldUseFloatingTimeZone: z.boolean().optional(),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_PROJECT}
          var p = Project.byIdentifier(${JSON.stringify(params.projectId)});
          if (!p) throw new Error("Project not found: " + ${JSON.stringify(params.projectId)});
          ${params.name !== undefined ? `p.name = ${JSON.stringify(params.name)};` : ""}
          ${params.note !== undefined ? `p.task.note = ${JSON.stringify(params.note)};` : ""}
          ${params.sequential !== undefined ? `p.sequential = ${params.sequential};` : ""}
          ${params.containsSingletonActions !== undefined ? `p.containsSingletonActions = ${params.containsSingletonActions};` : ""}
          ${params.defaultSingletonActionHolder !== undefined ? `p.defaultSingletonActionHolder = ${params.defaultSingletonActionHolder};` : ""}
          ${params.dueDate !== undefined ? (params.dueDate === null ? "p.dueDate = null;" : `p.dueDate = new Date(${JSON.stringify(params.dueDate)});`) : ""}
          ${params.deferDate !== undefined ? (params.deferDate === null ? "p.deferDate = null;" : `p.deferDate = new Date(${JSON.stringify(params.deferDate)});`) : ""}
          ${params.flagged !== undefined ? `p.flagged = ${params.flagged};` : ""}
          ${params.completedByChildren !== undefined ? `p.completedByChildren = ${params.completedByChildren};` : ""}
          ${params.shouldUseFloatingTimeZone !== undefined ? `p.shouldUseFloatingTimeZone = ${params.shouldUseFloatingTimeZone};` : ""}
          ${params.status ? `
            var statusMap = { "active": Project.Status.Active, "onHold": Project.Status.OnHold, "dropped": Project.Status.Dropped, "done": Project.Status.Done };
            p.status = statusMap[${JSON.stringify(params.status)}];
          ` : ""}
          return JSON.stringify(serializeProject(p));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── complete_project ─────────────────────────────────────────
  server.tool(
    "complete_project",
    "Mark a project as complete",
    { projectId: z.string().describe("Project ID to complete") },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_PROJECT}
          var p = Project.byIdentifier(${JSON.stringify(params.projectId)});
          if (!p) throw new Error("Project not found: " + ${JSON.stringify(params.projectId)});
          p.markComplete();
          return JSON.stringify(serializeProject(p));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── reopen_project ───────────────────────────────────────────
  server.tool(
    "reopen_project",
    "Mark a completed project as incomplete",
    { projectId: z.string().describe("Project ID to reopen") },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_PROJECT}
          var p = Project.byIdentifier(${JSON.stringify(params.projectId)});
          if (!p) throw new Error("Project not found: " + ${JSON.stringify(params.projectId)});
          p.markIncomplete();
          return JSON.stringify(serializeProject(p));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── delete_project ───────────────────────────────────────────
  server.tool(
    "delete_project",
    "Permanently delete a project from the database",
    { projectId: z.string().describe("Project ID to delete") },
    async (params) => {
      try {
        await executeJxa(`
          var p = Project.byIdentifier(${JSON.stringify(params.projectId)});
          if (!p) throw new Error("Project not found: " + ${JSON.stringify(params.projectId)});
          deleteObject(p);
          return JSON.stringify({ deleted: true, projectId: ${JSON.stringify(params.projectId)} });
        `);
        return ok({ deleted: true, projectId: params.projectId });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── move_project ─────────────────────────────────────────────
  server.tool(
    "move_project",
    "Move a project to a different folder",
    {
      projectId: z.string().describe("Project ID to move"),
      folderId: z.string().nullable().optional().describe("Destination folder ID (null/omit for top-level)"),
      position: z.enum(["beginning", "ending"]).optional().describe("Position in destination (default: ending)"),
    },
    async (params) => {
      try {
        const pos = params.position || "ending";
        const result = await executeJxa(`
          ${SERIALIZE_PROJECT}
          var p = Project.byIdentifier(${JSON.stringify(params.projectId)});
          if (!p) throw new Error("Project not found: " + ${JSON.stringify(params.projectId)});
          ${params.folderId ? `
            var folder = Folder.byIdentifier(${JSON.stringify(params.folderId)});
            if (!folder) throw new Error("Folder not found: " + ${JSON.stringify(params.folderId)});
            moveSections([p], folder.${pos});
          ` : `
            moveSections([p], library.${pos});
          `}
          return JSON.stringify(serializeProject(p));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── set_project_tags ─────────────────────────────────────────
  server.tool(
    "set_project_tags",
    "Add, remove, replace, or clear tags on a project",
    {
      projectId: z.string().describe("Project ID"),
      action: z.enum(["add", "remove", "replace", "clear"]).describe("How to modify tags"),
      tagIds: z.array(z.string()).optional().describe("Tag IDs"),
      tagNames: z.array(z.string()).optional().describe("Tag names (created if not found, for add/replace)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_PROJECT}
          var p = Project.byIdentifier(${JSON.stringify(params.projectId)});
          if (!p) throw new Error("Project not found: " + ${JSON.stringify(params.projectId)});

          function resolveTag(idOrName, isName) {
            if (isName) {
              var tag = flattenedTags.byName(idOrName);
              if (!tag) tag = new Tag(idOrName);
              return tag;
            } else {
              var tag = Tag.byIdentifier(idOrName);
              if (!tag) throw new Error("Tag not found: " + idOrName);
              return tag;
            }
          }

          var tags = [];
          ${params.tagIds ? `${JSON.stringify(params.tagIds)}.forEach(function(id) { tags.push(resolveTag(id, false)); });` : ""}
          ${params.tagNames ? `${JSON.stringify(params.tagNames)}.forEach(function(name) { tags.push(resolveTag(name, true)); });` : ""}

          var action = ${JSON.stringify(params.action)};
          if (action === "clear") {
            p.clearTags();
          } else if (action === "replace") {
            p.clearTags();
            p.addTags(tags);
          } else if (action === "add") {
            p.addTags(tags);
          } else if (action === "remove") {
            p.removeTags(tags);
          }
          return JSON.stringify(serializeProject(p));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── set_project_review ───────────────────────────────────────
  server.tool(
    "set_project_review",
    "Set the review interval and optionally the next review date for a project",
    {
      projectId: z.string().describe("Project ID"),
      reviewIntervalSteps: z.number().optional().describe("Number of units between reviews"),
      reviewIntervalUnit: z.enum(["days", "weeks", "months", "years"]).optional().describe("Unit for review interval"),
      nextReviewDate: z.string().optional().describe("Next review date (ISO 8601)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_PROJECT}
          var p = Project.byIdentifier(${JSON.stringify(params.projectId)});
          if (!p) throw new Error("Project not found: " + ${JSON.stringify(params.projectId)});
          ${params.reviewIntervalSteps !== undefined && params.reviewIntervalUnit ? `
            p.reviewInterval = new Project.ReviewInterval(${params.reviewIntervalSteps}, ${JSON.stringify(params.reviewIntervalUnit)});
          ` : ""}
          ${params.nextReviewDate ? `p.nextReviewDate = new Date(${JSON.stringify(params.nextReviewDate)});` : ""}
          return JSON.stringify(serializeProject(p));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
