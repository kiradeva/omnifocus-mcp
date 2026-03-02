import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  OmniFocusError,
  OmniFocusNotRunningError,
  OmniFocusPermissionError,
} from "./types.js";
import { escapeForTemplateLiteral } from "./escape.js";

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT = 30_000;
const MAX_BUFFER = 10 * 1024 * 1024; // 10MB

/**
 * Execute a script inside OmniFocus's Omni Automation context via
 * osascript + evaluateJavascript. The script has access to all global
 * Omni Automation objects (flattenedTasks, inbox, library, etc.).
 *
 * The script MUST end with a JSON.stringify(...) expression that
 * produces the return value.
 */
export async function executeJxa<T = unknown>(
  script: string,
  timeoutMs: number = DEFAULT_TIMEOUT,
): Promise<T> {
  const escaped = escapeForTemplateLiteral(script);

  const wrapper = `
    var app = Application("OmniFocus");
    app.includeStandardAdditions = true;
    var result = app.evaluateJavascript(\`
      (function() {
        try {
          ${escaped}
        } catch(e) {
          return JSON.stringify({__omnifocus_error: true, message: String(e.message || e), type: e.constructor ? e.constructor.name : "Error"});
        }
      })()
    \`);
    result;
  `;

  let stdout: string;
  let stderr: string;
  try {
    const result = await execFileAsync(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", wrapper],
      { timeout: timeoutMs, maxBuffer: MAX_BUFFER },
    );
    stdout = result.stdout;
    stderr = result.stderr;
  } catch (err: unknown) {
    const execErr = err as {
      killed?: boolean;
      signal?: string;
      stderr?: string;
      message?: string;
    };
    if (execErr.killed || execErr.signal === "SIGTERM") {
      throw new OmniFocusError(
        `Script timed out after ${timeoutMs}ms`,
        "Timeout",
      );
    }
    const msg = execErr.stderr || execErr.message || String(err);
    if (msg.includes("-1743") || msg.includes("not authorized")) {
      throw new OmniFocusPermissionError();
    }
    if (
      msg.includes("is not running") ||
      msg.includes("Connection is invalid")
    ) {
      throw new OmniFocusNotRunningError();
    }
    throw new OmniFocusError(msg);
  }

  const trimmed = stdout.trim();
  if (!trimmed) {
    throw new OmniFocusError("Empty response from OmniFocus");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Sometimes evaluateJavascript returns a raw string (not JSON).
    // Return it as-is if the caller expects a string.
    return trimmed as T;
  }

  if (
    parsed &&
    typeof parsed === "object" &&
    (parsed as Record<string, unknown>).__omnifocus_error
  ) {
    const errObj = parsed as { message: string; type: string };
    throw new OmniFocusError(errObj.message, errObj.type);
  }

  return parsed as T;
}
