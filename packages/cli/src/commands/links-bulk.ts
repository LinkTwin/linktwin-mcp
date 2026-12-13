import type { Command } from "commander";
import type { BulkEditChange, BulkEditIssue, BulkEditOp, BulkEditResult, BulkPreviewResponse } from "@linktwin/client";
import { clientFrom, parseIntList, parseIntOption, parseRefs } from "../client.js";
import { bold, dim, info, isJsonMode, keyValue, output, printJson, success, table, truncate, yellow } from "../output.js";
import { example } from "./common.js";

/*
 * `linktwin links bulk <op>`: change many links at once (a new destination, text replaced
 * in the addresses, UTM parameters, the domain, the expiry, the click limit, pixels, a
 * collection, tags). Without --yes it only previews; with --yes it runs the whole change.
 * `linktwin links bulk-undo [edit-id]` takes it back for 24 hours.
 */

export const BULK_OPS: readonly BulkEditOp[] = [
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
];

/** <op>: one of BULK_OPS (pixels-add works as well as pixels_add). */
export function parseBulkOp(value: string): BulkEditOp {
  const op = value.trim().toLowerCase().replace(/-/g, "_");
  if (!(BULK_OPS as readonly string[]).includes(op)) throw new Error(`What to change is one of: ${BULK_OPS.join(", ")} (got "${value}")`);
  return op as BulkEditOp;
}

/** --clicklimit: a whole number of 0 or more; 0 or "" removes the limit. */
export function parseClickLimit(value: string): number | "" {
  const v = value.trim();
  if (v === "") return "";
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Error(`--clicklimit is a whole number (0 or "" removes the limit), got "${value}"`);
  return n;
}

/** --utm-mode: add or replace. */
export function parseUtmMode(value: string): "add" | "replace" {
  const v = value.trim().toLowerCase();
  if (v !== "add" && v !== "replace") throw new Error(`--utm-mode is add or replace, got "${value}"`);
  return v;
}

/** The op flags of `links bulk`, as commander gives them. */
export interface BulkFlags {
  url?: string;
  find?: string;
  replace?: string;
  matchCase?: boolean;
  utmMode?: "add" | "replace";
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  domain?: string;
  expiry?: string;
  clicklimit?: number | "";
  pixels?: number[];
  collection?: number;
  tags?: Array<string | number>;
}

/** Each op flag: its name on the command line and in the API. */
const FLAGS: Record<keyof BulkFlags, [string, keyof BulkEditChange]> = {
  url: ["--url", "url"],
  find: ["--find", "find"],
  replace: ["--replace", "replace"],
  matchCase: ["--match-case", "match_case"],
  utmMode: ["--utm-mode", "utm_mode"],
  utmSource: ["--utm-source", "utm_source"],
  utmMedium: ["--utm-medium", "utm_medium"],
  utmCampaign: ["--utm-campaign", "utm_campaign"],
  utmTerm: ["--utm-term", "utm_term"],
  utmContent: ["--utm-content", "utm_content"],
  domain: ["--domain", "domain"],
  expiry: ["--expiry", "expiry"],
  clicklimit: ["--clicklimit", "clicklimit"],
  pixels: ["--pixels", "pixels"],
  collection: ["--collection", "collection"],
  tags: ["--tags", "tags"],
};

/** The flags each op takes. */
const OP_FLAGS: Record<BulkEditOp, Array<keyof BulkFlags>> = {
  destination: ["url"],
  replace: ["find", "replace", "matchCase"],
  utm: ["utmMode", "utmSource", "utmMedium", "utmCampaign", "utmTerm", "utmContent"],
  domain: ["domain"],
  expiry: ["expiry"],
  clicklimit: ["clicklimit"],
  pixels_add: ["pixels"],
  pixels_remove: ["pixels"],
  collection_add: ["collection"],
  collection_remove: ["collection"],
  tags_add: ["tags"],
  tags_remove: ["tags"],
};

/**
 * The change of `links bulk <op>` from its flags: the op's flags under the API's names. A
 * flag of another op is refused (it would be ignored); a missing value is the server's to
 * name (the preview says what to add).
 */
export function bulkChange(op: BulkEditOp, flags: BulkFlags): BulkEditChange {
  const change: BulkEditChange = { op };
  const allowed = OP_FLAGS[op];
  for (const key of Object.keys(FLAGS) as Array<keyof BulkFlags>) {
    const value = flags[key];
    if (value === undefined) continue;
    const [flag, apiKey] = FLAGS[key];
    if (!allowed.includes(key)) {
      const owners = BULK_OPS.filter((o) => OP_FLAGS[o].includes(key));
      throw new Error(`${flag} is for ${owners.join(" or ")}, not ${op}.`);
    }
    (change as unknown as Record<string, unknown>)[apiKey] = value;
  }
  return change;
}

function printIssues(title: string, issues: BulkEditIssue[], total?: number): void {
  if (issues.length === 0) return;
  info("");
  info(bold(title));
  info(table(["ID", "Link", "Why"], issues.map((i) => [i.id, i.short, i.message])));
  if (total !== undefined && total > issues.length) info(dim(`The first ${issues.length} of ${total}.`));
}

function printPreview(d: BulkPreviewResponse["data"]): void {
  info(bold(`Bulk edit: ${d.label}`));
  info(
    keyValue([
      ["Selected", d.selected],
      ["Found", d.found],
      ["Will change", d.changing],
      ["Already like that", d.unchanged],
      ["Cannot change", d.problems],
    ]),
  );
  const samples = d.samples ?? [];
  if (samples.length > 0) {
    info("");
    info(table(["ID", "Link", "Before", "After"], samples.map((s) => [s.id, s.short, truncate(s.before, 48), truncate(s.after, 48)])));
  }
  printIssues("Cannot change", d.issues ?? [], d.problems);
}

function printResult(r: BulkEditResult): void {
  if (r.changed.length > 0) success(`Changed ${r.changed.length} link${r.changed.length === 1 ? "" : "s"}: ${r.label}.`);
  else info("No link changed.");
  info(keyValue([["Unchanged", r.unchanged.length], ["Failed", r.failed.length]]));
  printIssues("Failed", r.failed.slice(0, 20), r.failed.length);
  if (r.flagged) info(yellow(`! A security check stopped this address: ${r.flagged.url}${r.flagged.source ? ` (${r.flagged.source})` : ""}`));
  if (r.stopped) info(yellow(`! Stopped part way: ${r.stopped} ${r.skipped.length} link${r.skipped.length === 1 ? " was" : "s were"} not changed.`));
  if (r.edit_id && r.changed.length > 0) info(dim(`\nEdit ${r.edit_id}. Undo it within 24 hours: linktwin links bulk-undo ${r.edit_id}`));
}

export function registerLinksBulk(links: Command): void {
  example(
    links
      .command("bulk <op>")
      .description(
        `Change many links at once; without --yes it only previews. <op>: ${BULK_OPS.join(", ")}`,
      )
      .requiredOption("--ids <ids>", "The link IDs, comma-separated (at most 500)", parseIntList)
      .option("--url <url>", "destination: the new address")
      .option("--find <text>", "replace: the text to find in each address")
      .option("--replace <text>", 'replace: what it becomes ("" removes it)')
      .option("--match-case", "replace: capitals count")
      .option("--utm-mode <mode>", "utm: add (keep the ones there, default) or replace", parseUtmMode)
      .option("--utm-source <text>", "utm: utm_source")
      .option("--utm-medium <text>", "utm: utm_medium")
      .option("--utm-campaign <text>", "utm: utm_campaign")
      .option("--utm-term <text>", "utm: utm_term")
      .option("--utm-content <text>", "utm: utm_content")
      .option("--domain <domain>", "domain: one of your domains (linktwin domains list)")
      .option("--expiry <datetime>", 'expiry: "YYYY-MM-DD HH:MM" in your time zone ("" removes it)')
      .option("--clicklimit <n>", 'clicklimit: the most clicks (0 or "" removes the limit)', parseClickLimit)
      .option("--pixels <ids>", "pixels_add, pixels_remove: pixel IDs, comma-separated", parseIntList)
      .option("--collection <id>", "collection_add, collection_remove: the collection ID", parseIntOption)
      .option("--tags <names>", "tags_add, tags_remove: tag names or IDs, comma-separated (tags_add makes new names)", parseRefs)
      .option("-y, --yes", "Run the change (without it: only the preview)"),
    "linktwin links bulk destination --ids 12,14,15 --url https://example.com/new",
    "linktwin links bulk utm --ids 12,14 --utm-source newsletter --utm-campaign spring --yes",
    "linktwin links bulk tags_add --ids 12,14 --tags sale,summer --yes",
  ).action(async (opArg: string, flags: BulkFlags & { ids: number[]; yes?: boolean }, command: Command) => {
    const op = parseBulkOp(opArg);
    const { ids, yes, ...opFlags } = flags;
    if (ids.length === 0) throw new Error("--ids needs at least one link ID, e.g. --ids 12,14");
    const change = bulkChange(op, opFlags);
    const client = clientFrom(command);

    if (!yes) {
      const res = await client.links.bulkPreview(ids, change);
      return output(res, (r: typeof res) => {
        printPreview(r.data);
        info("");
        if (r.data.changing > 0) info(`Nothing changed yet. Run it again with --yes to change ${r.data.changing === 1 ? "this link" : `these ${r.data.changing} links`}.`);
        else info(dim("None of these links would change."));
      });
    }

    // Each step can take a while (a new destination reads every page again): say how far it is.
    const progress = (done: number, total: number): void => {
      if (process.stderr.isTTY && total > done) process.stderr.write(dim(`Changed ${done} of ${total}...\n`));
    };
    const res = await client.links.bulkEdit(ids, change, { onChunk: ({ done, total }) => progress(done, total) });
    if (res.stopped || res.failed.length > 0) process.exitCode = 1;
    if (isJsonMode()) return printJson(res);
    if (res.preview.changing === 0 && res.changed.length === 0 && res.failed.length === 0) {
      printPreview(res.preview);
      info("");
      return info(dim("None of these links would change: nothing was sent."));
    }
    printResult(res);
  });

  example(
    links
      .command("bulk-undo [edit-id]")
      .description("Take back a bulk edit within 24 hours (default: the last one); links edited since keep their newer values"),
    "linktwin links bulk-undo",
    "linktwin links bulk-undo 31",
  ).action(async (editId: string | undefined, _flags: unknown, command: Command) => {
    const id = editId === undefined ? undefined : parseIntOption(editId);
    const client = clientFrom(command);
    const res = await client.links.bulkUndoAll(id);
    if (!res.done && res.remaining > 0) process.exitCode = 1;
    output(res, (r: typeof res) => {
      const back = `${r.restored} link${r.restored === 1 ? "" : "s"} put back`;
      if (r.done || r.remaining <= 0) success(`${r.message || "Undone."} ${back}.`);
      else info(`${back} so far.`);
      if (r.kept > 0) info(`${r.kept} link${r.kept === 1 ? " was" : "s were"} edited since and kept the newer values.`);
      printIssues("Not put back", r.issues);
      if (!r.done && r.remaining > 0) info(yellow(`! ${r.remaining} link${r.remaining === 1 ? " is" : "s are"} left: run it again.`));
    });
  });
}
