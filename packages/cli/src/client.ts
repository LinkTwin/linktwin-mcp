import { createRequire } from "node:module";
import { InvalidArgumentError, type Command } from "commander";
import { isLinkRef, isWholeId, LinkTwinClient } from "@linktwin/client";
import { resolveCredentials, type GlobalFlags } from "./config.js";

/** This package's version, read from package.json so it never drifts from the published one. */
export const VERSION = (createRequire(import.meta.url)("../package.json") as { version: string }).version;

/**
 * Tag every API call so LinkTwin's analytics can count CLI usage (X-Source),
 * with the platform and Node version in X-Device, e.g. "darwin_22.3.0_CLIv1.0.1".
 */
const TRACKING_HEADERS: Record<string, string> = {
  "User-Agent": `linktwin-cli/${VERSION}`,
  "X-Source": "cli",
  "X-Device": `${process.platform}_${process.versions.node}_CLIv${VERSION}`,
};

/** Build a client for explicit credentials. */
export function newClient(apiKey: string, baseUrl: string): LinkTwinClient {
  return new LinkTwinClient({ apiKey, baseUrl, headers: TRACKING_HEADERS });
}

export function makeClient(flags: GlobalFlags): LinkTwinClient {
  const { apiKey, baseUrl } = resolveCredentials(flags);
  return newClient(apiKey, baseUrl);
}

/** Build a client from a command's merged global options (--api-key / --base-url). */
export function clientFrom(command: Command): LinkTwinClient {
  const opts = command.optsWithGlobals() as { apiKey?: string; baseUrl?: string };
  return makeClient({ apiKey: opts.apiKey, baseUrl: opts.baseUrl });
}

/* ----------------------------- shared parsing ---------------------------- */

/** Split a comma-separated option value into a trimmed string array. */
export function commaList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * A link argument: its numeric id or its short URL (https://linktw.in/abc or linktw.in/abc).
 * Anything that could change the request's path (?, #, \, spaces, ../) is refused before
 * any request; the client checks it again.
 */
export function parseLinkRef(value: string): string {
  if (!isLinkRef(value)) {
    throw new InvalidArgumentError(
      "A link is its numeric id (e.g. 123) or its short URL (e.g. https://linktw.in/abc), without ?, #, \\, spaces or ../",
    );
  }
  return value.trim();
}

/** An id argument (a domain, pixel, QR code, collection, tag or webhook): a whole number. */
export function parseWholeId(value: string): string {
  if (!isWholeId(value)) throw new InvalidArgumentError(`An id is a whole number (e.g. 12), got "${value}".`);
  return value.trim();
}

/** Parse a list of collection/pixel references into numbers (if all numeric) or strings. */
export function parseRefs(value: string): Array<number | string> {
  return commaList(value).map((s) => (/^\d+$/.test(s) ? Number(s) : s));
}

export function parseIntList(value: string): number[] {
  return commaList(value).map((s) => {
    const n = Number(s);
    if (!Number.isInteger(n)) throw new Error(`Invalid id: "${s}" (expected an integer)`);
    return n;
  });
}

export function parseIntOption(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n)) throw new Error(`Expected an integer, got "${value}"`);
  return n;
}

/** Merge a raw JSON string option into a body object (for advanced fields). */
export function mergeJsonData<T extends Record<string, unknown>>(body: T, json?: string): T {
  if (!json) return body;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    throw new Error(`--data is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("--data must be a JSON object");
  }
  return { ...body, ...(parsed as Record<string, unknown>) };
}
