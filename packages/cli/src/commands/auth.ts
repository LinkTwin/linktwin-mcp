import { createInterface } from "node:readline/promises";
import type { Command } from "commander";
import { newClient } from "../client.js";
import { clearConfig, DEFAULT_BASE_URL, loadConfig, resolveCredentials, saveConfig } from "../config.js";
import { bold, cyan, dim, info, keyValue, output, success } from "../output.js";

async function prompt(question: string, { mask = false } = {}): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (!mask) return (await rl.question(question)).trim();
    // Best-effort masked input for the API key.
    const stdout = process.stdout;
    const onData = (): void => {
      const line = (rl as unknown as { line: string }).line ?? "";
      stdout.write(`\r${question}${"*".repeat(line.length)} `);
    };
    process.stdin.on("data", onData);
    const answer = (await rl.question(question)).trim();
    process.stdin.off("data", onData);
    stdout.write("\n");
    return answer;
  } finally {
    rl.close();
  }
}

export function registerAuth(program: Command): void {
  program
    .command("login")
    .description("Save your LinkTwin API key and base URL")
    .option("-k, --key <key>", "API key (otherwise you will be prompted)")
    .option("-u, --url <url>", "Site base URL (e.g. https://linktw.in)")
    .option("--no-verify", "Skip verifying the key against the API")
    .action(async (options: { key?: string; url?: string; verify?: boolean }) => {
      const apiKey = options.key ?? (await prompt("API key: ", { mask: true }));
      if (!apiKey) throw new Error("An API key is required.");
      const promptedUrl = options.url ?? (await prompt(`Base URL [${DEFAULT_BASE_URL}]: `));
      const baseUrl = promptedUrl || DEFAULT_BASE_URL;

      if (options.verify !== false) {
        const client = newClient(apiKey, baseUrl);
        const account = await client.account.get();
        info(`${dim("Verified as")} ${cyan(String(account.data.email))} ${dim(`(${account.data.current_plan})`)}`);
      }

      saveConfig({ apiKey, baseUrl });
      success(`Saved credentials for ${cyan(baseUrl)}.`);
    });

  program
    .command("logout")
    .description("Remove saved credentials")
    .action(() => {
      success(clearConfig() ? "Logged out: saved credentials removed." : "No saved credentials to remove.");
    });

  program
    .command("whoami")
    .description("Show the current account, plan and usage")
    .action(async (_options: unknown, command: Command) => {
      const opts = command.optsWithGlobals() as { apiKey?: string; baseUrl?: string };
      const { apiKey, baseUrl } = resolveCredentials({ apiKey: opts.apiKey, baseUrl: opts.baseUrl });
      const client = newClient(apiKey, baseUrl);
      const account = await client.account.get();
      output(account, (res: typeof account) => {
        const d = res.data;
        const usage = d.usage as { links?: number; clicks?: number };
        info(bold("Account"));
        info(
          keyValue([
            ["Email", d.email],
            ["Plan", d.current_plan],
            ["User ID", d.user_id],
            ["Links used", usage?.links ?? "-"],
            ["Clicks", usage?.clicks ?? "-"],
            ["Base URL", baseUrl],
          ]),
        );
      });
    });

  program
    .command("config")
    .description("Show where credentials are read from")
    .action(() => {
      const cfg = loadConfig();
      info(
        keyValue([
          ["Config file key", cfg.apiKey ? "set" : "not set"],
          ["Config file baseUrl", cfg.baseUrl ?? "-"],
          ["Env LINKTWIN_API_KEY", process.env.LINKTWIN_API_KEY ? "set" : "not set"],
          ["Env LINKTWIN_BASE_URL", process.env.LINKTWIN_BASE_URL ?? "-"],
        ]),
      );
    });
}
