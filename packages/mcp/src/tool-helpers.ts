import { LinkTwinApiError } from "@linktwin/client";
import { z } from "zod";

/*
 * The pieces every tool file shares: the result shape, how an error reads, the tool
 * annotations and the common input schemas.
 */

/** A tool result with a single JSON/text block. */
export type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

export function describeError(err: unknown): string {
  if (err instanceof LinkTwinApiError) {
    const parts = [err.message];
    if (err.status) parts.push(`[HTTP ${err.status}]`);
    if (err.code) parts.push(`(code: ${err.code})`);
    const body = err.body as { field?: unknown; used?: unknown } | undefined;
    // The input a refusal is about (an API answer of {"error": 1, "message", "field"}).
    const field = body?.field;
    if (typeof field === "string" && field) parts.push(`(field: ${field})`);
    // What keeps something from being deleted (an API answer with "used").
    const used = body?.used;
    if (Array.isArray(used) && used.length > 0) parts.push(`(used by: ${used.map(String).join(", ")})`);
    if (err.isRateLimited && err.retryAfter) parts.push(`Retry after ${err.retryAfter}s.`);
    if (err.isAuthError) {
      parts.push("Check that the API key is valid (https://linktw.in/user/settings) or sign in again.");
    }
    return parts.join(" ");
  }
  return err instanceof Error ? err.message : String(err);
}

/** Run a client call and wrap the outcome in an MCP tool result. */
export async function respond(fn: () => Promise<unknown>): Promise<ToolResult> {
  try {
    const data = await fn();
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  } catch (err) {
    return { content: [{ type: "text", text: `Error: ${describeError(err)}` }], isError: true };
  }
}

/*
 * Tool annotations: every tool states all four hints, true or false, never left out
 * (scripts/tools-offline.mjs fails otherwise), and repeats its title in annotations.title
 * (createServer() copies it). The rule, from OpenAI's app guidelines (section 6.3:
 * https://developers.openai.com/plugins/app-guidelines) and Claude's connector review
 * criteria (https://claude.com/docs/connectors/building/review-criteria):
 *
 *   readOnlyHint     true only when the tool changes nothing: reads, lists, previews.
 *   destructiveHint  false for reads, and for writes that only add something new (create).
 *                    true for every write that deletes, removes, replaces or overwrites
 *                    existing data or settings, or whose effect cannot be taken back (a
 *                    delivery to someone's server). An undo does not make a write
 *                    non-destructive. When in doubt: true.
 *   idempotentHint   true when the same call again changes nothing more (reads, a set or
 *                    replace, a delete); false when each call adds or sends again.
 *   openWorldHint    true when the tool points LinkTwin at an address outside the account
 *                    or makes it reach one: a destination URL, a webhook URL, a logo URL, a
 *                    custom domain, a third-party tracking pixel. false when it stays within
 *                    the account's own data, even though the API runs on linktw.in.
 */

/** The hints of a tool that only reads. */
export const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** The hints of a tool that writes: say each one. */
export const writes = (hints: { destructive: boolean; idempotent: boolean; openWorld: boolean }) =>
  ({
    readOnlyHint: false,
    destructiveHint: hints.destructive,
    idempotentHint: hints.idempotent,
    openWorldHint: hints.openWorld,
  }) as const;

/** A whole-number id, as a number or as digits. */
export const wholeId = (what: string) => z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).describe(what);

/** Every field of a shape, optional. */
export function optionalShape<T extends Record<string, z.ZodTypeAny>>(shape: T): Record<string, z.ZodTypeAny> {
  return Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, v.optional()]));
}

/** Every field of a shape, optional and nullable (null clears it). */
export function nullableOptionalShape<T extends Record<string, z.ZodTypeAny>>(shape: T): Record<string, z.ZodTypeAny> {
  return Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, v.nullable().optional()]));
}

/** A list, or one text with commas. */
export const listOrText = () => z.union([z.array(z.string()), z.string()]);

/** What the server tells the AI app about the link tools (the instructions' first part). */
export const LINK_INSTRUCTIONS =
  "Tools to manage a LinkTwin account: create/edit/delete short links and deep links, " +
  "manage collections, branded domains, retargeting pixels and QR codes, and read click analytics. " +
  "Links support geo/device/language targeting, A/B testing and UTM parameters. " +
  "To change many links at once: preview_bulk_edit, then bulk_edit_links (undo_bulk_edit takes it back for 24 hours). " +
  "Tags label links (list_link_tags; `tags` on create_link, update_link and list_links). " +
  "Webhooks send each new link, click and more to a server (create_webhook, list_webhook_events). ";

/** The instructions' last line. */
// Neutral on purpose: true however the server is connected to the account.
export const ACCOUNT_LINE = "All actions run against the LinkTwin account the server is connected to.";

/** The keywords of JSON Schema that only apply to one type, by type. */
const TYPE_KEYWORDS: Record<string, readonly string[]> = {
  string: ["minLength", "maxLength", "pattern", "format"],
  number: ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"],
  integer: ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"],
  array: ["items", "prefixItems", "contains", "minItems", "maxItems", "uniqueItems"],
  object: ["properties", "required", "additionalProperties", "patternProperties", "propertyNames", "minProperties", "maxProperties"],
};

/** Whether a value is of a JSON Schema type (for an enum split by type). */
const ofType = (type: string, value: unknown): boolean =>
  type === "null"
    ? value === null
    : type === "integer"
      ? Number.isInteger(value)
      : type === "array"
        ? Array.isArray(value)
        : type === "object"
          ? typeof value === "object" && value !== null && !Array.isArray(value)
          : typeof value === type;

/** Keys whose values are data, not schemas: copied as they are. */
const DATA_KEYS = new Set(["enum", "const", "default", "examples", "required"]);

/**
 * The same JSON Schema without `type` arrays: {"type": ["string", "number"]} (what zod
 * gives a union of plain types or a nullable) becomes {"anyOf": [{"type": "string"},
 * {"type": "number"}]}, each branch with its own keywords. It accepts exactly the same
 * values; some clients refuse a `type` array (MCP Inspector --strict flags it). The tools
 * still validate their input with zod, so nothing else changes.
 */
export function portableSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(portableSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) out[key] = DATA_KEYS.has(key) ? value : portableSchema(value);
  if (!Array.isArray(out.type)) return out;

  const types = out.type as string[];
  const branches = types.map((type) => {
    const branch: Record<string, unknown> = { type };
    for (const keyword of TYPE_KEYWORDS[type] ?? []) if (keyword in out) branch[keyword] = out[keyword];
    if (Array.isArray(out.enum)) branch.enum = out.enum.filter((value) => ofType(type, value));
    return branch;
  });
  delete out.type;
  delete out.enum;
  for (const keywords of Object.values(TYPE_KEYWORDS)) for (const keyword of keywords) delete out[keyword];
  if (out.anyOf) {
    out.allOf = [{ anyOf: out.anyOf }, { anyOf: branches }];
    delete out.anyOf;
  } else {
    out.anyOf = branches;
  }
  return out;
}
