import type { Command } from "commander";
import type { CreateLinkInput, UpdateLinkInput } from "@linktwin/client";
import { clientFrom, mergeJsonData, parseIntList, parseIntOption, parseLinkRef, parseRefs } from "../client.js";
import { bold, cyan, dim, info, keyValue, output, success, table, truncate } from "../output.js";
import { registerLinksBulk } from "./links-bulk.js";

interface LinkFlags {
  custom?: string;
  password?: string;
  domain?: string;
  expiry?: string;
  clicklimit?: number;
  expirationRedirect?: string;
  note?: string;
  displayTitle?: string;
  metatitle?: string;
  metadescription?: string;
  metaimage?: string;
  collections?: Array<number | string>;
  pixels?: Array<number | string>;
  tags?: Array<number | string>;
  data?: string;
}

function buildBody(flags: LinkFlags): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (flags.custom !== undefined) body.custom = flags.custom;
  if (flags.password !== undefined) body.password = flags.password;
  if (flags.domain !== undefined) body.domain = flags.domain;
  if (flags.expiry !== undefined) body.expiry = flags.expiry;
  if (flags.clicklimit !== undefined) body.clicklimit = flags.clicklimit;
  if (flags.expirationRedirect !== undefined) body.expirationredirect = flags.expirationRedirect;
  if (flags.note !== undefined) body.note = flags.note;
  if (flags.displayTitle !== undefined) body.display_title = flags.displayTitle;
  if (flags.metatitle !== undefined) body.metatitle = flags.metatitle;
  if (flags.metadescription !== undefined) body.metadescription = flags.metadescription;
  if (flags.metaimage !== undefined) body.metaimage = flags.metaimage;
  if (flags.collections !== undefined) body.collections = flags.collections;
  if (flags.pixels !== undefined) body.pixels = flags.pixels;
  if (flags.tags !== undefined) body.tags = flags.tags;
  return mergeJsonData(body, flags.data);
}

function addLinkOptions(cmd: Command): Command {
  return cmd
    .option("-c, --custom <alias>", "Custom alias instead of a random one")
    .option("-p, --password <password>", "Password protect the link")
    .option("-d, --domain <domain>", "Branded domain to use")
    .option("--expiry <datetime>", 'Expiration, e.g. "2025-12-31 23:59:59"')
    .option("--clicklimit <n>", "Max clicks before expiry", parseIntOption)
    .option("--expiration-redirect <url>", "Where to send visitors after expiry")
    .option("--note <text>", "Internal note (not shown to visitors)")
    .option("--display-title <text>", "Dashboard-only label")
    .option("--metatitle <text>", "og:title override")
    .option("--metadescription <text>", "og:description override")
    .option("--metaimage <url>", "og:image URL (.jpg/.jpeg/.png)")
    .option("--collections <list>", "Comma-separated collection IDs or names", parseRefs)
    .option("--pixels <list>", "Comma-separated pixel IDs or names", parseRefs)
    .option("--tags <list>", 'Comma-separated tag names or IDs; a new name becomes a tag (on update it replaces them, "" removes them)', parseRefs)
    .option(
      "--data <json>",
      "Raw JSON merged into the request body (for geotarget, devicetarget, abtesting, parameters, …)",
    );
}

export function registerLinks(program: Command): void {
  const links = program.command("links").description("Create, list and manage short links");

  addLinkOptions(
    links
      .command("create <url>")
      .description("Create a short link or deep link"),
  ).action(async (url: string, flags: LinkFlags, command: Command) => {
    const client = clientFrom(command);
    const body = { url, ...buildBody(flags) } as CreateLinkInput;
    const res = await client.links.create(body);
    output(res, (r: typeof res) => {
      success(`Created ${cyan(r.shorturl)}`);
      info(keyValue([["ID", r.id], ["Short URL", r.shorturl], ["Title", r.title], ["Destination", url]]));
    });
  });

  links
    .command("list")
    .description("List your links")
    .option("-l, --limit <n>", "Results per page", parseIntOption)
    .option("--page <n>", "Page number", parseIntOption)
    .option("-o, --order <order>", "date | date_desc | clicks_desc | clicks_asc | name_asc | name_desc")
    .option("-s, --search <query>", "Search alias, URL, title or description")
    .option("--from <date>", "Filter from date (Y-m-d)")
    .option("--to <date>", "Filter to date (Y-m-d)")
    .option("--collections <list>", "Filter by collection IDs or names", parseRefs)
    .option("--tags <list>", "Only links with these tags: comma-separated names or IDs (one of them; --all-tags for every one)", parseRefs)
    .option("--all-tags", "With --tags: links with every one of the tags")
    .action(
      async (
        flags: {
          limit?: number;
          page?: number;
          order?: string;
          search?: string;
          from?: string;
          to?: string;
          collections?: Array<number | string>;
          tags?: Array<number | string>;
          allTags?: boolean;
        },
        command: Command,
      ) => {
        if (flags.allTags && flags.tags === undefined) throw new Error("--all-tags goes with --tags, e.g. --tags sale,summer --all-tags");
        const client = clientFrom(command);
        const res = await client.links.list({
          limit: flags.limit,
          page: flags.page,
          order: flags.order,
          search: flags.search,
          date_from: flags.from,
          date_to: flags.to,
          collections: flags.collections,
          tags: flags.tags,
          tags_mode: flags.allTags ? "all" : undefined,
        });
        output(res, (r: typeof res) => {
          const urls = r.data.urls ?? [];
          if (urls.length === 0) {
            info(dim("No links found."));
            return;
          }
          const withTags = urls.some((u) => (u.tags ?? []).length > 0);
          info(
            table(
              ["ID", "Short URL", "Clicks", "Title", ...(withTags ? ["Tags"] : []), "Created"],
              urls.map((u) => [
                u.id,
                u.shorturl,
                u.clicks,
                truncate(u.display_title || u.title, 32),
                ...(withTags ? [truncate((u.tags ?? []).map((t) => t.name).join(", "), 24)] : []),
                u.date,
              ]),
            ),
          );
          info(dim(`\nPage ${r.data.currentpage}/${r.data.maxpage} · ${r.data.result} total`));
        });
      },
    );

  links
    .command("get")
    .argument("<id>", "Link ID or short URL", parseLinkRef)
    .description("Show full details for a link (id or short URL)")
    .option("--timezone <tz>", "Timezone for dates")
    .action(async (id: string, flags: { timezone?: string }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.links.get(id, flags.timezone);
      output(res, (r: typeof res) => {
        const d = r.details;
        info(bold(d.shorturl));
        info(
          keyValue([
            ["ID", d.id],
            ["Alias", d.alias],
            ["Destination", d.longurl],
            ["Domain", d.domain],
            ["Title", d.title],
            ["Display title", d.display_title],
            ["Password", d.pass ? "yes" : "no"],
            ["Expiry", d.expiry],
            ["Click limit", d.clicklimit],
            ["Collections", d.collections?.map((c) => c.name).join(", ") || null],
            ["Pixels", d.pixels?.map((p) => p.name).join(", ") || null],
            ["Tags", d.tags?.map((t) => t.name).join(", ") || null],
            ["Created", d.date],
          ]),
        );
        if (r.data) {
          info(dim(`\nClicks: ${r.data.clicks} · Unique: ${r.data.uniqueClicks}`));
        }
      });
    });

  addLinkOptions(
    links
      .command("update")
      .argument("<id>", "Link ID or short URL", parseLinkRef)
      .description("Update a link (id or short URL). Only changed fields are sent.")
      .option("--url <url>", "New destination URL"),
  ).action(async (id: string, flags: LinkFlags & { url?: string }, command: Command) => {
    const client = clientFrom(command);
    const body = buildBody(flags) as UpdateLinkInput;
    if (flags.url !== undefined) (body as Record<string, unknown>).url = flags.url;
    if (Object.keys(body).length === 0) {
      throw new Error("Nothing to update. Pass at least one field (e.g. --url, --custom, --note, --tags, --data).");
    }
    const res = await client.links.update(id, body);
    output(res, (r: typeof res) => success(`Updated ${cyan(r.shorturl)}`));
  });

  links
    .command("delete")
    .argument("<id>", "Link ID or short URL", parseLinkRef)
    .description("Delete a link (id or short URL)")
    .option("-y, --yes", "Skip confirmation")
    .action(async (id: string, flags: { yes?: boolean }, command: Command) => {
      if (!flags.yes) {
        throw new Error(`Refusing to delete "${id}" without confirmation. Re-run with --yes.`);
      }
      const client = clientFrom(command);
      const res = await client.links.delete(id);
      output(res, (r: typeof res) => success(r.message));
    });

  links
    .command("bulk-delete <ids>")
    .description("Delete multiple links by comma-separated IDs")
    .option("-y, --yes", "Skip confirmation")
    .action(async (ids: string, flags: { yes?: boolean }, command: Command) => {
      const idList = parseIntList(ids);
      if (!flags.yes) {
        throw new Error(`Refusing to delete ${idList.length} links without confirmation. Re-run with --yes.`);
      }
      const client = clientFrom(command);
      const res = await client.links.bulkDelete(idList);
      output(res, (r: typeof res) => success(`Deleted ${r.deleted.length} link(s).`));
    });

  registerLinksBulk(links);
}
