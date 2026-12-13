/*
 * Edition seam of @linktwin/cli: an extension point for the command groups a build adds.
 * This build adds none.
 */

import type { Command } from "commander";

const edition = {
  /** Add this file's command groups: none. */
  register(_program: Command): void {},

  /** The arguments to parse, unchanged. */
  argv(argv: string[]): string[] {
    return argv;
  },
};

export default edition;
