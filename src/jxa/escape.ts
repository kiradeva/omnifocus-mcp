/**
 * Escapes a string for safe embedding inside a JXA template literal
 * used with evaluateJavascript. Handles backticks, backslashes,
 * and ${} interpolation markers.
 */
export function escapeForTemplateLiteral(str: string): string {
  return str
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${");
}

/**
 * Serializes a value into a JavaScript expression string safe for
 * embedding in JXA scripts. Handles dates, arrays, objects, and primitives.
 */
export function toJxaValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value.toString();
  if (typeof value === "number") return value.toString();
  if (typeof value === "string") return JSON.stringify(value);
  if (value instanceof Date) return `new Date(${value.getTime()})`;
  if (Array.isArray(value))
    return `[${value.map(toJxaValue).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${JSON.stringify(k)}:${toJxaValue(v)}`)
      .join(",");
    return `{${entries}}`;
  }
  return String(value);
}
