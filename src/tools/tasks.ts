import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { executeJxa } from "../jxa/executor.js";
import { OmniFocusError } from "../jxa/types.js";

function errorResult(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text" as const, text: JSON.stringify({ error: msg }) }], isError: true as const };
}

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

// Shared JXA snippet to serialize a task object
const SERIALIZE_TASK = `
function serializeTask(t) {
  return {
    id: t.id.primaryKey,
    name: t.name,
    note: t.note,
    completed: t.completed,
    completionDate: t.completionDate ? t.completionDate.toISOString() : null,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    deferDate: t.deferDate ? t.deferDate.toISOString() : null,
    effectiveDueDate: t.effectiveDueDate ? t.effectiveDueDate.toISOString() : null,
    effectiveDeferDate: t.effectiveDeferDate ? t.effectiveDeferDate.toISOString() : null,
    flagged: t.flagged,
    effectiveFlagged: t.effectiveFlagged,
    estimatedMinutes: t.estimatedMinutes,
    sequential: t.sequential,
    completedByChildren: t.completedByChildren,
    inInbox: t.inInbox,
    hasChildren: t.hasChildren,
    taskStatus: t.taskStatus.name,
    projectId: t.containingProject ? t.containingProject.id.primaryKey : null,
    projectName: t.containingProject ? t.containingProject.name : null,
    parentTaskId: t.parent ? t.parent.id.primaryKey : null,
    tags: t.tags.map(function(tag) { return { id: tag.id.primaryKey, name: tag.name }; }),
    added: t.added ? t.added.toISOString() : null,
    modified: t.modified ? t.modified.toISOString() : null,
    repetitionRule: t.repetitionRule ? { ruleString: t.repetitionRule.ruleString } : null,
    shouldUseFloatingTimeZone: t.shouldUseFloatingTimeZone
  };
}
`;

export function registerTaskTools(server: McpServer): void {
  // ── create_task ──────────────────────────────────────────────
  server.tool(
    "create_task",
    "Create a new task in OmniFocus",
    {
      name: z.string().describe("Task name"),
      note: z.string().optional().describe("Task note/description"),
      projectId: z.string().optional().describe("Project ID to add task to"),
      parentTaskId: z.string().optional().describe("Parent task ID (for subtask creation)"),
      tagNames: z.array(z.string()).optional().describe("Tag names to assign (created if missing)"),
      tagIds: z.array(z.string()).optional().describe("Tag IDs to assign"),
      dueDate: z.string().optional().describe("Due date (ISO 8601)"),
      deferDate: z.string().optional().describe("Defer/start date (ISO 8601)"),
      flagged: z.boolean().optional().describe("Whether to flag the task"),
      estimatedMinutes: z.number().optional().describe("Time estimate in minutes"),
      sequential: z.boolean().optional().describe("Whether subtasks are sequential"),
      completedByChildren: z.boolean().optional().describe("Auto-complete when children done"),
      position: z.enum(["beginning", "ending"]).optional().describe("Where in container to insert"),
    },
    async (params) => {
      try {
        const result = await executeJxa<{ id: string; name: string }>(`
          ${SERIALIZE_TASK}
          var pos = null;
          ${params.projectId ? `
            var proj = Project.byIdentifier(${JSON.stringify(params.projectId)});
            if (!proj) throw new Error("Project not found: ${params.projectId}");
            pos = proj.${params.position === "beginning" ? "beginning" : "ending"};
          ` : ""}
          ${params.parentTaskId ? `
            var parentTask = Task.byIdentifier(${JSON.stringify(params.parentTaskId)});
            if (!parentTask) throw new Error("Parent task not found: ${params.parentTaskId}");
            pos = parentTask.${params.position === "beginning" ? "beginning" : "ending"};
          ` : ""}
          var t = new Task(${JSON.stringify(params.name)}, pos);
          ${params.note !== undefined ? `t.note = ${JSON.stringify(params.note)};` : ""}
          ${params.dueDate ? `t.dueDate = new Date(${JSON.stringify(params.dueDate)});` : ""}
          ${params.deferDate ? `t.deferDate = new Date(${JSON.stringify(params.deferDate)});` : ""}
          ${params.flagged !== undefined ? `t.flagged = ${params.flagged};` : ""}
          ${params.estimatedMinutes !== undefined ? `t.estimatedMinutes = ${params.estimatedMinutes};` : ""}
          ${params.sequential !== undefined ? `t.sequential = ${params.sequential};` : ""}
          ${params.completedByChildren !== undefined ? `t.completedByChildren = ${params.completedByChildren};` : ""}
          ${params.tagIds ? params.tagIds.map(id => `
            var tag = Tag.byIdentifier(${JSON.stringify(id)});
            if (tag) t.addTag(tag);
          `).join("\n") : ""}
          ${params.tagNames ? params.tagNames.map(name => `
            var tag = flattenedTags.byName(${JSON.stringify(name)});
            if (!tag) tag = new Tag(${JSON.stringify(name)});
            t.addTag(tag);
          `).join("\n") : ""}
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── create_task_from_taskpaper ───────────────────────────────
  server.tool(
    "create_task_from_taskpaper",
    "Create tasks from TaskPaper-formatted text",
    {
      text: z.string().describe("TaskPaper-formatted text"),
      singleTask: z.boolean().optional().describe("Parse as single task if true"),
      projectId: z.string().optional().describe("Project to add parsed tasks to"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var pos = null;
          ${params.projectId ? `
            var proj = Project.byIdentifier(${JSON.stringify(params.projectId)});
            if (!proj) throw new Error("Project not found: ${params.projectId}");
            pos = proj.ending;
          ` : ""}
          var tasks = Task.byParsingTransportText(${JSON.stringify(params.text)}, ${params.singleTask || false});
          if (pos) {
            moveTasks(tasks, pos);
          }
          return JSON.stringify(tasks.map(serializeTask));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── get_task ─────────────────────────────────────────────────
  server.tool(
    "get_task",
    "Get a task by ID with all its properties",
    {
      taskId: z.string().describe("Task ID (primaryKey)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── list_tasks ───────────────────────────────────────────────
  server.tool(
    "list_tasks",
    "List/search tasks with filters. Returns paginated results.",
    {
      filter: z.enum(["active", "completed", "dropped", "all", "inbox"]).optional().describe("Task status filter (default: active)"),
      projectId: z.string().optional().describe("Filter to tasks in this project"),
      tagId: z.string().optional().describe("Filter to tasks with this tag"),
      tagName: z.string().optional().describe("Filter to tasks with this tag name"),
      flagged: z.boolean().optional().describe("Filter to flagged/unflagged tasks"),
      dueBefore: z.string().optional().describe("Filter tasks due before this ISO date"),
      dueAfter: z.string().optional().describe("Filter tasks due after this ISO date"),
      searchText: z.string().optional().describe("Search task names and notes"),
      limit: z.number().optional().describe("Max tasks to return (default: 100)"),
      offset: z.number().optional().describe("Number of tasks to skip (default: 0)"),
    },
    async (params) => {
      try {
        const filter = params.filter || "active";
        const limit = params.limit ?? 100;
        const offset = params.offset ?? 0;
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var filter = ${JSON.stringify(filter)};
          var tasks;
          if (filter === "inbox") {
            tasks = inbox.flatMap(function(t) { return [t]; });
          } else {
            tasks = flattenedTasks.slice(0);
          }

          // Status filter
          if (filter === "active") {
            tasks = tasks.filter(function(t) { return !t.completed && t.taskStatus !== Task.Status.Dropped; });
          } else if (filter === "completed") {
            tasks = tasks.filter(function(t) { return t.completed; });
          } else if (filter === "dropped") {
            tasks = tasks.filter(function(t) { return t.taskStatus === Task.Status.Dropped; });
          }
          // "all" and "inbox" don't further filter by status

          ${params.projectId ? `
            var projFilter = Project.byIdentifier(${JSON.stringify(params.projectId)});
            if (projFilter) {
              tasks = tasks.filter(function(t) { return t.containingProject && t.containingProject.id.primaryKey === ${JSON.stringify(params.projectId)}; });
            }
          ` : ""}

          ${params.tagId ? `
            tasks = tasks.filter(function(t) {
              return t.tags.some(function(tag) { return tag.id.primaryKey === ${JSON.stringify(params.tagId)}; });
            });
          ` : ""}

          ${params.tagName ? `
            tasks = tasks.filter(function(t) {
              return t.tags.some(function(tag) { return tag.name === ${JSON.stringify(params.tagName)}; });
            });
          ` : ""}

          ${params.flagged !== undefined ? `
            tasks = tasks.filter(function(t) { return t.effectiveFlagged === ${params.flagged}; });
          ` : ""}

          ${params.dueBefore ? `
            var beforeDate = new Date(${JSON.stringify(params.dueBefore)});
            tasks = tasks.filter(function(t) { return t.effectiveDueDate && t.effectiveDueDate < beforeDate; });
          ` : ""}

          ${params.dueAfter ? `
            var afterDate = new Date(${JSON.stringify(params.dueAfter)});
            tasks = tasks.filter(function(t) { return t.effectiveDueDate && t.effectiveDueDate > afterDate; });
          ` : ""}

          ${params.searchText ? `
            var searchLower = ${JSON.stringify(params.searchText)}.toLowerCase();
            tasks = tasks.filter(function(t) {
              return t.name.toLowerCase().indexOf(searchLower) !== -1 ||
                     (t.note && t.note.toLowerCase().indexOf(searchLower) !== -1);
            });
          ` : ""}

          var totalCount = tasks.length;
          var sliced = tasks.slice(${offset}, ${offset + limit});
          return JSON.stringify({
            items: sliced.map(serializeTask),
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

  // ── update_task ──────────────────────────────────────────────
  server.tool(
    "update_task",
    "Update properties of an existing task",
    {
      taskId: z.string().describe("Task ID to update"),
      name: z.string().optional().describe("New task name"),
      note: z.string().optional().describe("New task note"),
      dueDate: z.string().nullable().optional().describe("Due date (ISO 8601) or null to clear"),
      deferDate: z.string().nullable().optional().describe("Defer date (ISO 8601) or null to clear"),
      flagged: z.boolean().optional().describe("Flagged state"),
      estimatedMinutes: z.number().nullable().optional().describe("Time estimate in minutes or null to clear"),
      sequential: z.boolean().optional().describe("Sequential subtasks"),
      completedByChildren: z.boolean().optional().describe("Auto-complete when children done"),
      shouldUseFloatingTimeZone: z.boolean().optional().describe("Use floating timezone"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          ${params.name !== undefined ? `t.name = ${JSON.stringify(params.name)};` : ""}
          ${params.note !== undefined ? `t.note = ${JSON.stringify(params.note)};` : ""}
          ${params.dueDate !== undefined ? (params.dueDate === null ? "t.dueDate = null;" : `t.dueDate = new Date(${JSON.stringify(params.dueDate)});`) : ""}
          ${params.deferDate !== undefined ? (params.deferDate === null ? "t.deferDate = null;" : `t.deferDate = new Date(${JSON.stringify(params.deferDate)});`) : ""}
          ${params.flagged !== undefined ? `t.flagged = ${params.flagged};` : ""}
          ${params.estimatedMinutes !== undefined ? (params.estimatedMinutes === null ? "t.estimatedMinutes = null;" : `t.estimatedMinutes = ${params.estimatedMinutes};`) : ""}
          ${params.sequential !== undefined ? `t.sequential = ${params.sequential};` : ""}
          ${params.completedByChildren !== undefined ? `t.completedByChildren = ${params.completedByChildren};` : ""}
          ${params.shouldUseFloatingTimeZone !== undefined ? `t.shouldUseFloatingTimeZone = ${params.shouldUseFloatingTimeZone};` : ""}
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── complete_task ────────────────────────────────────────────
  server.tool(
    "complete_task",
    "Mark a task as complete",
    {
      taskId: z.string().describe("Task ID to complete"),
      completionDate: z.string().optional().describe("Optional completion date (ISO 8601)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          ${params.completionDate ? `t.markComplete(new Date(${JSON.stringify(params.completionDate)}));` : "t.markComplete();"}
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── reopen_task ──────────────────────────────────────────────
  server.tool(
    "reopen_task",
    "Mark a completed task as incomplete",
    {
      taskId: z.string().describe("Task ID to reopen"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          t.markIncomplete();
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── drop_task ────────────────────────────────────────────────
  server.tool(
    "drop_task",
    "Drop a task (mark as dropped/cancelled)",
    {
      taskId: z.string().describe("Task ID to drop"),
      allOccurrences: z.boolean().optional().describe("Drop all occurrences of repeating task (default: true)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          t.drop(${params.allOccurrences !== false});
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── delete_task ──────────────────────────────────────────────
  server.tool(
    "delete_task",
    "Permanently delete a task from the database",
    {
      taskId: z.string().describe("Task ID to delete"),
    },
    async (params) => {
      try {
        await executeJxa(`
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          deleteObject(t);
          return JSON.stringify({ deleted: true, taskId: ${JSON.stringify(params.taskId)} });
        `);
        return ok({ deleted: true, taskId: params.taskId });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── move_task ────────────────────────────────────────────────
  server.tool(
    "move_task",
    "Move a task to a different project, parent task, or inbox",
    {
      taskId: z.string().describe("Task ID to move"),
      destinationType: z.enum(["project", "task", "inbox"]).describe("Where to move the task"),
      destinationId: z.string().optional().describe("ID of destination project or parent task"),
      position: z.enum(["beginning", "ending"]).optional().describe("Position in destination (default: ending)"),
    },
    async (params) => {
      try {
        const pos = params.position || "ending";
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          var dest;
          ${params.destinationType === "inbox" ? `
            dest = inbox.${pos};
          ` : params.destinationType === "project" ? `
            var proj = Project.byIdentifier(${JSON.stringify(params.destinationId || "")});
            if (!proj) throw new Error("Destination project not found: " + ${JSON.stringify(params.destinationId || "")});
            dest = proj.${pos};
          ` : `
            var parentTask = Task.byIdentifier(${JSON.stringify(params.destinationId || "")});
            if (!parentTask) throw new Error("Destination task not found: " + ${JSON.stringify(params.destinationId || "")});
            dest = parentTask.${pos};
          `}
          moveTasks([t], dest);
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── duplicate_task ───────────────────────────────────────────
  server.tool(
    "duplicate_task",
    "Duplicate a task, optionally to a different location",
    {
      taskId: z.string().describe("Task ID to duplicate"),
      destinationType: z.enum(["project", "task", "inbox"]).optional().describe("Where to place the duplicate"),
      destinationId: z.string().optional().describe("ID of destination project or parent task"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          var dest = null;
          ${params.destinationType === "inbox" ? `
            dest = inbox.ending;
          ` : params.destinationType === "project" && params.destinationId ? `
            var proj = Project.byIdentifier(${JSON.stringify(params.destinationId)});
            if (!proj) throw new Error("Destination project not found");
            dest = proj.ending;
          ` : params.destinationType === "task" && params.destinationId ? `
            var parentTask = Task.byIdentifier(${JSON.stringify(params.destinationId)});
            if (!parentTask) throw new Error("Destination task not found");
            dest = parentTask.ending;
          ` : `
            dest = t.after;
          `}
          var dupes = duplicateTasks([t], dest);
          return JSON.stringify(dupes.map(serializeTask));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── set_task_tags ────────────────────────────────────────────
  server.tool(
    "set_task_tags",
    "Add, remove, replace, or clear tags on a task",
    {
      taskId: z.string().describe("Task ID"),
      action: z.enum(["add", "remove", "replace", "clear"]).describe("How to modify tags"),
      tagIds: z.array(z.string()).optional().describe("Tag IDs"),
      tagNames: z.array(z.string()).optional().describe("Tag names (created if not found, for add/replace)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});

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
            t.clearTags();
          } else if (action === "replace") {
            t.clearTags();
            t.addTags(tags);
          } else if (action === "add") {
            t.addTags(tags);
          } else if (action === "remove") {
            t.removeTags(tags);
          }
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── set_task_repetition ──────────────────────────────────────
  server.tool(
    "set_task_repetition",
    "Set or clear a repetition rule on a task",
    {
      taskId: z.string().describe("Task ID"),
      ruleString: z.string().nullable().describe("ICS recurrence rule (e.g. 'FREQ=WEEKLY;INTERVAL=1') or null to clear"),
      method: z.enum(["fixed", "dueAfterCompletion", "deferAfterCompletion"]).optional().describe("Repetition method"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          ${params.ruleString === null ? `
            t.repetitionRule = null;
          ` : `
            var methodMap = {
              "fixed": Task.RepetitionMethod.Fixed,
              "dueAfterCompletion": Task.RepetitionMethod.DueDate,
              "deferAfterCompletion": Task.RepetitionMethod.DeferUntilDate
            };
            var method = methodMap[${JSON.stringify(params.method || "fixed")}] || Task.RepetitionMethod.Fixed;
            t.repetitionRule = new Task.RepetitionRule(${JSON.stringify(params.ruleString)}, method);
          `}
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── add_task_notification ────────────────────────────────────
  server.tool(
    "add_task_notification",
    "Add a notification/reminder to a task",
    {
      taskId: z.string().describe("Task ID"),
      type: z.enum(["absolute", "relative"]).describe("Notification type"),
      value: z.union([z.string(), z.number()]).describe("ISO date for absolute, or offset in minutes (negative = before due) for relative"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          ${SERIALIZE_TASK}
          var t = Task.byIdentifier(${JSON.stringify(params.taskId)});
          if (!t) throw new Error("Task not found: " + ${JSON.stringify(params.taskId)});
          ${params.type === "absolute" ? `
            t.addNotification(new Date(${JSON.stringify(params.value)}));
          ` : `
            t.addNotification(${params.value});
          `}
          return JSON.stringify(serializeTask(t));
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
