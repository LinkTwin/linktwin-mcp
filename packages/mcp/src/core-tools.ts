import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  isLinkRef,
  type CreateCollectionInput,
  type CreateDomainInput,
  type CreateLinkInput,
  type CreatePixelInput,
  type CreateQrInput,
  type LinkTwinClient,
  type UpdateCollectionInput,
  type UpdateLinkInput,
  type UpdatePixelInput,
  type UpdateQrInput,
} from "@linktwin/client";
import { z } from "zod";
import { nullableOptionalShape, optionalShape, READS, respond, wholeId, writes, type ToolResult } from "./tool-helpers.js";

/*
 * The 34 core tools (since 1.0.0): links, analytics, collections, branded domains, pixels,
 * QR codes and the account. Thin wrappers over the client.
 */

/* Reusable zod pieces. Strings (not .url()) so app deep links / custom schemes pass through. */
/** A link: its id or its short URL, checked as the client checks it (no ?, #, \, spaces or ../). */
const idOrShortUrl = z
  .union([
    z.number().int().positive(),
    z.string().refine(isLinkRef, {
      message: "A link is its numeric id (e.g. 123) or its full short URL (e.g. https://linktw.in/abc), without ?, #, spaces or ../",
    }),
  ])
  .describe("Link ID (e.g. 123) or full short URL (e.g. https://linktw.in/abc)");
const collectionRef = z.union([z.number(), z.string()]);
const geoTarget = z.object({
  location: z.string().describe('Full country name, e.g. "United States"'),
  link: z.string().describe("Where visitors from there go"),
  state: z.string().optional().describe('Optional state/region, e.g. "California"'),
});
const deviceTarget = z.object({ device: z.string().describe('e.g. "iPhone", "Android"'), link: z.string().describe("Where visitors on that device go") });
const languageTarget = z.object({ language: z.string().describe('e.g. "en", "fr"'), link: z.string().describe("Where visitors with that browser language go") });
const abVariant = z.object({ link: z.string().describe("A variant destination"), percent: z.number().optional().describe("Share of visitors, in percent") });
const urlParameter = z.object({ name: z.string().describe('e.g. "utm_source"'), value: z.string() });

/** Paging of the list tools. */
const paging = {
  limit: z.number().int().optional().describe("Results per page"),
  page: z.number().int().optional().describe("Page number, from 1"),
};
const timezone = z.string().optional().describe('Time zone of the dates, e.g. "Europe/London" (default: the account\'s)');
/** The id of a collection, domain, pixel or QR code: a whole number. */
const itemId = (what: string) => wholeId(what);

/** Scalar + array fields shared by create/update link, without the required `url`. */
const linkOptionalFields = {
  custom: z.string().describe("Custom alias instead of a random one"),
  password: z.string().describe("Password visitors must enter to open the link"),
  domain: z.string().describe("Branded domain already added to the account"),
  expiry: z.string().describe('Expiration timestamp, e.g. "2025-12-31 23:59:59"'),
  clicklimit: z.number().int().describe("Most clicks before the link expires"),
  expirationredirect: z.string().describe("Where the link sends visitors after it expires (by date or click limit)"),
  note: z.string().describe("Internal note (not shown to visitors)"),
  display_title: z.string().describe("Dashboard-only label"),
  metatitle: z.string().describe("Social preview title"),
  metadescription: z.string().describe("Social preview description"),
  metaimage: z.string().describe("og:image: a public .jpg/.jpeg/.png URL"),
  pixels: z.array(collectionRef).describe("Pixel IDs or names (all IDs or all names)"),
  collections: z.array(collectionRef).describe("Collection IDs or names (all IDs or all names)"),
  geotarget: z.array(geoTarget).describe("Send visitors from a country (or state) to another destination"),
  devicetarget: z.array(deviceTarget).describe("Send visitors on a device to another destination"),
  languagetarget: z.array(languageTarget).describe("Send visitors by browser language to another destination"),
  abtesting: z.array(abVariant).describe("A/B test: split visitors between destinations"),
  parameters: z.array(urlParameter).describe("Query parameters added to the destination, e.g. UTM parameters"),
  bridge_override: z
    .union([z.literal(0), z.literal(1)])
    .describe("1: this link has its own redirect page settings (the four bridge_ and escape_ fields); 0: the account defaults"),
  bridge_page: z.union([z.literal(0), z.literal(1)]).describe('With bridge_override 1: 1 shows the redirect page ("Tap to Continue"), 0 redirects fast'),
  bridge_auto_redirect: z
    .union([z.literal(0), z.literal(1)])
    .describe("With bridge_override 1: 1 redirects after a delay, 0 waits for a tap"),
  bridge_redirect_delay: z.number().int().describe("With bridge_override 1: the delay in seconds (1 to 30)"),
  escape_inapp_browser: z
    .union([z.literal(0), z.literal(1)])
    .describe("With bridge_override 1, when the app is not installed: 1 leaves in-app browsers (Instagram, Facebook, TikTok) for the phone's browser, 0 stays"),
  tags: z
    .array(collectionRef)
    .describe("Link tag ids or names (list_link_tags); a new name becomes a tag. On update it replaces the link's tags ([] removes them)"),
};

/** Register the core tools. */
export function registerCoreTools(server: McpServer, client: LinkTwinClient): void {
  /* ----------------------------- Links ----------------------------- */

  server.registerTool(
    "create_link",
    {
      title: "Create short link",
      description:
        "Create a short link or deep link. Only `url` is required. Supports custom alias, password, " +
        "branded domain, expiry/click-limit, geo/device/language targeting, A/B testing, UTM parameters, " +
        "collections, tags and retargeting pixels. Returns the new link id and short URL.",
      inputSchema: { url: z.string().describe("(required) Long URL to shorten"), ...optionalShape(linkOptionalFields) },
      annotations: writes({ destructive: false, idempotent: false, openWorld: true }),
    },
    async (args): Promise<ToolResult> => respond(() => client.links.create(args as unknown as CreateLinkInput)),
  );

  server.registerTool(
    "list_links",
    {
      title: "List links",
      description: "List the account's links with pagination, ordering, full-text search, date, collection and tag filters. Each link carries its tags.",
      inputSchema: {
        limit: z.number().int().optional().describe("Results per page (default 15)"),
        page: z.number().int().optional().describe("Page number, from 1"),
        order: z
          .enum(["date", "date_desc", "date_asc", "clicks_desc", "clicks_asc", "name_asc", "name_desc"])
          .optional()
          .describe("Sort order"),
        search: z.string().optional().describe("Find links by alias, URL, title or description"),
        date_from: z.string().optional().describe("Y-m-d or ISO 8601"),
        date_to: z.string().optional().describe("Y-m-d or ISO 8601"),
        collections: z.array(collectionRef).optional().describe("Filter by collection IDs or names"),
        tags: z.array(collectionRef).optional().describe("Only links with these tags: ids or names (list_link_tags)"),
        tags_mode: z.enum(["any", "all"]).optional().describe("With tags: any (default, one of them) or all (every one)"),
        timezone,
      },
      annotations: READS,
    },
    async (args): Promise<ToolResult> => respond(() => client.links.list(args)),
  );

  server.registerTool(
    "get_link",
    {
      title: "Get link",
      description:
        "Get full details for one link (targeting rules, expiry, collections, pixels) plus its click stats " +
        "(when the plan/permission allows). Accepts a numeric id or the full short URL.",
      inputSchema: { id: idOrShortUrl, timezone },
      annotations: READS,
    },
    async ({ id, timezone }): Promise<ToolResult> => respond(() => client.links.get(id, timezone)),
  );

  server.registerTool(
    "update_link",
    {
      title: "Update link",
      description:
        "Update a link. Send only the fields to change. Array fields are a full replacement (send [] to clear); " +
        "scalar fields accept null to clear. Accepts a numeric id or the full short URL.",
      inputSchema: { id: idOrShortUrl, ...nullableOptionalShape({ url: z.string().describe("New destination URL"), ...linkOptionalFields }) },
      annotations: writes({ destructive: true, idempotent: true, openWorld: true }),
    },
    async (args): Promise<ToolResult> => {
      const { id, ...rest } = args as { id: string | number } & Record<string, unknown>;
      return respond(() => client.links.update(id, rest as UpdateLinkInput));
    },
  );

  server.registerTool(
    "delete_link",
    {
      title: "Delete link",
      description: "Permanently delete one link. Accepts a numeric id or the full short URL.",
      inputSchema: { id: idOrShortUrl },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id }): Promise<ToolResult> => respond(() => client.links.delete(id)),
  );

  server.registerTool(
    "bulk_delete_links",
    {
      title: "Bulk delete links",
      description: "Delete multiple links at once by their numeric IDs.",
      inputSchema: { ids: z.array(z.number().int()).min(1).describe("Link IDs to delete") },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ ids }): Promise<ToolResult> => respond(() => client.links.bulkDelete(ids)),
  );

  /* --------------------------- Statistics -------------------------- */

  server.registerTool(
    "get_link_stats",
    {
      title: "Get link analytics",
      description: "Get detailed click analytics (countries, referrers, browsers, OS, day trend) for one link.",
      inputSchema: { id: idOrShortUrl, timezone },
      annotations: READS,
    },
    async ({ id, timezone }): Promise<ToolResult> => respond(() => client.stats.link(id, timezone)),
  );

  server.registerTool(
    "get_dashboard_stats",
    {
      title: "Account dashboard stats",
      description: "Get aggregated account KPIs and a click time series for a period (1d/1w/1m/1y/max).",
      inputSchema: {
        period: z.enum(["1d", "1w", "1m", "1y", "max"]).optional().describe("1d, 1w, 1m, 1y or max"),
        timezone,
      },
      annotations: READS,
    },
    async (args): Promise<ToolResult> => respond(() => client.stats.dashboard(args)),
  );

  server.registerTool(
    "get_detailed_stats",
    {
      title: "Account detailed stats",
      description:
        "Get account KPIs plus breakdowns by country, referrer, browser, device, language and city for a date range " +
        "(1d/7d/30d/max/custom), optionally filtered by collection.",
      inputSchema: {
        date_range: z.enum(["1d", "7d", "30d", "max", "custom"]).optional().describe("1d, 7d, 30d, max, or custom with start_date and end_date"),
        start_date: z.string().optional().describe("Required when date_range=custom"),
        end_date: z.string().optional().describe("Required when date_range=custom"),
        collections: z.array(collectionRef).optional().describe("Only links in these collections: IDs or names"),
        timezone,
      },
      annotations: READS,
    },
    async (args): Promise<ToolResult> => respond(() => client.stats.detailed(args)),
  );

  server.registerTool(
    "get_day_trend",
    {
      title: "Account day trend",
      description: "Get the hourly/daily click distribution (day trend) for the account.",
      inputSchema: {
        period: z.enum(["1d", "1w", "1m", "1y", "max"]).optional().describe("1d, 1w, 1m, 1y or max"),
        timezone,
      },
      annotations: READS,
    },
    async (args): Promise<ToolResult> => respond(() => client.stats.dayTrend(args)),
  );

  /* --------------------------- Collections ------------------------- */

  server.registerTool(
    "list_collections",
    {
      title: "List collections",
      description: "List the account's link collections (folders/rotators).",
      inputSchema: paging,
      annotations: READS,
    },
    async (args): Promise<ToolResult> => respond(() => client.collections.list(args)),
  );

  server.registerTool(
    "get_collection",
    {
      title: "Get collection items",
      description: "List the items (links, bios, QR codes) inside a collection.",
      inputSchema: { id: itemId("Collection ID (list_collections)"), ...paging },
      annotations: READS,
    },
    async ({ id, ...rest }): Promise<ToolResult> => respond(() => client.collections.get(id, rest)),
  );

  server.registerTool(
    "create_collection",
    {
      title: "Create collection",
      description: "Create a collection. Only `name` is required.",
      inputSchema: {
        name: z.string().describe("The collection's name"),
        slug: z.string().optional().describe("Rotator slug"),
        description: z.string().optional().describe("Description"),
        color: z.string().optional().describe("HEX badge color"),
        public: z.boolean().optional().describe("Whether the collection has a public page"),
        starred: z.boolean().optional().describe("Pin it to the top of the list"),
      },
      annotations: writes({ destructive: false, idempotent: false, openWorld: false }),
    },
    async (args): Promise<ToolResult> => respond(() => client.collections.create(args as CreateCollectionInput)),
  );

  server.registerTool(
    "update_collection",
    {
      title: "Update collection",
      description: "Update a collection's name, description, color, visibility or starred state.",
      inputSchema: {
        id: itemId("Collection ID (list_collections)"),
        name: z.string().optional().describe("New name"),
        slug: z.string().optional().describe("Rotator slug"),
        description: z.string().optional().describe("Description"),
        color: z.string().optional().describe("HEX badge color"),
        public: z.boolean().optional().describe("Whether the collection has a public page"),
        starred: z.boolean().optional().describe("Pin it to the top of the list"),
      },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id, ...rest }): Promise<ToolResult> =>
      respond(() => client.collections.update(id, rest as UpdateCollectionInput)),
  );

  server.registerTool(
    "add_links_to_collection",
    {
      title: "Add/remove links in collection",
      description: "Bulk add and/or remove links from a collection by link IDs.",
      inputSchema: {
        id: itemId("Collection ID (list_collections)"),
        add: z.array(z.number().int()).optional().describe("Link IDs to add to the collection"),
        remove: z.array(z.number().int()).optional().describe("Link IDs to take off"),
      },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id, add, remove }): Promise<ToolResult> => respond(() => client.collections.assignLinks(id, { add, remove })),
  );

  server.registerTool(
    "delete_collection",
    {
      title: "Delete collection",
      description: "Delete a collection. Its items are unassigned, not deleted.",
      inputSchema: { id: itemId("Collection ID (list_collections)") },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id }): Promise<ToolResult> => respond(() => client.collections.delete(id)),
  );

  /* ----------------------------- Domains --------------------------- */

  server.registerTool(
    "list_domains",
    {
      title: "List domains",
      description: "List all domains available for shortening: standard platform domains and branded custom domains.",
      inputSchema: paging,
      annotations: READS,
    },
    async (args): Promise<ToolResult> => respond(() => client.domains.list(args)),
  );

  server.registerTool(
    "add_domain",
    {
      title: "Add branded domain",
      description: "Add a branded custom domain (must already be pointed at LinkTwin's servers).",
      inputSchema: {
        domain: z.string().describe("Domain including http:// or https://"),
        redirectroot: z.string().optional().describe("Where the bare domain sends visitors"),
        redirect404: z.string().optional().describe("Where an unknown alias on the domain sends visitors"),
      },
      annotations: writes({ destructive: false, idempotent: false, openWorld: true }),
    },
    async (args): Promise<ToolResult> => respond(() => client.domains.create(args as CreateDomainInput)),
  );

  server.registerTool(
    "update_domain",
    {
      title: "Update domain",
      description: "Update a branded domain's root redirect or custom 404.",
      inputSchema: {
        id: itemId("Domain ID (list_domains)"),
        redirectroot: z.string().nullable().optional().describe("Where the bare domain sends visitors (null clears)"),
        redirect404: z.string().nullable().optional().describe("Where an unknown alias sends visitors (null clears)"),
      },
      annotations: writes({ destructive: true, idempotent: true, openWorld: true }),
    },
    async ({ id, ...rest }): Promise<ToolResult> => respond(() => client.domains.update(id, rest)),
  );

  server.registerTool(
    "delete_domain",
    {
      title: "Delete domain",
      description: "Delete a branded domain.",
      inputSchema: { id: itemId("Domain ID (list_domains)") },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id }): Promise<ToolResult> => respond(() => client.domains.delete(id)),
  );

  /* ----------------------------- Pixels ---------------------------- */

  server.registerTool(
    "list_pixels",
    {
      title: "List pixels",
      description: "List retargeting pixels (Facebook, GTM, etc.) on the account.",
      inputSchema: paging,
      annotations: READS,
    },
    async (args): Promise<ToolResult> => respond(() => client.pixels.list(args)),
  );

  server.registerTool(
    "get_pixel",
    {
      title: "Get pixel",
      description: "Get one pixel and the links it is assigned to.",
      inputSchema: { id: itemId("Pixel ID (list_pixels)"), ...paging },
      annotations: READS,
    },
    async ({ id, ...rest }): Promise<ToolResult> => respond(() => client.pixels.get(id, rest)),
  );

  server.registerTool(
    "create_pixel",
    {
      title: "Create pixel",
      description: "Create a retargeting pixel. `type` (e.g. fbpixel, gtmpixel), `name` and `tag` are required.",
      inputSchema: {
        type: z.string().describe("Pixel type, e.g. fbpixel, gtmpixel"),
        name: z.string().describe("A name to tell it apart"),
        tag: z.string().describe("The pixel or container ID from the ad platform"),
        event: z.string().optional().describe("(Facebook only) extra standard event, e.g. Lead, Purchase"),
      },
      annotations: writes({ destructive: false, idempotent: false, openWorld: true }),
    },
    async (args): Promise<ToolResult> => respond(() => client.pixels.create(args as CreatePixelInput)),
  );

  server.registerTool(
    "update_pixel",
    {
      title: "Update pixel",
      description: "Update a pixel's name, tag or event.",
      inputSchema: {
        id: itemId("Pixel ID (list_pixels)"),
        name: z.string().optional().describe("New name"),
        tag: z.string().describe("The pixel or container ID from the ad platform"),
        event: z.string().optional().describe("(Facebook only) extra standard event, e.g. Lead"),
      },
      annotations: writes({ destructive: true, idempotent: true, openWorld: true }),
    },
    async ({ id, ...rest }): Promise<ToolResult> => respond(() => client.pixels.update(id, rest as UpdatePixelInput)),
  );

  server.registerTool(
    "delete_pixel",
    {
      title: "Delete pixel",
      description: "Delete a retargeting pixel.",
      inputSchema: { id: itemId("Pixel ID (list_pixels)") },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id }): Promise<ToolResult> => respond(() => client.pixels.delete(id)),
  );

  server.registerTool(
    "assign_pixel_to_links",
    {
      title: "Assign pixel to links",
      description: "Bulk add and/or remove a pixel from links by link IDs.",
      inputSchema: {
        id: itemId("Pixel ID (list_pixels)"),
        add: z.array(z.number().int()).optional().describe("Link IDs to fire the pixel on"),
        remove: z.array(z.number().int()).optional().describe("Link IDs to take off"),
      },
      annotations: writes({ destructive: true, idempotent: true, openWorld: true }),
    },
    async ({ id, add, remove }): Promise<ToolResult> => respond(() => client.pixels.assignLinks(id, { add, remove })),
  );

  /* ----------------------------- QR codes -------------------------- */

  server.registerTool(
    "list_qr_codes",
    {
      title: "List QR codes",
      description: "List the account's QR codes.",
      inputSchema: paging,
      annotations: READS,
    },
    async (args): Promise<ToolResult> => respond(() => client.qr.list(args)),
  );

  server.registerTool(
    "get_qr_code",
    {
      title: "Get QR code",
      description: "Get one QR code's details and scan analytics.",
      inputSchema: { id: itemId("QR code ID (list_qr_codes)") },
      annotations: READS,
    },
    async ({ id }): Promise<ToolResult> => respond(() => client.qr.get(id)),
  );

  server.registerTool(
    "create_qr_code",
    {
      title: "Create QR code",
      description:
        "Create a QR code. `type` (text|vcard|link|email|phone|sms|wifi) and `data` are required. " +
        "Optional foreground/background colors and a logo URL.",
      inputSchema: {
        type: z.enum(["text", "vcard", "link", "email", "phone", "sms", "wifi"]).describe("What the QR code holds"),
        data: z.union([z.string(), z.record(z.string(), z.unknown())]).describe("What goes in the QR code: a text (the URL for type link) or an object, depending on the type"),
        background: z.string().optional().describe('e.g. "rgb(255,255,255)"'),
        foreground: z.string().optional().describe('e.g. "rgb(0,0,0)"'),
        logo: z.string().optional().describe("Logo URL (png or jpg)"),
      },
      annotations: writes({ destructive: false, idempotent: false, openWorld: true }),
    },
    async (args): Promise<ToolResult> => respond(() => client.qr.create(args as unknown as CreateQrInput)),
  );

  server.registerTool(
    "update_qr_code",
    {
      title: "Update QR code",
      description: "Update a QR code's data, colors or logo.",
      inputSchema: {
        id: itemId("QR code ID (list_qr_codes)"),
        data: z.union([z.string(), z.record(z.string(), z.unknown())]).describe("The new content"),
        background: z.string().optional().describe('e.g. "rgb(255,255,255)"'),
        foreground: z.string().optional().describe('e.g. "rgb(0,0,0)"'),
        logo: z.string().optional().describe("Logo URL (png or jpg)"),
      },
      annotations: writes({ destructive: true, idempotent: true, openWorld: true }),
    },
    async ({ id, ...rest }): Promise<ToolResult> => respond(() => client.qr.update(id, rest as unknown as UpdateQrInput)),
  );

  server.registerTool(
    "delete_qr_code",
    {
      title: "Delete QR code",
      description: "Delete a QR code.",
      inputSchema: { id: itemId("QR code ID (list_qr_codes)") },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ id }): Promise<ToolResult> => respond(() => client.qr.delete(id)),
  );

  /* ----------------------------- Account --------------------------- */

  server.registerTool(
    "get_account",
    {
      title: "Get account info",
      description: "Get the account's plan, limits, current usage, default domain, timezone and workspaces.",
      inputSchema: {},
      annotations: READS,
    },
    async (): Promise<ToolResult> => respond(() => client.account.get()),
  );

  server.registerTool(
    "update_account_settings",
    {
      title: "Update account settings",
      description: "Update the default shortening domain and/or timezone.",
      inputSchema: {
        default_domain: z.string().optional().describe("One of the account's domains (list_domains)"),
        timezone: z.string().optional().describe('e.g. "Europe/London"'),
      },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async (args): Promise<ToolResult> => respond(() => client.account.updateSettings(args)),
  );

  server.registerTool(
    "switch_workspace",
    {
      title: "Switch workspace",
      description:
        'Switch the account to its personal workspace ("default") or a team workspace (a workspace token from ' +
        "get_account). The choice is saved on the account as its preferred workspace, not only for this server: " +
        "later API calls use it, and so do the LinkTwin app and the dashboard when no other workspace is picked there.",
      inputSchema: { workspace_token: z.string().describe('A workspace token from get_account, or "default" for the personal workspace') },
      annotations: writes({ destructive: true, idempotent: true, openWorld: false }),
    },
    async ({ workspace_token }): Promise<ToolResult> => respond(() => client.account.switchWorkspace(workspace_token)),
  );
}
