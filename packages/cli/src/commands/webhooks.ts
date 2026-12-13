import type { Command } from "commander";
import type { CreateWebhookInput, Webhook } from "@linktwin/client";
import { clientFrom, commaList, parseIntList, parseWholeId } from "../client.js";
import { bold, dim, info, keyValue, output, red, success, table, truncate, yellow } from "../output.js";
import { example, requireYes } from "./common.js";

/*
 * `linktwin webhooks`: LinkTwin POSTs each event (a new link, a click and more) to your
 * server, signed with a secret. API keys stay in the dashboard (Tools > Webhooks).
 */

/** --events: event names, comma-separated (at least one). */
export function parseEvents(value: string): string[] {
  const events = commaList(value);
  if (events.length === 0) throw new Error("--events needs at least one event, e.g. --events link.created,link.clicked (linktwin webhooks events)");
  return events;
}

/** "active", or "disabled: <why>". */
function statusLabel(w: Webhook): string {
  return w.status === "active" ? "active" : `${w.status}${w.disabled_reason ? `: ${w.disabled_reason}` : ""}`;
}

/** "200 at 2026-11-12T10:00:00+00:00" or "never". */
function lastDelivery(w: Webhook): string {
  if (!w.last_delivery_at) return "never";
  return `${w.last_status ?? "no answer"} at ${w.last_delivery_at}`;
}

export function registerWebhooks(program: Command): void {
  const hooks = program.command("webhooks").description("Webhooks: send each new link, click and more to your server");

  example(hooks.command("list").description("List your webhooks"), "linktwin webhooks list").action(async (_flags: unknown, command: Command) => {
    const client = clientFrom(command);
    const res = await client.webhooks.list();
    output(res, (r: typeof res) => {
      const rows = r.data.webhooks ?? [];
      if (rows.length === 0) info(dim("No webhooks yet. Add one: linktwin webhooks create --url <url> --events <list>"));
      else {
        info(
          table(
            ["ID", "Name", "URL", "Events", "Status", "Last delivery"],
            rows.map((w) => [w.id, truncate(w.name, 20), truncate(w.url, 40), truncate((w.events ?? []).join(", "), 32), statusLabel(w), lastDelivery(w)]),
          ),
        );
      }
      info(dim(`\n${r.data.result ?? rows.length} of at most ${r.data.limit}`));
    });
  });

  example(
    hooks
      .command("create")
      .description("Create a webhook; the answer shows its signing secret once")
      .requiredOption("--url <url>", "The address that gets the events (https)")
      .requiredOption("--events <list>", "Event names, comma-separated (linktwin webhooks events)", parseEvents)
      .option("--name <name>", "A name to tell it apart")
      .option("--links <ids>", "link.created and link.clicked: only these link IDs, comma-separated", parseIntList)
      .option("--collections <ids>", "link.created and link.clicked: only links in these collection IDs", parseIntList),
    "linktwin webhooks create --url https://example.com/hooks/linktwin --events link.created,link.clicked --name Zap",
  ).action(
    async (flags: { url: string; events: string[]; name?: string; links?: number[]; collections?: number[] }, command: Command) => {
      const body: CreateWebhookInput = { url: flags.url, events: flags.events };
      if (flags.name !== undefined) body.name = flags.name;
      if (flags.links !== undefined || flags.collections !== undefined) {
        body.filters = { ...(flags.links !== undefined ? { link_ids: flags.links } : {}), ...(flags.collections !== undefined ? { collection_ids: flags.collections } : {}) };
      }
      const client = clientFrom(command);
      const res = await client.webhooks.create(body);
      output(res, (r: typeof res) => {
        const w = r.data;
        success(`Created webhook ${w.id}.`);
        info(keyValue([["ID", w.id], ["Name", w.name || null], ["URL", w.url], ["Events", (w.events ?? []).join(", ")], ["Signing secret", bold(w.secret)]]));
        info(yellow("! Keep the signing secret now: it is not shown again. It signs every delivery (see the API docs)."));
        info(dim(`Send a test event: linktwin webhooks test ${w.id}`));
      });
    },
  );

  example(
    hooks
      .command("delete")
      .argument("<id>", "Webhook ID", parseWholeId)
      .description("Delete a webhook: its address gets no more events (needs --yes)")
      .option("-y, --yes", "Confirm: the webhook is deleted for good"),
    "linktwin webhooks delete 7 --yes",
  ).action(async (id: string, flags: { yes?: boolean }, command: Command) => {
    requireYes(flags.yes, `This deletes webhook ${id}: its address gets no more events. Run it again with --yes to delete it.`);
    const client = clientFrom(command);
    const res = await client.webhooks.delete(id);
    output(res, (r: typeof res) => success(r.message));
  });

  example(
    hooks
      .command("test")
      .argument("<id>", "Webhook ID", parseWholeId)
      .description("Send a test event to a webhook's address now"),
    "linktwin webhooks test 7",
  ).action(async (id: string, _flags: unknown, command: Command) => {
    const client = clientFrom(command);
    const res = await client.webhooks.test(id);
    if (!res.data.delivered) process.exitCode = 1;
    output(res, (r: typeof res) => {
      if (r.data.delivered) success(`Delivered: ${r.message}`);
      else process.stderr.write(`${red("✗")} Not delivered: ${r.message}\n`);
      info(keyValue([["HTTP status", r.data.status || "no answer"], ["Took", `${r.data.duration_ms} ms`]]));
    });
  });

  example(hooks.command("events").description("Every event a webhook can take"), "linktwin webhooks events").action(
    async (_flags: unknown, command: Command) => {
      const client = clientFrom(command);
      const res = await client.webhooks.events();
      output(res, (r: typeof res) => {
        const rows = r.data.events ?? [];
        if (rows.length === 0) return info(dim("No events."));
        info(table(["Event", "Name", "Description"], rows.map((e) => [e.event, e.name, truncate(e.description, 60)])));
        info(dim("\nWhat each one sends: linktwin webhooks events --json"));
      });
    },
  );
}
