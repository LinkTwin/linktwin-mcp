import type { Command } from "commander";
import { clientFrom, parseIntOption, parseWholeId } from "../client.js";
import { cyan, dim, info, output, success, table } from "../output.js";

export function registerQr(program: Command): void {
  const qr = program.command("qr").description("Manage QR codes");

  qr
    .command("list")
    .description("List QR codes")
    .option("-l, --limit <n>", "Results per page", parseIntOption)
    .option("--page <n>", "Page number", parseIntOption)
    .action(async (flags: { limit?: number; page?: number }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.qr.list(flags);
      output(res, (r: typeof res) => {
        const rows = r.data.qrs ?? [];
        if (rows.length === 0) return info(dim("No QR codes found."));
        info(
          table(
            ["ID", "Name", "Scans", "Link", "Created"],
            rows.map((q) => [q.id, q.name, q.scans, q.link, q.date]),
          ),
        );
      });
    });

  qr
    .command("get")
    .argument("<id>", "QR code ID", parseWholeId)
    .description("Show a QR code and its scan analytics")
    .action(async (id: string, _flags: unknown, command: Command) => {
      const client = clientFrom(command);
      const res = await client.qr.get(id);
      output(res, (r: typeof res) => info(JSON.stringify(r, null, 2)));
    });

  qr
    .command("create")
    .description("Create a QR code")
    .requiredOption("-t, --type <type>", "text | vcard | link | email | phone | sms | wifi")
    .requiredOption("-d, --data <data>", "Data to embed (string)")
    .option("--background <rgb>", 'e.g. "rgb(255,255,255)"')
    .option("--foreground <rgb>", 'e.g. "rgb(0,0,0)"')
    .option("--logo <url>", "Logo URL (png or jpg)")
    .action(
      async (
        flags: { type: string; data: string; background?: string; foreground?: string; logo?: string },
        command: Command,
      ) => {
        const client = clientFrom(command);
        const res = await client.qr.create({
          type: flags.type,
          data: flags.data,
          background: flags.background,
          foreground: flags.foreground,
          logo: flags.logo,
        });
        output(res, (r: typeof res) => success(`Created QR code ${cyan(r.link)} (id ${r.id}).`));
      },
    );

  qr
    .command("update")
    .argument("<id>", "QR code ID", parseWholeId)
    .description("Update a QR code")
    .requiredOption("-d, --data <data>", "Data to embed (string)")
    .option("--background <rgb>", "Background color")
    .option("--foreground <rgb>", "Foreground color")
    .option("--logo <url>", "Logo URL")
    .action(
      async (
        id: string,
        flags: { data: string; background?: string; foreground?: string; logo?: string },
        command: Command,
      ) => {
        const client = clientFrom(command);
        const res = await client.qr.update(id, {
          data: flags.data,
          background: flags.background,
          foreground: flags.foreground,
          logo: flags.logo,
        });
        output(res, (r: typeof res) => success(r.message));
      },
    );

  qr
    .command("delete")
    .argument("<id>", "QR code ID", parseWholeId)
    .description("Delete a QR code")
    .option("-y, --yes", "Skip confirmation")
    .action(async (id: string, flags: { yes?: boolean }, command: Command) => {
      if (!flags.yes) throw new Error(`Refusing to delete QR code "${id}" without --yes.`);
      const client = clientFrom(command);
      const res = await client.qr.delete(id);
      output(res, (r: typeof res) => success(r.message));
    });
}
