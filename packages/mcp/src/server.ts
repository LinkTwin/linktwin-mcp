import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ListToolsRequestSchema, type ListToolsResult } from "@modelcontextprotocol/sdk/types.js";
import { LinkTwinClient } from "@linktwin/client";
import edition, { type EditionOptions } from "./edition.js";
import { portableSchema } from "./tool-helpers.js";
import { VERSION } from "./version.js";

/** Reduce a client-supplied name to a short ASCII token that is safe in a header. */
const headerToken = (value: string): string => value.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 40) || "unknown";

/**
 * Tag every API call so LinkTwin's analytics can count MCP usage (X-Source) and
 * see which AI app runs the server (X-Device, e.g. "claude-ai_0.1.0_MCPv1.0.1").
 * The app is only known after the MCP handshake, so this is evaluated per request;
 * without a server the app is "unknown".
 */
export function trackingHeaders(server?: McpServer): Record<string, string> {
  const app = server?.server.getClientVersion();
  const device = app ? `${headerToken(app.name)}_${headerToken(app.version)}` : "unknown";
  return {
    "User-Agent": `linktwin-mcp/${VERSION}`,
    "X-Source": "mcp",
    "X-Device": `${device}_MCPv${VERSION}`,
  };
}

export interface CreateServerOptions extends EditionOptions {
  /** A pre-built client. Default: one built on first use from LINKTWIN_API_KEY / LINKTWIN_BASE_URL. */
  client?: LinkTwinClient;
  name?: string;
  version?: string;
}

/**
 * What edition.ts (an extension point) gives the server: its instructions and the tools to
 * register.
 */
export interface Edition<Options> {
  /** The server's instructions and the tools to register, for createServer(options). */
  plan(options: Options): { instructions: string; register(server: McpServer, client: LinkTwinClient): void };
  /** The createServer() options the `linktwin-mcp` command builds from its environment. */
  startOptions(): Promise<Options>;
}

/**
 * A client built on first use, so the server starts and lists its tools without an API key
 * (directories and MCP inspectors list tools that way). Without a key, each tool call
 * answers with how to set LINKTWIN_API_KEY (the client's LinkTwinConfigError).
 */
function clientOnFirstUse(build: () => LinkTwinClient): LinkTwinClient {
  let client: LinkTwinClient | undefined;
  return new Proxy({} as LinkTwinClient, {
    get: (_target, property) => Reflect.get((client ??= build()), property),
  });
}

/** Whether the tools/list warning below was written already (once per process). */
let warnedListTools = false;

/**
 * Build the LinkTwin MCP server with the link-management tools (what edition.ts registers).
 * Pass a pre-built client, or rely on LINKTWIN_API_KEY / LINKTWIN_BASE_URL in the
 * environment.
 */
export function createServer(options: CreateServerOptions = {}): McpServer {
  const { instructions, register } = edition.plan(options);
  const server = new McpServer({ name: options.name ?? "linktwin", version: options.version ?? VERSION }, { instructions });

  // Every tool also carries its title in annotations.title, where clients of the
  // 2025-03-26 protocol look for it. registerTool() is the SDK's public API.
  let registered = 0;
  const registerTool = server.registerTool.bind(server);
  server.registerTool = ((name: string, config: { title?: string; annotations?: object }, callback: unknown) => {
    registered++;
    return registerTool(
      name,
      { ...config, annotations: { title: config.title, ...config.annotations } } as never,
      callback as never,
    );
  }) as typeof server.registerTool;

  // tools/list answers input schemas without JSON Schema `type` arrays (see portableSchema).
  // This wraps the SDK's own tools/list handler, which McpServer installs through
  // server.server.setRequestHandler(ListToolsRequestSchema, ...) when the first tool is
  // registered (SDK 1.29). Should a later 1.x SDK install it another way, nothing is wrapped
  // and nothing breaks: tools/list answers the SDK's own schemas (valid JSON Schema that may
  // hold `type` arrays, which a strict client can flag), and one line on stderr says so.
  // scripts/tools-offline.mjs fails on `type` arrays, so a dependency update shows it.
  let listToolsWrapped = false;
  const protocol = server.server;
  if (typeof protocol?.setRequestHandler === "function") {
    const setRequestHandler = protocol.setRequestHandler.bind(protocol);
    protocol.setRequestHandler = ((schema: unknown, handler: (...args: never[]) => unknown) => {
      if (schema !== ListToolsRequestSchema) return setRequestHandler(schema as never, handler as never);
      listToolsWrapped = true;
      return setRequestHandler(
        schema as never,
        (async (...args: never[]) => {
          const result = (await handler(...args)) as ListToolsResult;
          if (!Array.isArray(result?.tools)) return result;
          return { ...result, tools: result.tools.map((tool) => ({ ...tool, inputSchema: portableSchema(tool.inputSchema) })) };
        }) as never,
      );
    }) as typeof protocol.setRequestHandler;
  }

  const client = options.client ?? clientOnFirstUse(() => new LinkTwinClient({ headers: () => trackingHeaders(server) }));
  register(server, client);
  if (registered > 0 && !listToolsWrapped && !warnedListTools) {
    warnedListTools = true;
    console.error(
      "LinkTwin MCP server: this @modelcontextprotocol/sdk version lists tools another way; " +
        "tools/list sends their input schemas as the SDK builds them.",
    );
  }
  return server;
}
