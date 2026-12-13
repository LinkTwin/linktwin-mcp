import type { Command } from "commander";
import { clientFrom, parseLinkRef, parseRefs } from "../client.js";
import { bold, dim, info, keyValue, output } from "../output.js";

export function registerStats(program: Command): void {
  const stats = program.command("stats").description("Read click analytics");

  stats
    .command("link")
    .argument("<id>", "Link ID or short URL", parseLinkRef)
    .description("Analytics for a single link (id or short URL)")
    .option("--timezone <tz>", "Timezone for dates")
    .action(async (id: string, flags: { timezone?: string }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.stats.link(id, flags.timezone);
      output(res, (r: typeof res) => info(JSON.stringify(r.data, null, 2)));
    });

  stats
    .command("dashboard")
    .description("Aggregated account KPIs and click trend")
    .option("-p, --period <period>", "1d | 1w | 1m | 1y | max", "1m")
    .option("--timezone <tz>", "Timezone for dates")
    .action(async (flags: { period?: string; timezone?: string }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.stats.dashboard({ period: flags.period, timezone: flags.timezone });
      output(res, (r: typeof res) => {
        const d = r.data as Record<string, unknown>;
        info(bold("Dashboard"));
        info(
          keyValue([
            ["Total clicks", String(d.totalClicks ?? "-")],
            ["Unique clicks", String(d.totalUniqueClicks ?? "-")],
            ["Top country", String(d.topCountry ?? "-")],
            ["Top referrer", String(d.topReferrer ?? "-")],
            ["Total links", String(d.totalLinks ?? "-")],
            ["Growth %", String(d.performanceGrowth ?? "-")],
          ]),
        );
      });
    });

  stats
    .command("detailed")
    .description("Detailed account analytics with breakdowns")
    .option("-r, --range <range>", "1d | 7d | 30d | max | custom", "30d")
    .option("--start <date>", "Start date (custom range)")
    .option("--end <date>", "End date (custom range)")
    .option("--collections <list>", "Filter by collection IDs or names", parseRefs)
    .option("--timezone <tz>", "Timezone for dates")
    .action(
      async (
        flags: { range?: string; start?: string; end?: string; collections?: Array<number | string>; timezone?: string },
        command: Command,
      ) => {
        const client = clientFrom(command);
        const res = await client.stats.detailed({
          date_range: flags.range,
          start_date: flags.start,
          end_date: flags.end,
          collections: flags.collections,
          timezone: flags.timezone,
        });
        output(res, (r: typeof res) => info(JSON.stringify(r.data, null, 2)));
      },
    );

  stats
    .command("trend")
    .description("Hourly/daily click distribution (day trend)")
    .option("-p, --period <period>", "1d | 1w | 1m | 1y | max", "1m")
    .option("--timezone <tz>", "Timezone for dates")
    .action(async (flags: { period?: string; timezone?: string }, command: Command) => {
      const client = clientFrom(command);
      const res = await client.stats.dayTrend({ period: flags.period, timezone: flags.timezone });
      output(res, (r: typeof res) => info(JSON.stringify(r.data, null, 2)));
    });

  // Tiny visual cue that this group has no default action.
  stats.action(() => info(dim("Use a subcommand: link | dashboard | detailed | trend")));
}
