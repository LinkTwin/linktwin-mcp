import type { Command } from "commander";
import type { LinkTag } from "@linktwin/client";
import { clientFrom, parseWholeId } from "../client.js";
import { dim, info, keyValue, output, success, table } from "../output.js";
import { example, requireYes } from "./common.js";

/* `linktwin tags`: link tags, the labels on links (links create/update --tags, links list --tags). */

function printTag(tag: LinkTag): void {
  info(keyValue([["ID", tag.id], ["Name", tag.name], ["Color", tag.color]]));
}

export function registerTags(program: Command): void {
  const tags = program.command("tags").description("Manage link tags (labels on links)");

  example(tags.command("list").description("List your link tags and how many links carry each"), "linktwin tags list").action(
    async (_flags: unknown, command: Command) => {
      const client = clientFrom(command);
      const res = await client.tags.list();
      output(res, (r: typeof res) => {
        const rows = r.data.tags ?? [];
        if (rows.length === 0) info(dim("No tags yet. Add one: linktwin tags create <name>, or links create --tags <names>"));
        else info(table(["ID", "Name", "Color", "Links"], rows.map((t) => [t.id, t.name, t.color, t.links ?? ""])));
        if ((r.data.colors ?? []).length > 0) info(dim(`\nColors: ${r.data.colors.join(" ")}`));
      });
    },
  );

  example(
    tags
      .command("create <name>")
      .description("Create a link tag (a name that is a tag already gives that tag)")
      .option("--color <hex>", "A hex color, e.g. #2563eb (default: one from its name)"),
    'linktwin tags create summer --color "#16a34a"',
  ).action(async (name: string, flags: { color?: string }, command: Command) => {
    const client = clientFrom(command);
    const res = await client.tags.create({ name, ...(flags.color !== undefined ? { color: flags.color } : {}) });
    output(res, (r: typeof res) => {
      success(r.message);
      printTag(r.data.tag);
    });
  });

  example(
    tags
      .command("update")
      .argument("<id>", "Tag ID", parseWholeId)
      .description("Rename a link tag or change its color")
      .option("--name <name>", "The new name")
      .option("--color <hex>", "A hex color, e.g. #2563eb"),
    'linktwin tags update 4 --name autumn --color "#ea580c"',
  ).action(async (id: string, flags: { name?: string; color?: string }, command: Command) => {
    if (flags.name === undefined && flags.color === undefined) throw new Error("Add --name or --color (or both).");
    const client = clientFrom(command);
    const res = await client.tags.update(id, { ...(flags.name !== undefined ? { name: flags.name } : {}), ...(flags.color !== undefined ? { color: flags.color } : {}) });
    output(res, (r: typeof res) => {
      success(r.message);
      printTag(r.data.tag);
    });
  });

  example(
    tags
      .command("delete")
      .argument("<id>", "Tag ID", parseWholeId)
      .description("Delete a link tag: it comes off every link (the links stay; needs --yes)")
      .option("-y, --yes", "Confirm: the tag is deleted for good"),
    "linktwin tags delete 4 --yes",
  ).action(async (id: string, flags: { yes?: boolean }, command: Command) => {
    requireYes(flags.yes, `This deletes tag ${id}: it comes off every link that carries it. Run it again with --yes to delete it.`);
    const client = clientFrom(command);
    const res = await client.tags.delete(id);
    output(res, (r: typeof res) => success(r.message));
  });
}
