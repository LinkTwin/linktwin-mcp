import { LinkTwinApiError } from "@linktwin/client";

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const wrap = (code: string) => (text: string): string => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);

export const bold = wrap("1");
export const dim = wrap("2");
export const green = wrap("32");
export const red = wrap("31");
export const cyan = wrap("36");
export const yellow = wrap("33");

let jsonMode = false;
/** Toggle global JSON output mode (set from the --json flag). */
export function setJsonMode(value: boolean): void {
  jsonMode = value;
}
export function isJsonMode(): boolean {
  return jsonMode;
}

export function printJson(data: unknown): void {
  process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
}

/**
 * Print a result: raw JSON when --json is active, otherwise render with the
 * provided pretty-printer.
 */
export function output(data: unknown, pretty: (data: never) => void): void {
  if (jsonMode) {
    printJson(data);
  } else {
    (pretty as (d: unknown) => void)(data);
  }
}

export function success(message: string): void {
  process.stdout.write(`${green("✓")} ${message}\n`);
}

export function info(message: string): void {
  process.stdout.write(`${message}\n`);
}

/** Render a simple aligned text table. */
export function table(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const cells = rows.map((row) => row.map((c) => (c === null || c === undefined ? "" : String(c))));
  const widths = headers.map((h, i) => Math.max(h.length, ...cells.map((r) => (r[i] ?? "").length)));
  const gap = "  ";
  const fmt = (row: string[]): string => row.map((c, i) => (c ?? "").padEnd(widths[i] ?? 0)).join(gap);
  const underline = widths.map((w) => "─".repeat(w)).join(gap);
  return [bold(fmt(headers)), dim(underline), ...cells.map(fmt)].join("\n");
}

export function keyValue(pairs: Array<[string, string | number | null | undefined]>): string {
  const width = Math.max(...pairs.map(([k]) => k.length));
  return pairs
    .map(([k, v]) => `${dim(`${k}:`.padEnd(width + 1))} ${v === null || v === undefined ? dim("-") : v}`)
    .join("\n");
}

/** Truncate long strings for table cells. */
export function truncate(value: string | null | undefined, max = 40): string {
  if (!value) return "";
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Print an error to stderr and return the exit code to use. */
export function printError(err: unknown): number {
  if (err instanceof LinkTwinApiError) {
    let msg = err.message;
    // The input a refusal is about (an API answer's "field"), so a script knows what to fix.
    const body = err.body as { field?: unknown; used?: unknown } | undefined;
    const field = body?.field;
    if (typeof field === "string" && field !== "") msg += dim(` [field: ${field}]`);
    // What keeps something from being deleted (an API answer's "used").
    if (Array.isArray(body?.used) && body.used.length > 0) msg += dim(` [used by: ${body.used.map(String).join(", ")}]`);
    if (err.status) msg += dim(` [HTTP ${err.status}]`);
    process.stderr.write(`${red("✗")} ${msg}\n`);
    if (err.isAuthError) {
      process.stderr.write(
        dim("  Hint: verify your API key (linktwin login) and that the API feature is enabled on your plan.\n"),
      );
    } else if (err.isRateLimited && err.retryAfter) {
      process.stderr.write(dim(`  Hint: rate limited, retry after ${err.retryAfter}s.\n`));
    } else if (err.isLimitReached) {
      process.stderr.write(dim("  Hint: your plan's link or click allowance has been reached.\n"));
    }
    return 1;
  }
  process.stderr.write(`${red("✗")} ${err instanceof Error ? err.message : String(err)}\n`);
  return 1;
}
