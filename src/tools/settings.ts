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

export function registerSettingsTools(server: McpServer): void {
  // ── get_setting ──────────────────────────────────────────────
  server.tool(
    "get_setting",
    "Get an OmniFocus setting value. Known keys: DefaultDueTime, DefaultStartTime, DefaultPlannedTime, DefaultScheduledNotificationTime, DefaultFloatingTimeZone, DueSoonGranularity, InboxIsActive, OFMTaskDefaultSequential",
    {
      key: z.string().describe("Setting key to retrieve"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          var val = settings.objectForKey(${JSON.stringify(params.key)});
          var defaultVal = settings.defaultObjectForKey(${JSON.stringify(params.key)});
          var isCustom = settings.hasNonDefaultObjectForKey(${JSON.stringify(params.key)});
          return JSON.stringify({
            key: ${JSON.stringify(params.key)},
            value: val,
            defaultValue: defaultVal,
            isCustom: isCustom
          });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ── set_setting ──────────────────────────────────────────────
  server.tool(
    "set_setting",
    "Set an OmniFocus setting value",
    {
      key: z.string().describe("Setting key"),
      value: z.union([z.string(), z.number(), z.boolean()]).describe("Value to set"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          var val = ${JSON.stringify(params.value)};
          if (typeof val === "boolean") {
            settings.setBoolForKey(val, ${JSON.stringify(params.key)});
          } else if (typeof val === "number" && Number.isInteger(val)) {
            settings.setIntegerForKey(val, ${JSON.stringify(params.key)});
          } else {
            settings.setObjectForKey(val, ${JSON.stringify(params.key)});
          }
          return JSON.stringify({
            key: ${JSON.stringify(params.key)},
            value: settings.objectForKey(${JSON.stringify(params.key)})
          });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
