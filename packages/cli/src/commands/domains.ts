import type { Command } from "commander";
import { clientFrom, parseIntOption, parseWholeId } from "../client.js";
import { cyan, dim, info, output, success, table, truncate } from "../output.js";

export function registerDomains(program: Command): void {
  const domains = program.command("domains").description("Manage branded domains");

  domains
    .command("list")
    .description("List all available domains (standard + branded)")
    .option("-l, --limit <n>", "Results per page", parseIntOption)
    .option("--page <n>", "Page number", parseIntOption)
    .action(async (flags: { limit?: number; page?: number }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.domains.list(flags);
      output(res, (r: typeof res) => {
        const rows = r.data.domains ?? [];
        if (rows.length === 0) return info(dim("No domains found."));
        info(
          table(
            ["ID", "Domain", "Type", "Root redirect"],
            rows.map((d) => [String(d.id), d.domain, d.isStandard ? "standard" : "branded", truncate(d.redirectroot, 30)]),
          ),
        );
      });
    });

  domains
    .command("add <domain>")
    .description("Add a branded domain (include http:// or https://)")
    .option("--redirect-root <url>", "Root redirect")
    .option("--redirect-404 <url>", "Custom 404 redirect")
    .action(
      async (domain: string, flags: { redirectRoot?: string; redirect404?: string }, command: Command) => {
        const client = clientFrom(command);
        const res = await client.domains.create({
          domain,
          redirectroot: flags.redirectRoot,
          redirect404: flags.redirect404,
        });
        output(res, (r: typeof res) => success(`Added domain ${cyan(domain)} (id ${r.id}).`));
      },
    );

  domains
    .command("update")
    .argument("<id>", "Domain ID", parseWholeId)
    .description("Update a branded domain")
    .option("--redirect-root <url>", "Root redirect")
    .option("--redirect-404 <url>", "Custom 404 redirect")
    .action(async (id: string, flags: { redirectRoot?: string; redirect404?: string }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.domains.update(id, {
        redirectroot: flags.redirectRoot,
        redirect404: flags.redirect404,
      });
      output(res, (r: typeof res) => success(r.message));
    });

  domains
    .command("delete")
    .argument("<id>", "Domain ID", parseWholeId)
    .description("Delete a branded domain")
    .option("-y, --yes", "Skip confirmation")
    .action(async (id: string, flags: { yes?: boolean }, command: Command) => {
      if (!flags.yes) throw new Error(`Refusing to delete domain "${id}" without --yes.`);
      const client = clientFrom(command);
      const res = await client.domains.delete(id);
      output(res, (r: typeof res) => success(r.message));
    });
}
