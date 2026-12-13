import type { Command } from "commander";
import type { CreateCollectionInput, UpdateCollectionInput } from "@linktwin/client";
import { clientFrom, parseIntList, parseIntOption, parseWholeId } from "../client.js";
import { cyan, dim, info, output, success, table, truncate } from "../output.js";

export function registerCollections(program: Command): void {
  const col = program.command("collections").description("Manage link collections");

  col
    .command("list")
    .description("List collections")
    .option("-l, --limit <n>", "Results per page", parseIntOption)
    .option("--page <n>", "Page number", parseIntOption)
    .action(async (flags: { limit?: number; page?: number }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.collections.list(flags);
      output(res, (r: typeof res) => {
        const rows = r.data.collections ?? [];
        if (rows.length === 0) return info(dim("No collections found."));
        info(
          table(
            ["ID", "Name", "Public", "Clicks", "Description"],
            rows.map((c) => [c.id, c.name, c.public ? "yes" : "no", c.clicks ?? "-", truncate(c.description, 32)]),
          ),
        );
      });
    });

  col
    .command("get")
    .argument("<id>", "Collection ID", parseWholeId)
    .description("List items inside a collection")
    .option("-l, --limit <n>", "Results per page", parseIntOption)
    .option("--page <n>", "Page number", parseIntOption)
    .action(async (id: string, flags: { limit?: number; page?: number }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.collections.get(id, flags);
      output(res, (r: typeof res) => {
        const items = (r.data.items ?? []) as Array<Record<string, unknown>>;
        if (items.length === 0) return info(dim("Collection is empty."));
        info(
          table(
            ["Type", "ID", "Title", "Link"],
            items.map((i) => [String(i.type), String(i.id), truncate(String(i.title ?? ""), 30), String(i.link ?? "")]),
          ),
        );
      });
    });

  col
    .command("create <name>")
    .description("Create a collection")
    .option("--description <text>", "Description")
    .option("--color <hex>", "Badge color (HEX)")
    .option("--slug <slug>", "Rotator slug")
    .option("--public", "Make the collection public")
    .option("--starred", "Star the collection")
    .action(
      async (
        name: string,
        flags: { description?: string; color?: string; slug?: string; public?: boolean; starred?: boolean },
        command: Command,
      ) => {
        const client = clientFrom(command);
        const body: CreateCollectionInput = {
          name,
          description: flags.description,
          color: flags.color,
          slug: flags.slug,
          public: flags.public,
          starred: flags.starred,
        };
        const res = await client.collections.create(body);
        output(res, (r: typeof res) => success(`Created collection ${cyan(name)} (id ${r.id}).`));
      },
    );

  col
    .command("update")
    .argument("<id>", "Collection ID", parseWholeId)
    .description("Update a collection")
    .option("--name <name>", "New name")
    .option("--description <text>", "Description")
    .option("--color <hex>", "Badge color (HEX)")
    .option("--public <bool>", "true or false")
    .option("--starred <bool>", "true or false")
    .action(
      async (
        id: string,
        flags: { name?: string; description?: string; color?: string; public?: string; starred?: string },
        command: Command,
      ) => {
        const client = clientFrom(command);
        const body: UpdateCollectionInput = {
          name: flags.name,
          description: flags.description,
          color: flags.color,
          public: flags.public === undefined ? undefined : flags.public === "true",
          starred: flags.starred === undefined ? undefined : flags.starred === "true",
        };
        const res = await client.collections.update(id, body);
        output(res, (r: typeof res) => success(r.message));
      },
    );

  col
    .command("assign")
    .argument("<collectionId>", "Collection ID", parseWholeId)
    .argument("<linkIds>", "Link IDs, comma-separated")
    .description("Add/remove links in a collection (comma-separated link IDs)")
    .option("--remove", "Remove the links instead of adding them")
    .action(async (collectionId: string, linkIds: string, flags: { remove?: boolean }, command: Command) => {
      const client = clientFrom(command);
      const ids = parseIntList(linkIds);
      const res = await client.collections.assignLinks(collectionId, flags.remove ? { remove: ids } : { add: ids });
      output(res, (r: typeof res) =>
        success(`Added ${r.added?.length ?? 0}, removed ${r.removed?.length ?? 0} link(s).`),
      );
    });

  col
    .command("delete")
    .argument("<id>", "Collection ID", parseWholeId)
    .description("Delete a collection (items are unassigned, not deleted)")
    .option("-y, --yes", "Skip confirmation")
    .action(async (id: string, flags: { yes?: boolean }, command: Command) => {
      if (!flags.yes) throw new Error(`Refusing to delete collection "${id}" without --yes.`);
      const client = clientFrom(command);
      const res = await client.collections.delete(id);
      output(res, (r: typeof res) => success(r.message));
    });
}
