import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BulkEditChange, CreateWebhookInput, LinkTwinClient } from "@linktwin/client";
import { z } from "zod";
import { READS, respond, wholeId, writes, type ToolResult } from "./tool-helpers.js";

/*
 * The link tools of 1.2.0: bulk edit (preview, apply, undo), link tags and webhooks. Thin
 * wrappers over client.links.bulk*, client.tags and client.webhooks.
 */

/** What a bulk edit can change (the API's ops). */
const BULK_OPS = [
  "destination",
  "replace",
  "utm",
  "domain",
  "expiry",
  "clicklimit",
  "pixels_add",
  "pixels_remove",
  "collection_add",
  "collection_remove",
  "tags_add",
  "tags_remove",
] as const;

/** The input of preview_bulk_edit and bulk_edit_links: the links, the op and its fields. */
const bulkEditShape = {
  ids: z.array(z.number().int().positive()).min(1).max(500).describe("The link ids (from list_links), at most 500"),
  op: z
    .enum(BULK_OPS)
    .describe(
      "What to change: destination (url), replace (find, replace, match_case), utm (utm_mode and the utm_ fields), " +
        "domain (domain), expiry (expiry), clicklimit (clicklimit), pixels_add or pixels_remove (pixels), " +
        "collection_add or collection_remove (collection), tags_add or tags_remove (tags)",
    ),
  url: z.string().optional().describe("op destination: the new address of every link"),
  find: z.string().optional().describe("op replace: the text to find in each address"),
  replace: z.string().optional().describe('op replace: what it becomes ("" removes it)'),
  match_case: z.boolean().optional().describe("op replace: capitals count (default false)"),
  utm_mode: z.enum(["add", "replace"]).optional().describe("op utm: add (keep the UTM parameters there, default) or replace (only these)"),
  utm_source: z.string().optional().describe("op utm: utm_source"),
  utm_medium: z.string().optional().describe("op utm: utm_medium"),
  utm_campaign: z.string().optional().describe("op utm: utm_campaign"),
  utm_term: z.string().optional().describe("op utm: utm_term"),
  utm_content: z.string().optional().describe("op utm: utm_content"),
  domain: z.string().optional().describe("op domain: one of the account's domains (list_domains)"),
  expiry: z.string().optional().describe('op expiry: "YYYY-MM-DD HH:MM" in the account\'s time zone; "" removes it'),
  clicklimit: z
    .union([z.number().int().min(0), z.literal("")])
    .optional()
    .describe('op clicklimit: the most clicks; 0 or "" removes the limit'),
  pixels: z.array(z.number().int().positive()).optional().describe("op pixels_add or pixels_remove: pixel ids (list_pixels)"),
  collection: z.number().int().positive().optional().describe("op collection_add or collection_remove: the collection id (list_collections)"),
  tags: z
    .array(z.union([z.string(), z.number()]))
    .optional()
    .describe("op tags_add or tags_remove: tag names or ids (list_link_tags); tags_add makes new names"),
};

/** The ids and the change of a bulk edit input. */
function bulkInput(args: Record<string, unknown>): { ids: number[]; change: BulkEditChange } {
  const { ids, ...change } = args as { ids: number[] } & Record<string, unknown>;
  return { ids, change: change as unknown as BulkEditChange };
}

const tagIdSchema = wholeId("Tag id, e.g. 4 (from list_link_tags)");
const webhookIdSchema = wholeId("Webhook id, e.g. 7 (from list_webhooks)");
const hexColor = z.string().describe('A hex color, e.g. "#2563eb" (list_link_tags gives the ones to pick from)');

export interface LinkToolsOptions {
  /** Extra fields for create_webhook's filters (an extension point). */
  webhookFilters?: z.ZodRawShape;
}

export function registerLinkTools(server: McpServer, client: LinkTwinClient, options: LinkToolsOptions = {}): void {
  /* ---------------------------- Bulk edit -------------------------- */

  server.registerTool(
    "preview_bulk_edit",
    {
      title: "Preview a bulk edit",
      description:
        "See what a bulk edit of up to 500 links would do, without changing anything. Answers how many links would " +
        "change (changing), are already like that (unchanged) or cannot change (problems, with the first ones and why in " +
        "issues), a few links before and after (samples), and ids: the links that would change. Then bulk_edit_links with " +
        "the same input applies it. Link ids come from list_links.",
      inputSchema: bulkEditShape,
      annotations: READS,
    },
    async (args): Promise<ToolResult> => {
      const { ids, change } = bulkInput(args);
      return respond(() => client.links.bulkPreview(ids, change));
    },
  );

  server.registerTool(
    "bulk_edit_links",
    {
      title: "Bulk edit links",
      description:
        "Change many links at once (up to 500): a new destination, text replaced in the addresses, UTM parameters, the " +
        "domain, the expiry, the click limit, pixels, a collection or tags. This tool saves the change; preview_bulk_edit " +
        "shows the same change without saving it. Takes the same input as preview_bulk_edit and applies it step by step. Answers edit_id, changed and unchanged (ids), failed (with why), flagged (a new address a " +
        "security check stopped), and stopped and skipped when an error ended it part way. undo_bulk_edit takes the whole " +
        "change back for 24 hours.",
      inputSchema: bulkEditShape,
      // A new destination is read for its title and image, so it reaches outside the account.
      annotations: writes({ destructive: true, idempotent: false, openWorld: true }),
    },
    async (args): Promise<ToolResult> => {
      const { ids, change } = bulkInput(args);
      return respond(() => client.links.bulkEdit(ids, change));
    },
  );

  server.registerTool(
    "undo_bulk_edit",
    {
      title: "Undo a bulk edit",
      description:
        "Take back a bulk edit (bulk_edit_links) within 24 hours: the links get their values from before. Without edit_id: " +
        "the last change. A link edited since keeps its newer values (counted in kept). Answers restored, kept, issues " +
        "and remaining (0 when it is all back).",
      inputSchema: {
        edit_id: z.number().int().positive().optional().describe("The change's edit_id (from bulk_edit_links); default the last change"),
      },
      annotations: writes({ destructive: true, idempotent: false, openWorld: true }),
    },
    async ({ edit_id }): Promise<ToolResult> => respond(() => client.links.bulkUndoAll(edit_id)),
  );

  /* ---------------------------- Link tags -------------------------- */

  server.registerTool(
    "list_link_tags",
    {
      title: "List link tags",
      description:
        "The account's link tags: id, name, color and how many links carry each, plus the colors to pick from. Pass " +
        "names or ids as `tags` to create_link, update_link, list_links or bulk_edit_links.",
      inputSchema: {},
      annotations: READS,
    },
    async (): Promise<ToolResult> => respond(() => client.tags.list()),
  );

  server.registerTool(
    "create_link_tag",
    {
      title: "Create link tag",
      description: "Create a link tag. A name that is a tag already answers that tag. Answers the tag (id, name, color).",
      inputSchema: {
        name: z.string().describe("The tag's name"),
        color: hexColor.optional(),
      },
      annotations: writes({ destructive: false, idempotent: true, openWorld: false }),
    },
    async ({ name, color }): Promise<ToolResult> =>
      respond(() => client.tags.create({ name, ...(color !== undefined ? { color } : {}) })),
  );

  server.registerTool(
    "update_link_tag",
    {
      title: "Update link tag",
      description: "Rename a link tag or change its color. The links that carry it keep it. Answers the tag.",
      inputSchema: {
        id: tagIdSchema,
        name: z.string().optional().describe("The new name"),
        color: hexColor.optional(),
      },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id, name, color }): Promise<ToolResult> =>
      respond(() => client.tags.update(id, { ...(name !== undefined ? { name } : {}), ...(color !== undefined ? { color } : {}) })),
  );

  server.registerTool(
    "delete_link_tag",
    {
      title: "Delete link tag",
      description: "Delete a link tag: it comes off every link that carries it (the links stay). It cannot be undone.",
      inputSchema: { id: tagIdSchema },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id }): Promise<ToolResult> => respond(() => client.tags.delete(id)),
  );

  registerWebhookTools(server, client, options);
}

/** The webhook tools: part of the link tools, and exported to be registered on their own. */
export function registerWebhookTools(server: McpServer, client: LinkTwinClient, options: LinkToolsOptions = {}): void {
  /* ---------------------------- Webhooks --------------------------- */

  server.registerTool(
    "list_webhooks",
    {
      title: "List webhooks",
      description:
        "The account's webhooks: id, name, url, events, filters, status (active, or disabled after failures), failures in " +
        "a row, the last delivery and its HTTP status, and the most webhooks the account can have (limit).",
      inputSchema: {},
      annotations: READS,
    },
    async (): Promise<ToolResult> => respond(() => client.webhooks.list()),
  );

  const filterIds = (what: string) => z.array(z.number().int().positive()).optional().describe(what);
  const filters = z
    .object({
      link_ids: filterIds("link.created and link.clicked: only these links (list_links)"),
      collection_ids: filterIds("link.created and link.clicked: only links in these collections (list_collections)"),
      ...options.webhookFilters,
    })
    .optional()
    .describe("Only some of the events (leave out for all)");

  server.registerTool(
    "create_webhook",
    {
      title: "Create webhook",
      description:
        "Create a webhook: LinkTwin POSTs every event of the kinds chosen to `url`, signed with a secret. Event names " +
        "come from list_webhook_events (e.g. link.created, link.clicked). The answer carries the webhook and its signing " +
        "`secret`: the only time it is shown. test_webhook sends a test event.",
      inputSchema: {
        url: z.string().describe("The address that gets the events (https)"),
        events: z.array(z.string()).min(1).describe("Event names from list_webhook_events"),
        name: z.string().optional().describe("A name to tell it apart"),
        filters,
      },
      annotations: writes({ destructive: false, idempotent: false, openWorld: true }),
    },
    async (args): Promise<ToolResult> => respond(() => client.webhooks.create(args as CreateWebhookInput)),
  );

  server.registerTool(
    "delete_webhook",
    {
      title: "Delete webhook",
      description: "Delete a webhook: its address gets no more events. It cannot be undone (create_webhook makes a new one, with a new secret).",
      inputSchema: { id: webhookIdSchema },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id }): Promise<ToolResult> => respond(() => client.webhooks.delete(id)),
  );

  server.registerTool(
    "test_webhook",
    {
      title: "Send a test event",
      description:
        "Send a test event (a sample of the webhook's first event kind) to the webhook's address now. Answers delivered " +
        "(true or false), the HTTP status the server gave (0 when it did not answer) and how long it took.",
      inputSchema: { id: webhookIdSchema },
      // A delivery to the user's server cannot be taken back.
      annotations: writes({ destructive: true, idempotent: false, openWorld: true }),
    },
    async ({ id }): Promise<ToolResult> => respond(() => client.webhooks.test(id)),
  );

  server.registerTool(
    "list_webhook_events",
    {
      title: "List webhook events",
      description:
        "Every event a webhook can take: event (the name create_webhook takes), name, description and a sample of its " +
        "data. With `event`: the latest events of that kind instead (samples while there are none yet).",
      inputSchema: {
        event: z
          .string()
          .regex(/^[a-z_]+(?:\.[a-z_]+)*$/, "An event name is lowercase words with dots, e.g. link.clicked")
          .optional()
          .describe("An event name, e.g. link.clicked: its latest events"),
        limit: z.number().int().min(1).max(25).optional().describe("With event: how many (1 to 25, default 3)"),
      },
      annotations: READS,
    },
    async ({ event, limit }): Promise<ToolResult> =>
      respond(() => (event ? client.webhooks.recent(event, limit) : client.webhooks.events())),
  );
}
