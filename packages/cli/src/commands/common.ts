import type { Command } from "commander";

/* Small helpers every command group shares (no request). */

/** One example under a command's help ("Example:" and the command line). */
export function example(command: Command, ...lines: string[]): Command {
  return command.addHelpText("after", `\nExample${lines.length > 1 ? "s" : ""}:\n${lines.map((l) => `  $ ${l}`).join("\n")}\n`);
}

/** Refuses (throws, nothing sent) unless --yes was given; the message says what it would do. */
export function requireYes(yes: boolean | undefined, message: string): void {
  if (!yes) throw new Error(message);
}
