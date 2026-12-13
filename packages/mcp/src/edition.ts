/*
 * Edition seam of @linktwin/mcp: an extension point for the tools and createServer()
 * options a build adds. This build lists the link tools: the 34 core tools plus bulk edit,
 * link tags and webhooks (46 in all).
 */

import { registerCoreTools } from "./core-tools.js";
import { registerLinkTools } from "./links-tools.js";
import type { Edition } from "./server.js";
import { ACCOUNT_LINE, LINK_INSTRUCTIONS } from "./tool-helpers.js";

/** Which edition this build is. */
export const EDITION = "public";

/** The options of createServer() this file adds: none. */
export interface EditionOptions {}

const edition: Edition<EditionOptions> = {
  plan() {
    return {
      instructions: `${LINK_INSTRUCTIONS}${ACCOUNT_LINE}`,
      register(server, client) {
        registerCoreTools(server, client);
        registerLinkTools(server, client);
      },
    };
  },

  async startOptions() {
    return {};
  },
};

export default edition;
