import type { Command } from "commander";
import { clientFrom, parseIntList, parseIntOption, parseWholeId } from "../client.js";
import { cyan, dim, info, output, success, table } from "../output.js";

export function registerPixels(program: Command): void {
  const pixels = program.command("pixels").description("Manage retargeting pixels");

  pixels
    .command("list")
    .description("List retargeting pixels")
    .option("-l, --limit <n>", "Results per page", parseIntOption)
    .option("--page <n>", "Page number", parseIntOption)
    .action(async (flags: { limit?: number; page?: number }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.pixels.list(flags);
      output(res, (r: typeof res) => {
        const rows = r.data.pixels ?? [];
        if (rows.length === 0) return info(dim("No pixels found."));
        info(
          table(
            ["ID", "Type", "Name", "Tag", "Event"],
            rows.map((p) => [p.id, p.type, p.name, p.tag, p.event ?? "-"]),
          ),
        );
      });
    });

  pixels
    .command("get")
    .argument("<id>", "Pixel ID", parseWholeId)
    .description("Show a pixel and its assigned links")
    .option("-l, --limit <n>", "Results per page", parseIntOption)
    .option("--page <n>", "Page number", parseIntOption)
    .action(async (id: string, flags: { limit?: number; page?: number }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.pixels.get(id, flags);
      output(res, (r: typeof res) => info(JSON.stringify(r.data, null, 2)));
    });

  pixels
    .command("create")
    .description("Create a retargeting pixel")
    .requiredOption("-t, --type <type>", "Pixel type, e.g. fbpixel, gtmpixel")
    .requiredOption("-n, --name <name>", "Pixel name")
    .requiredOption("--tag <tag>", "Pixel tag/id")
    .option("--event <event>", "(Facebook only) extra standard event, e.g. Lead, Purchase")
    .action(
      async (flags: { type: string; name: string; tag: string; event?: string }, command: Command) => {
        const client = clientFrom(command);
        const res = await client.pixels.create({ type: flags.type, name: flags.name, tag: flags.tag, event: flags.event });
        output(res, (r: typeof res) => success(`Created pixel ${cyan(flags.name)} (id ${r.id}).`));
      },
    );

  pixels
    .command("update")
    .argument("<id>", "Pixel ID", parseWholeId)
    .description("Update a pixel")
    .requiredOption("--tag <tag>", "Pixel tag/id")
    .option("-n, --name <name>", "Pixel name")
    .option("--event <event>", "Facebook standard event")
    .action(async (id: string, flags: { tag: string; name?: string; event?: string }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.pixels.update(id, { tag: flags.tag, name: flags.name, event: flags.event });
      output(res, (r: typeof res) => success(r.message));
    });

  pixels
    .command("assign")
    .argument("<pixelId>", "Pixel ID", parseWholeId)
    .argument("<linkIds>", "Link IDs, comma-separated")
    .description("Add/remove a pixel on links (comma-separated link IDs)")
    .option("--remove", "Remove the pixel instead of adding it")
    .action(async (pixelId: string, linkIds: string, flags: { remove?: boolean }, command: Command) => {
      const client = clientFrom(command);
      const ids = parseIntList(linkIds);
      const res = await client.pixels.assignLinks(pixelId, flags.remove ? { remove: ids } : { add: ids });
      output(res, (r: typeof res) => success(`Added ${r.added?.length ?? 0}, removed ${r.removed?.length ?? 0} link(s).`));
    });

  pixels
    .command("delete")
    .argument("<id>", "Pixel ID", parseWholeId)
    .description("Delete a pixel")
    .option("-y, --yes", "Skip confirmation")
    .action(async (id: string, flags: { yes?: boolean }, command: Command) => {
      if (!flags.yes) throw new Error(`Refusing to delete pixel "${id}" without --yes.`);
      const client = clientFrom(command);
      const res = await client.pixels.delete(id);
      output(res, (r: typeof res) => success(r.message));
    });
}
