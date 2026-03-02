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

export function registerForecastTools(server: McpServer): void {
  // ── get_forecast ─────────────────────────────────────────────
  server.tool(
    "get_forecast",
    "Get the forecast for a date or date range, showing due and deferred task counts",
    {
      date: z.string().optional().describe("Start date (ISO 8601, defaults to today)"),
      rangeEndDate: z.string().optional().describe("End date for range (ISO 8601, omit for single day)"),
    },
    async (params) => {
      try {
        const result = await executeJxa(`
          var win = document.windows[0];
          var startDate = ${params.date ? `new Date(${JSON.stringify(params.date)})` : "new Date()"};
          // Normalize to start of day
          startDate.setHours(0, 0, 0, 0);

          var endDate = ${params.rangeEndDate ? `new Date(${JSON.stringify(params.rangeEndDate)})` : "startDate"};
          endDate.setHours(23, 59, 59, 999);

          var days = [];
          var current = new Date(startDate);
          while (current <= endDate) {
            var day = win.forecastDayForDate(current);
            if (day) {
              days.push({
                date: current.toISOString().split("T")[0],
                name: day.name,
                kind: day.kind.name,
                badgeCount: day.badgeCount,
                deferredCount: day.deferredCount
              });
            }
            current.setDate(current.getDate() + 1);
          }
          return JSON.stringify({ days: days });
        `);
        return ok(result);
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}
