#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import edition from "./edition.js";
import { createServer } from "./server.js";

/**
 * Entry point for the LinkTwin MCP server.
 *
 * Communicates over stdio (JSON-RPC), so nothing may be written to stdout
 * except protocol messages: all diagnostics go to stderr.
 *
 * Configuration via environment:
 *   LINKTWIN_API_KEY   the Bearer key from /user/settings. Without it the server still
 *                      starts and lists its tools; each tool call then says how to set it.
 *   LINKTWIN_BASE_URL  (optional) site root, default https://linktw.in
 * edition.ts (an extension point) can read more settings in startOptions().
 */
async function main(): Promise<void> {
  const server = createServer(await edition.startOptions());
  const transport = new StdioServerTransport();
  await server.connect(transport);
  if (!(process.env.LINKTWIN_API_KEY ?? "").trim()) {
    process.stderr.write(
      "LinkTwin MCP server: LINKTWIN_API_KEY is not set. The tools are listed; each call answers with how to set it.\n",
    );
  }
  process.stderr.write("LinkTwin MCP server running on stdio.\n");
}

main().catch((err) => {
  process.stderr.write(
    `LinkTwin MCP server crashed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`,
  );
  process.exit(1);
});
