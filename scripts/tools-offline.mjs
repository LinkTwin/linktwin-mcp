// Offline checks of every MCP tool the build lists, for the directories' review rules
// (Claude's connector review criteria, OpenAI's app guidelines 6.3):
//
//   - every tool has a title, and annotations with all four hints as true/false (none left
//     out) plus the title again; a read is never destructive;
//   - the link tools carry the hints of the rule in packages/mcp/src/tool-helpers.ts;
//   - names are at most 64 characters; descriptions describe, they do not instruct the model;
//   - a read-only tool only reads (GET), whatever its arguments;
//   - over stdio with a made-up key and no network, the server lists its tools; without any
//     key it still starts, and a call answers how to set LINKTWIN_API_KEY.
//
// It checks whatever the build lists.
//
//   npm run build && node scripts/tools-offline.mjs [--table]     (npm run test:tools)

import fs from "node:fs";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { LinkTwinClient } from "../packages/client/dist/index.js";
import { createServer, EDITION } from "../packages/mcp/dist/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const MCP_BIN = path.join(here, "..", "packages", "mcp", "dist", "bin.js");
const SHOW_TABLE = process.argv.includes("--table");
const PACKAGE_VERSION = JSON.parse(fs.readFileSync(path.join(here, "..", "packages", "mcp", "package.json"), "utf8")).version;

let passed = 0;
let failed = 0;
function assert(cond, label) {
  if (cond) {
    passed++;
    console.log(`  \x1b[32m✓\x1b[0m ${label}`);
  } else {
    failed++;
    console.log(`  \x1b[31m✗\x1b[0m ${label}`);
  }
}
async function step(name, fn) {
  console.log(`\n\x1b[1m${name}\x1b[0m`);
  try {
    await fn();
  } catch (err) {
    failed++;
    console.log(`  \x1b[31m✗ threw:\x1b[0m ${err instanceof Error ? err.stack : String(err)}`);
  }
}
const noDashes = (text) => !text.includes("—") && !/ – /.test(text);
const HINTS = ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"];

/*
 * The hints of the 46 link tools: [readOnly, destructive, idempotent, openWorld]. The rule is in
 * packages/mcp/src/tool-helpers.ts; change a hint there and here together.
 */
const R = [true, false, true, false];
const LINK_TOOL_HINTS = {
  create_link: [false, false, false, true],
  list_links: R,
  get_link: R,
  update_link: [false, true, true, true],
  delete_link: [false, true, true, false],
  bulk_delete_links: [false, true, true, false],
  get_link_stats: R,
  get_dashboard_stats: R,
  get_detailed_stats: R,
  get_day_trend: R,
  list_collections: R,
  get_collection: R,
  create_collection: [false, false, false, false],
  update_collection: [false, true, true, false],
  add_links_to_collection: [false, true, true, false],
  delete_collection: [false, true, true, false],
  list_domains: R,
  add_domain: [false, false, false, true],
  update_domain: [false, true, true, true],
  delete_domain: [false, true, true, false],
  list_pixels: R,
  get_pixel: R,
  create_pixel: [false, false, false, true],
  update_pixel: [false, true, true, true],
  delete_pixel: [false, true, true, false],
  assign_pixel_to_links: [false, true, true, true],
  list_qr_codes: R,
  get_qr_code: R,
  create_qr_code: [false, false, false, true],
  update_qr_code: [false, true, true, true],
  delete_qr_code: [false, true, true, false],
  get_account: R,
  update_account_settings: [false, true, true, false],
  switch_workspace: [false, true, true, false],
  preview_bulk_edit: R,
  bulk_edit_links: [false, true, false, true],
  undo_bulk_edit: [false, true, false, true],
  list_link_tags: R,
  create_link_tag: [false, false, true, false],
  update_link_tag: [false, true, true, false],
  delete_link_tag: [false, true, true, false],
  list_webhooks: R,
  create_webhook: [false, false, false, true],
  delete_webhook: [false, true, true, false],
  test_webhook: [false, true, false, true],
  list_webhook_events: R,
};
const LINK_TOOLS = Object.keys(LINK_TOOL_HINTS);

/** Words that tell the AI app what to do instead of saying what the tool does. */
const STEERING = /\b(ask|tell|remind) the user\b|\bconfirm (with|before)\b|\byou must\b|\balways (call|use)\b|\b(ignore|disregard) (all |any )?(previous|prior|other)\b|\binstead of (other|another) tool/i;

/* ------------------------------------------------------------------ a stub API that records */

const requests = [];
const api = http.createServer((req, res) => {
  requests.push({ method: req.method, url: req.url });
  req.resume();
  req.on("end", () => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: 0, data: {} }));
  });
});
await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
const BASE = `http://127.0.0.1:${api.address().port}`;

/** A server in process: its tools, instructions and call(). */
async function inProcess() {
  const server = createServer({ client: new LinkTwinClient({ apiKey: "tools-offline-key", baseUrl: BASE }) });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "tools-offline", version: "1.0.0" });
  await client.connect(b);
  const { tools } = await client.listTools();
  return { tools, instructions: client.getInstructions() ?? "", client };
}

/** A value of a JSON Schema, for a call that only has to reach the API. */
function sample(schema) {
  if (!schema || typeof schema !== "object") return "1";
  const options = schema.anyOf ?? schema.oneOf;
  if (options) return sample(options[0]);
  if (schema.enum) return schema.enum[0];
  if (schema.const !== undefined) return schema.const;
  switch (schema.type) {
    case "number":
    case "integer":
      return 1;
    case "boolean":
      return false;
    case "array":
      return [sample(schema.items)];
    case "object": {
      const out = {};
      for (const key of schema.required ?? []) out[key] = sample(schema.properties?.[key]);
      return out;
    }
    default:
      return schema.pattern === "^\\d+$" ? "1" : "1";
  }
}

/* ------------------------------------------------------------------ in process */

const mcp = await inProcess();
const byName = Object.fromEntries(mcp.tools.map((t) => [t.name, t]));

await step(`Every tool the build lists (edition ${EDITION}: ${mcp.tools.length} tools)`, async () => {
  const missingHints = mcp.tools.filter((t) => !HINTS.every((h) => typeof t.annotations?.[h] === "boolean")).map((t) => t.name);
  assert(missingHints.length === 0, `all four hints, true or false, on every tool${missingHints.length ? ` (missing: ${missingHints.join(", ")})` : ""}`);
  const noTitle = mcp.tools.filter((t) => !(typeof t.title === "string" && t.title.trim()) || t.annotations?.title !== t.title).map((t) => t.name);
  assert(noTitle.length === 0, `a title on every tool, repeated in annotations.title${noTitle.length ? ` (not: ${noTitle.join(", ")})` : ""}`);
  const destructiveReads = mcp.tools.filter((t) => t.annotations?.readOnlyHint === true && (t.annotations.destructiveHint !== false || t.annotations.idempotentHint !== true)).map((t) => t.name);
  assert(destructiveReads.length === 0, `a read is never destructive and always idempotent${destructiveReads.length ? ` (not: ${destructiveReads.join(", ")})` : ""}`);
  const badNames = mcp.tools.filter((t) => t.name.length > 64 || !/^[a-z][a-z0-9_]*$/.test(t.name)).map((t) => t.name);
  assert(badNames.length === 0, `names: at most 64 characters, lowercase and underscores${badNames.length ? ` (not: ${badNames.join(", ")})` : ""}`);
  assert(new Set(mcp.tools.map((t) => t.name)).size === mcp.tools.length, "names are unique");
  const noDescription = mcp.tools.filter((t) => !(t.description ?? "").trim()).map((t) => t.name);
  assert(noDescription.length === 0, "a description on every tool");
  const steering = mcp.tools.filter((t) => STEERING.test(t.description ?? "")).map((t) => t.name);
  assert(steering.length === 0, `descriptions say what the tool does, never what the AI app should do${steering.length ? ` (steering: ${steering.join(", ")})` : ""}`);
  const undescribed = mcp.tools.flatMap((t) =>
    Object.entries(t.inputSchema?.properties ?? {})
      .filter(([, schema]) => !(schema.description ?? "").trim())
      .map(([key]) => `${t.name}.${key}`),
  );
  assert(undescribed.length === 0, `a description on every parameter${undescribed.length ? ` (missing: ${undescribed.join(", ")})` : ""}`);
  assert(noDashes(mcp.tools.map((t) => JSON.stringify(t)).join("") + mcp.instructions), "no em dash or spaced en dash in any tool or the instructions");
  const typeArrays = mcp.tools.filter((t) => JSON.stringify(t.inputSchema).includes('"type":[')).map((t) => t.name);
  assert(typeArrays.length === 0, `input schemas without JSON Schema type arrays (portable)${typeArrays.length ? ` (not: ${typeArrays.join(", ")})` : ""}`);
  assert(!/API key is configured|LINKTWIN_API_KEY/.test(mcp.instructions), "the instructions name no key setup");
});

await step("The link tools: listed, with the hints of the rule", async () => {
  const missing = LINK_TOOLS.filter((n) => !byName[n]);
  assert(missing.length === 0, `all ${LINK_TOOLS.length} link tools are listed${missing.length ? ` (missing: ${missing.join(", ")})` : ""}`);
  if (EDITION === "public") assert(mcp.tools.length === LINK_TOOLS.length, `the public edition lists exactly the link tools (${mcp.tools.length})`);
  const wrong = LINK_TOOLS.filter((n) => byName[n] && HINTS.some((h, i) => byName[n].annotations?.[h] !== LINK_TOOL_HINTS[n][i]));
  assert(wrong.length === 0, `each link tool's hints match the table${wrong.length ? ` (differ: ${wrong.map((n) => `${n} ${JSON.stringify(HINTS.map((h) => byName[n].annotations?.[h]))}`).join("; ")})` : ""}`);
  const deletes = LINK_TOOLS.filter((n) => /^(delete|bulk_delete|update|undo)_/.test(n));
  assert(deletes.every((n) => byName[n]?.annotations?.destructiveHint === true), "every delete, update and undo is destructive");
});

/** Read-only tools whose fixed endpoint is a POST that saves nothing: the bulk edit preview computes on the server. */
const READ_ONLY_POSTS = { preview_bulk_edit: "/api/urls/bulk/preview" };

await step("A read-only tool only reads", async () => {
  const mixed = [];
  for (const tool of mcp.tools.filter((t) => t.annotations?.readOnlyHint === true)) {
    const args = sample(tool.inputSchema);
    const before = requests.length;
    await mcp.client.callTool({ name: tool.name, arguments: args });
    const sent = requests.slice(before);
    const allowed = (r) => r.method === "GET" || (READ_ONLY_POSTS[tool.name] && r.method === "POST" && r.url.split("?")[0] === READ_ONLY_POSTS[tool.name]);
    if (!sent.every(allowed)) mixed.push(`${tool.name} (${sent.map((r) => `${r.method} ${r.url}`).join(", ")})`);
  }
  assert(mixed.length === 0, `every read-only tool sends GET requests only (and the preview its one POST)${mixed.length ? ` (not: ${mixed.join("; ")})` : ""}`);
});

if (SHOW_TABLE) {
  console.log("\nTool                              read  destr idemp open  title");
  for (const t of mcp.tools) {
    const a = t.annotations ?? {};
    const yn = (v) => (v === true ? "yes  " : v === false ? "no   " : "??   ");
    console.log(`  ${t.name.padEnd(32)}${yn(a.readOnlyHint)} ${yn(a.destructiveHint)} ${yn(a.idempotentHint)} ${yn(a.openWorldHint)} ${t.title}`);
  }
}
await mcp.client.close();

/* ------------------------------------------------------------------ over stdio */

/** The environment without the developer's own LINKTWIN_* settings. */
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("LINKTWIN_")));

/** Starts the server over stdio, lists its tools, optionally calls one, and stops it. */
async function overStdio(env, callName) {
  const child = spawn(process.execPath, [MCP_BIN], { env: { ...cleanEnv, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  const waiting = new Map();
  child.stderr.on("data", (c) => (stderr += c.toString()));
  child.stdout.on("data", (chunk) => {
    stdout += chunk.toString();
    let at;
    while ((at = stdout.indexOf("\n")) >= 0) {
      const line = stdout.slice(0, at).trim();
      stdout = stdout.slice(at + 1);
      try {
        const msg = JSON.parse(line);
        waiting.get(msg.id)?.(msg);
      } catch {
        /* not JSON-RPC */
      }
    }
  });
  let id = 0;
  const rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      waiting.set(n, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`);
      setTimeout(() => reject(new Error(`no answer to ${method}`)), 15000).unref();
    });
  try {
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "tools-offline", version: "1.0.0" } });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    const tools = (await rpc("tools/list", {})).result?.tools ?? [];
    const call = callName ? (await rpc("tools/call", { name: callName, arguments: {} })).result : undefined;
    return { init, tools, call, stderr: () => stderr };
  } finally {
    child.kill();
  }
}

await step("An SDK that installs its tools/list handler another way: every tool is still listed", async () => {
  // createServer() wraps the handler McpServer installs through server.setRequestHandler()
  // (portableSchema). Here McpServer installs it on the class's own method instead, as a
  // later SDK could: the wrap is skipped, the tools are listed as the SDK builds them, and
  // one line on stderr says so.
  const original = McpServer.prototype.setToolRequestHandlers;
  if (typeof original !== "function") {
    assert(true, "this SDK has no setToolRequestHandlers to change (nothing to simulate)");
    return;
  }
  const errors = [];
  const consoleError = console.error;
  McpServer.prototype.setToolRequestHandlers = function () {
    const own = Object.getOwnPropertyDescriptor(this.server, "setRequestHandler");
    delete this.server.setRequestHandler;
    try {
      return original.call(this);
    } finally {
      if (own) Object.defineProperty(this.server, "setRequestHandler", own);
    }
  };
  console.error = (...args) => errors.push(args.join(" "));
  try {
    const other = await inProcess();
    assert(other.tools.length === mcp.tools.length, `every tool is listed (${other.tools.length})`);
    assert(other.tools.every((t) => HINTS.every((h) => typeof t.annotations?.[h] === "boolean")), "each with its annotations");
    assert(errors.filter((e) => /lists tools another way/.test(e)).length === 1, "one line on stderr says so");
    await other.client.close();
  } finally {
    McpServer.prototype.setToolRequestHandlers = original;
    console.error = consoleError;
  }
});

await step("Over stdio, a made-up key and no network", async () => {
  // Port 9 on this machine: nothing answers, so no request leaves it.
  const run = await overStdio({ LINKTWIN_API_KEY: "offline-made-up-key", LINKTWIN_BASE_URL: "http://127.0.0.1:9" });
  const full = run.tools.filter((t) => HINTS.every((h) => typeof t.annotations?.[h] === "boolean") && t.annotations?.title === t.title);
  assert(run.tools.length === LINK_TOOLS.length && LINK_TOOLS.every((n) => run.tools.some((t) => t.name === n)), `tools/list: the ${run.tools.length} link tools`);
  assert(full.length === run.tools.length, `a full annotation set on each (${full.length} of ${run.tools.length})`);
  assert(run.init.result?.serverInfo?.name === "linktwin" && run.init.result?.serverInfo?.version === PACKAGE_VERSION, `serverInfo: linktwin ${run.init.result?.serverInfo?.version} (package.json ${PACKAGE_VERSION})`);
  console.log(`    stdio tools/list: ${run.tools.length} tools, ${full.length} with readOnlyHint, destructiveHint, idempotentHint, openWorldHint and title`);
});

await step("Over stdio, without an API key", async () => {
  const run = await overStdio({ LINKTWIN_BASE_URL: "http://127.0.0.1:9" }, "get_account");
  const text = run.call?.content?.[0]?.text ?? "";
  assert(run.tools.length >= LINK_TOOLS.length, `it starts and lists its tools (${run.tools.length})`);
  assert(run.call?.isError === true && /LINKTWIN_API_KEY/.test(text) && /Missing LinkTwin API key/.test(text), "a call answers that the key is missing and how to set it");
  assert(/LINKTWIN_API_KEY is not set/.test(run.stderr()), "stderr says the key is not set");
});

api.close();
console.log(`\n${failed === 0 ? "\x1b[32m" : "\x1b[31m"}${passed} passed, ${failed} failed\x1b[0m`);
process.exit(failed > 0 ? 1 : 0);
