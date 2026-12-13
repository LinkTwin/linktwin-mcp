#!/usr/bin/env node
import { Command } from "commander";
import { VERSION } from "./client.js";
import { setJsonMode, printError } from "./output.js";
import { registerAuth } from "./commands/auth.js";
import { registerLinks } from "./commands/links.js";
import { registerStats } from "./commands/stats.js";
import { registerCollections } from "./commands/collections.js";
import { registerDomains } from "./commands/domains.js";
import { registerPixels } from "./commands/pixels.js";
import { registerQr } from "./commands/qr.js";
import { registerTags } from "./commands/tags.js";
import { registerWebhooks } from "./commands/webhooks.js";
import edition from "./edition.js";

const program = new Command();

program
  .name("linktwin")
  .description("LinkTwin CLI: create, edit and manage short links, deep links, tags, QR codes, webhooks and analytics.")
  .version(VERSION)
  .option("--api-key <key>", "API key (overrides config and env)")
  .option("--base-url <url>", "Site base URL (overrides config and env)")
  .option("--json", "Output raw JSON instead of formatted text")
  .showHelpAfterError("(add --help for usage)");

// Apply --json before any command action runs.
program.hook("preAction", (thisCommand) => {
  setJsonMode(Boolean(thisCommand.opts().json));
});

registerAuth(program);
registerLinks(program);
registerStats(program);
registerCollections(program);
registerDomains(program);
registerPixels(program);
registerQr(program);
registerTags(program);
registerWebhooks(program);
edition.register(program);

async function main(): Promise<void> {
  try {
    await program.parseAsync(edition.argv(process.argv));
  } catch (err) {
    process.exitCode = printError(err);
  }
}

void main();
