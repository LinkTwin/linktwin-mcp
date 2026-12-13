// Offline tests: no id, link or event name can move a request to another API endpoint.
//
// Every value a caller passes that ends up in an API path (a link's id or short URL, the id
// of a collection, domain, pixel, QR code, tag or webhook, a webhook event name) is checked
// before any request, in the client, the MCP server's input schemas and the CLI's argument
// parsing; the client's request() then refuses any path that does not resolve to exactly
// itself under the API root. A stub LinkTwin API on 127.0.0.1 records every request, so
// "refused" here always means "nothing was sent".
//
// It drives whatever the build holds: besides the named cases, every method of every API
// group of the client and every MCP tool the build lists get the same bad values.
//
//   npm run build && node scripts/paths-offline.mjs     (npm run test:paths)

import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { isEventName, isLinkRef, isWholeId, LinkTwinApiError, LinkTwinClient, LinkTwinConfigError } from "../packages/client/dist/index.js";
import { createServer } from "../packages/mcp/dist/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI_BIN = path.join(here, "..", "packages", "cli", "dist", "bin.js");
const KEY = "paths-offline-key";
delete process.env.LINKTWIN_BASE_URL;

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
const show = (value) => (typeof value === "string" ? JSON.stringify(value) : String(value));

/* ------------------------------------------------------------------ the bad values */

/** Values that would leave the endpoint (or the API) if they reached a path as they are. */
const TRAVERSAL = [
  "../../account?",
  "../account?",
  "../../account/settings?",
  "1/../../account",
  "1/..",
  "..",
  ".",
  "%2e%2e",
  "%2E%2e/%2e%2E/account",
  ".%2e",
  "1?x=1",
  "1#x",
  "1\\..\\..\\account",
  "..\\account",
  "1/delete",
  "1 2",
  "1\n2",
  "1\t2",
  "1\u0000",
  "",
];
/** Not whole numbers. */
const NOT_IDS = [...TRAVERSAL, "abc", "-1", "1.5", "0x10", "1e3", "https://linktw.in/abc", 1.5, -1, Number.NaN, Number.POSITIVE_INFINITY];
/** Not a link's id, short URL or alias. */
const NOT_LINKS = [
  ...TRAVERSAL,
  "abc?x=1",
  "abc#x",
  "https://linktw.in/abc?utm_source=x",
  "https://linktw.in/abc#top",
  "https://linktw.in/../account",
  "https://linktw.in/..",
  "https://linktw.in/%2e%2e",
  "https://linktw.in/a/b",
  "intranet/abc",
  "my_brand.com/abc",
  "abc",
  "1e3",
  "+12",
  "12.0",
  "1000.",
  ".5e3",
  "\ud800",
  "https://linktw.in/a\udc00",
  "linktw.in/a/../b",
  "https://../account",
  "https://linktw.in",
  "https://user@evil.example/a",
  "https://lin k.in/a",
  "https://linktw.in:123456/a",
  "//evil.example/a",
  "a b",
  "a b",
  "a\u007fb",
  "   ",
  "x".repeat(2049),
  1.5,
  -1,
];
/** Not webhook event names. */
const NOT_EVENTS = ["..", ".", "../account", "link.clicked/../../account", "link..clicked", ".link", "link.clicked?x", "Link.Clicked", "link clicked", ""];

/* ------------------------------------------------------------------ the stub API */

const requests = [];
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const at = req.url.indexOf("?");
    requests.push({ method: req.method, url: req.url, path: at === -1 ? req.url : req.url.slice(0, at), raw });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: 0, message: "OK", id: 1, data: {} }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;

/** The requests made by `fn` (its error, if any, in `error`). */
async function made(fn) {
  const before = requests.length;
  let error;
  let value;
  try {
    value = await fn();
  } catch (err) {
    error = err;
  }
  return { value, error, reqs: requests.slice(before) };
}

/** A request path the API's router reads as it is: under /api/, no "." or ".." segment. */
const plainApiPath = (p) => p.startsWith("/api/") && !/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(p) && !p.includes("\\");

const client = new LinkTwinClient({ apiKey: KEY, baseUrl: BASE });

/* ------------------------------------------------------------------ client: named cases */

await step("client: the review's three requests are refused, nothing sent", async () => {
  for (const [label, call] of [
    ['links.delete("../../account?")', () => client.links.delete("../../account?")],
    ['domains.delete("../account?")', () => client.domains.delete("../account?")],
    ['links.update("../../account/settings?")', () => client.links.update("../../account/settings?", { note: "x" })],
  ]) {
    const r = await made(call);
    assert(r.error instanceof LinkTwinApiError && r.error.code === "invalid_id" && r.reqs.length === 0, `${label}: invalid_id, no request`);
  }
});

/** Every client method that puts an id into a path, with the id in each of its places. */
const ID_CALLS = [
  ["collections.get", (id) => client.collections.get(id)],
  ["collections.update", (id) => client.collections.update(id, { name: "x" })],
  ["collections.assign (collection)", (id) => client.collections.assign(id, 1)],
  ["collections.assign (link)", (id) => client.collections.assign(1, id)],
  ["collections.assignLinks", (id) => client.collections.assignLinks(id, { add: [1] })],
  ["collections.delete", (id) => client.collections.delete(id)],
  ["domains.update", (id) => client.domains.update(id, { redirectroot: "https://example.com" })],
  ["domains.delete", (id) => client.domains.delete(id)],
  ["pixels.get", (id) => client.pixels.get(id)],
  ["pixels.update", (id) => client.pixels.update(id, { tag: "x" })],
  ["pixels.delete", (id) => client.pixels.delete(id)],
  ["pixels.assignLinks", (id) => client.pixels.assignLinks(id, { add: [1] })],
  ["qr.get", (id) => client.qr.get(id)],
  ["qr.update", (id) => client.qr.update(id, { data: "x" })],
  ["qr.delete", (id) => client.qr.delete(id)],
  ["tags.update", (id) => client.tags.update(id, { name: "x" })],
  ["tags.delete", (id) => client.tags.delete(id)],
  ["webhooks.get", (id) => client.webhooks.get(id)],
  ["webhooks.delete", (id) => client.webhooks.delete(id)],
  ["webhooks.test", (id) => client.webhooks.test(id)],
];
const LINK_CALLS = [
  ["links.get", (ref) => client.links.get(ref)],
  ["links.update", (ref) => client.links.update(ref, { note: "x" })],
  ["links.delete", (ref) => client.links.delete(ref)],
  ["stats.link", (ref) => client.stats.link(ref)],
];

await step("client: every id that is not a whole number is refused, nothing sent", async () => {
  for (const [label, call] of ID_CALLS) {
    const wrong = [];
    for (const bad of NOT_IDS) {
      const r = await made(() => call(bad));
      if (!(r.error instanceof LinkTwinApiError && r.error.code === "invalid_id" && r.reqs.length === 0)) wrong.push(show(bad));
    }
    assert(wrong.length === 0, `${label}: ${NOT_IDS.length} bad ids refused${wrong.length ? `; NOT: ${wrong.join(", ")}` : ""}`);
  }
});

await step("client: every link that is not an id or a short URL is refused, nothing sent", async () => {
  for (const [label, call] of LINK_CALLS) {
    const wrong = [];
    for (const bad of NOT_LINKS) {
      const r = await made(() => call(bad));
      if (!(r.error instanceof LinkTwinApiError && r.error.code === "invalid_id" && r.reqs.length === 0)) wrong.push(show(bad));
    }
    assert(wrong.length === 0, `${label}: ${NOT_LINKS.length} bad links refused${wrong.length ? `; NOT: ${wrong.join(", ")}` : ""}`);
  }
  const wrong = [];
  for (const bad of NOT_EVENTS) {
    const r = await made(() => client.webhooks.recent(bad));
    if (!(r.error instanceof LinkTwinApiError && r.error.code === "invalid_event" && r.reqs.length === 0)) wrong.push(show(bad));
  }
  assert(wrong.length === 0, `webhooks.recent: ${NOT_EVENTS.length} bad event names refused${wrong.length ? `; NOT: ${wrong.join(", ")}` : ""}`);
});

await step("client: good ids and links still reach their endpoint", async () => {
  for (const [ref, want] of [
    [12, "/api/url/12"],
    ["12", "/api/url/12"],
    [" 12 ", "/api/url/12"],
    ["https://linktw.in/abc", "/api/url/https://linktw.in/abc"],
    ["HTTPS://linktw.in/abc", "/api/url/https://linktw.in/abc"],
    ["http://go.brand.example/abc", "/api/url/http://go.brand.example/abc"],
    ["linktw.in/abc", "/api/url/linktw.in/abc"],
    ["https://linktw.in/abc/", "/api/url/https://linktw.in/abc"],
    ["https://go.brand.example/onlyfans.com", "/api/url/https://go.brand.example/onlyfans.com"],
    ["https://linktw.in/...", "/api/url/https://linktw.in/..."],
    ["https://linktw.in/café", "/api/url/https://linktw.in/caf%C3%A9"],
    ["https://linktw.in/caf%C3%A9", "/api/url/https://linktw.in/caf%25C3%25A9"],
    ["http://127.0.0.1:8080/abc", "/api/url/http://127.0.0.1:8080/abc"],
    ["localhost:8080/abc", "/api/url/localhost:8080/abc"],
    ["https://\u0e40\u0e27\u0e47\u0e1a.\u0e44\u0e17\u0e22/abc", "/api/url/https://%E0%B9%80%E0%B8%A7%E0%B9%87%E0%B8%9A.%E0%B9%84%E0%B8%97%E0%B8%A2/abc"],
    ["linktw.in/1e3", "/api/url/linktw.in/1e3"],
  ]) {
    const r = await made(() => client.links.get(ref));
    assert(!r.error && r.reqs.length === 1 && r.reqs[0].method === "GET" && r.reqs[0].path === want, `links.get(${show(ref)}): GET ${want}`);
  }
  let r = await made(() => client.links.update(12, { note: "x" }));
  assert(r.reqs[0]?.method === "PUT" && r.reqs[0].path === "/api/url/12/update", "links.update(12): PUT /api/url/12/update");
  r = await made(() => client.links.update("https://linktw.in/abc", { note: "x" }));
  assert(r.reqs[0]?.method === "PUT" && r.reqs[0].path === "/api/url/update/https://linktw.in/abc", "links.update(short URL): PUT /api/url/update/<short URL>");
  r = await made(() => client.links.delete("12"));
  assert(r.reqs[0]?.method === "DELETE" && r.reqs[0].path === "/api/url/12/delete", 'links.delete("12"): DELETE /api/url/12/delete');
  r = await made(() => client.links.delete("linktw.in/abc"));
  assert(r.reqs[0]?.method === "DELETE" && r.reqs[0].path === "/api/url/delete/linktw.in/abc", "links.delete(linktw.in/abc): DELETE /api/url/delete/linktw.in/abc");
  r = await made(() => client.stats.link("https://linktw.in/abc"));
  assert(r.reqs[0]?.path === "/api/statistics/link/https://linktw.in/abc", "stats.link(short URL): GET /api/statistics/link/<short URL>");
  r = await made(() => client.domains.delete(" 7 "));
  assert(r.reqs[0]?.method === "DELETE" && r.reqs[0].path === "/api/domain/7/delete", 'domains.delete(" 7 "): DELETE /api/domain/7/delete (spaces around an id are dropped)');
  r = await made(() => client.links.get("7\n"));
  assert(r.reqs[0]?.path === "/api/url/7", 'links.get("7\\n"): GET /api/url/7');
  r = await made(() => client.collections.assign("3", 9));
  assert(r.reqs[0]?.method === "POST" && r.reqs[0].path === "/api/collection/3/assign/9", "collections.assign(3, 9): POST /api/collection/3/assign/9");
  r = await made(() => client.webhooks.recent("link.clicked", 2));
  assert(r.reqs[0]?.url === "/api/webhooks/events/link.clicked/recent?limit=2", "webhooks.recent(link.clicked): GET /api/webhooks/events/link.clicked/recent");
  assert(isWholeId(7) && isWholeId("7") && !isWholeId("7a") && !isWholeId(-7) && !isWholeId(7.5), "isWholeId");
  assert(isLinkRef("https://linktw.in/abc") && isLinkRef(12) && !isLinkRef("../x") && !isLinkRef("abc?x") && !isLinkRef("abc") && !isLinkRef(null), "isLinkRef");
  assert(isLinkRef("\ud800") === false, "isLinkRef never throws (a lone surrogate: false)");
  assert(isEventName("link.clicked") && !isEventName("..") && !isEventName("a/b"), "isEventName");
});

/* ------------------------------------------------------------------ client: request() itself */

await step("client: request() refuses any path that is not exactly itself under the API root", async () => {
  for (const p of [
    "/url/../../account",
    "/url/1/../../account",
    "/url/%2e%2e/%2e%2e/account",
    "/url/./1",
    "/url/1?x=1",
    "/url/1?",
    "/url/1#x",
    "/url/1\\..\\..\\account",
    "/url/a b",
    "/url/a\tb",
    "/url/a\nb",
    "/url/café",
    "url/1",
    "//evil.example/api/url/1",
    "/../account",
  ]) {
    const r = await made(() => client["request"]("GET", p));
    assert(r.error instanceof LinkTwinApiError && r.error.code === "invalid_path" && r.reqs.length === 0, `request("GET", ${show(p)}): invalid_path, no request`);
  }
  const r = await made(() => client["request"]("GET", "/urls"));
  assert(!r.error && r.reqs[0]?.path === "/api/urls", 'request("GET", "/urls"): sent');
});

await step("client: the base URL is a site root, checked once", async () => {
  for (const baseUrl of [`${BASE}?x=1`, `${BASE}/#top`, "https://not a host", "https://", "/", "https:/linktw.in", "intranet"]) {
    let err;
    try {
      new LinkTwinClient({ apiKey: KEY, baseUrl });
    } catch (e) {
      err = e;
    }
    assert(err instanceof LinkTwinConfigError, `base URL ${show(baseUrl)}: LinkTwinConfigError`);
  }
  for (const blank of ["", "   "]) {
    const c = new LinkTwinClient({ apiKey: KEY, baseUrl: blank });
    assert(c.apiRoot === "https://linktw.in/api", `base URL ${show(blank)}: counts as unset (https://linktw.in/api)`);
  }
  assert(new LinkTwinClient({ apiKey: KEY, baseUrl: "http://localhost:8080" }).apiRoot === "http://localhost:8080/api", "localhost is a base URL (for testing)");
  const sub = new LinkTwinClient({ apiKey: KEY, baseUrl: `${BASE}/sub/` });
  const r = await made(() => sub.links.get(5));
  assert(r.reqs[0]?.path === "/sub/api/url/5", "a base URL with a path: /sub/api/url/5");
  const viaApi = new LinkTwinClient({ apiKey: KEY, baseUrl: `${BASE}/api` });
  const r2 = await made(() => viaApi.domains.delete(5));
  assert(r2.reqs[0]?.path === "/api/domain/5/delete", "a base URL ending in /api: /api/domain/5/delete");
});

/* ------------------------------------------------------------------ client: every method */

/** The API groups of a client (links, stats, ...) and their methods, whatever the build adds. */
const groupsOf = (c) =>
  Object.entries(c).filter(([, v]) => v && typeof v === "object" && !Array.isArray(v) && Object.values(v).some((f) => typeof f === "function"));

/** A call that cannot hang the test. */
const settled = (promise, ms = 3000) =>
  Promise.race([Promise.resolve(promise).catch((e) => e), new Promise((resolve) => setTimeout(() => resolve("timeout"), ms))]);

await step("client: every method of every API group, given bad values in every argument", async () => {
  const groups = groupsOf(client);
  let calls = 0;
  const bad = [];
  for (const [group, api] of groups) {
    for (const [name, method] of Object.entries(api)) {
      if (typeof method !== "function") continue;
      for (const value of ["../../account?", "../account?", "1/../../account", "%2e%2e/%2e%2e/account", "..", "1?x=1", "1#x", "..\\account"]) {
        const before = requests.length;
        await settled(method(value, value, value));
        calls++;
        for (const req of requests.slice(before)) {
          const ok = plainApiPath(req.path) && (group === "account" || !/^\/api\/account(?:\/|$)/.test(req.path));
          if (!ok) bad.push(`${group}.${name}(${show(value)}) -> ${req.method} ${req.url}`);
        }
      }
    }
  }
  const names = groups.map(([g]) => g);
  assert(["links", "tags", "webhooks", "domains", "pixels", "qr", "collections", "stats", "account"].every((g) => names.includes(g)), `the groups: ${names.join(", ")}`);
  assert(bad.length === 0, `${calls} calls: every request stayed on a plain /api/ path, and off /api/account outside account.*${bad.length ? `; NOT: ${bad.slice(0, 8).join("; ")}` : ""}`);
});

/* ------------------------------------------------------------------ MCP server */

const mcpServer = createServer({ client });
const mcp = new Client({ name: "paths-offline", version: "1.0.0" });
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await Promise.all([mcpServer.connect(serverSide), mcp.connect(clientSide)]);
const { tools } = await mcp.listTools();

/** A tool call that the server refused (an error result or a rejected call), and what it sent. */
async function toolCall(name, args) {
  const r = await made(() => mcp.callTool({ name, arguments: args }));
  return { refused: Boolean(r.error) || r.value?.isError === true, reqs: r.reqs, text: r.value?.content?.[0]?.text ?? String(r.error ?? "") };
}

/** The MCP tools that put a value into a path, and the rest of a valid input. */
const ID_TOOLS = {
  get_collection: {},
  update_collection: { name: "x" },
  add_links_to_collection: { add: [1] },
  delete_collection: {},
  update_domain: { redirectroot: "https://example.com" },
  delete_domain: {},
  get_pixel: {},
  update_pixel: { tag: "x" },
  delete_pixel: {},
  assign_pixel_to_links: { add: [1] },
  get_qr_code: {},
  update_qr_code: { data: "x" },
  delete_qr_code: {},
  update_link_tag: { name: "x" },
  delete_link_tag: {},
  delete_webhook: {},
  test_webhook: {},
};
const LINK_TOOLS = { get_link: {}, update_link: { note: "x" }, delete_link: {}, get_link_stats: {} };

await step("MCP: every tool that takes an id, a link or an event name refuses bad ones, nothing sent", async () => {
  const listed = new Set(tools.map((t) => t.name));
  for (const [name, rest] of Object.entries(ID_TOOLS)) {
    const wrong = [];
    for (const bad of NOT_IDS.filter((v) => typeof v === "string" || Number.isFinite(v))) {
      const r = await toolCall(name, { id: bad, ...rest });
      if (!r.refused || r.reqs.length) wrong.push(show(bad));
    }
    assert(listed.has(name) && wrong.length === 0, `${name}: bad ids refused${wrong.length ? `; NOT: ${wrong.join(", ")}` : ""}`);
  }
  for (const [name, rest] of Object.entries(LINK_TOOLS)) {
    const wrong = [];
    for (const bad of [...NOT_LINKS.filter((v) => typeof v === "string" || Number.isFinite(v)), 0]) {
      const r = await toolCall(name, { id: bad, ...rest });
      if (!r.refused || r.reqs.length) wrong.push(show(bad));
    }
    assert(listed.has(name) && wrong.length === 0, `${name}: bad links refused${wrong.length ? `; NOT: ${wrong.join(", ")}` : ""}`);
  }
  const wrong = [];
  for (const bad of NOT_EVENTS.filter(Boolean)) {
    const r = await toolCall("list_webhook_events", { event: bad });
    if (!r.refused || r.reqs.length) wrong.push(show(bad));
  }
  assert(wrong.length === 0, `list_webhook_events: bad event names refused${wrong.length ? `; NOT: ${wrong.join(", ")}` : ""}`);

  // The review's three requests, as a prompt-injected tool call would make them.
  for (const [name, args] of [
    ["delete_link", { id: "../../account?" }],
    ["delete_domain", { id: "../account?" }],
    ["update_link", { id: "../../account/settings?", note: "x" }],
  ]) {
    const r = await toolCall(name, args);
    assert(r.refused && r.reqs.length === 0, `${name} ${JSON.stringify(args)}: refused, nothing sent`);
  }
});

await step("MCP: good ids and links still work", async () => {
  let r = await toolCall("get_link", { id: "https://linktw.in/abc" });
  assert(!r.refused && r.reqs.length === 1 && r.reqs[0].path === "/api/url/https://linktw.in/abc", "get_link with a short URL: GET /api/url/<short URL>");
  r = await toolCall("delete_link", { id: 12 });
  assert(!r.refused && r.reqs[0]?.method === "DELETE" && r.reqs[0].path === "/api/url/12/delete", "delete_link 12: DELETE /api/url/12/delete");
  r = await toolCall("delete_domain", { id: "5" });
  assert(!r.refused && r.reqs[0]?.path === "/api/domain/5/delete", 'delete_domain "5": DELETE /api/domain/5/delete');
  r = await toolCall("list_webhook_events", { event: "link.clicked" });
  assert(!r.refused && r.reqs[0]?.path === "/api/webhooks/events/link.clicked/recent", "list_webhook_events link.clicked: its recent events");
});

/** Whether a JSON Schema accepts strings (directly or in a union). */
const takesText = (schema) => JSON.stringify(schema ?? {}).includes('"string"');

await step("MCP: every other tool with an id-like field sends nothing off its endpoint", async () => {
  const named = new Set([...Object.keys(ID_TOOLS), ...Object.keys(LINK_TOOLS), "list_webhook_events"]);
  let checked = 0;
  const bad = [];
  for (const tool of tools) {
    if (named.has(tool.name)) continue;
    const props = Object.entries(tool.inputSchema?.properties ?? {}).filter(([key, schema]) => (key === "id" || key.endsWith("_id") || key === "event" || key === "token") && takesText(schema));
    for (const [key] of props) {
      for (const value of ["../../account?", "1/../../account", "%2e%2e/%2e%2e/account", "1?x=1"]) {
        const r = await toolCall(tool.name, { [key]: value });
        checked++;
        for (const req of r.reqs) if (!plainApiPath(req.path) || /^\/api\/account(?:\/|$)/.test(req.path)) bad.push(`${tool.name}.${key}=${show(value)} -> ${req.method} ${req.url}`);
      }
    }
  }
  assert(bad.length === 0, `${tools.length} tools listed, ${checked} more calls: every request stayed on a plain /api/ path, off /api/account${bad.length ? `; NOT: ${bad.slice(0, 8).join("; ")}` : ""}`);
});
await mcp.close();

/* ------------------------------------------------------------------ CLI */

/** Runs the built CLI against the stub and keeps the requests it made. */
function cli(args) {
  const before = requests.length;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI_BIN, ...args], { env: { ...process.env, LINKTWIN_API_KEY: KEY, LINKTWIN_BASE_URL: BASE, NO_COLOR: "1" } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => (stdout += c.toString()));
    child.stderr.on("data", (c) => (stderr += c.toString()));
    child.stdin.end();
    child.on("close", (code) => resolve({ code, stdout, stderr, reqs: requests.slice(before) }));
  });
}

/** CLI commands with an id or a link in their arguments (ID is where it goes). */
const ID_COMMANDS = [
  ["collections", "get", "ID"],
  ["collections", "update", "ID", "--name", "x"],
  ["collections", "assign", "ID", "1"],
  ["collections", "delete", "ID", "--yes"],
  ["domains", "update", "ID", "--redirect-root", "https://example.com"],
  ["domains", "delete", "ID", "--yes"],
  ["pixels", "get", "ID"],
  ["pixels", "update", "ID", "--tag", "x"],
  ["pixels", "assign", "ID", "1"],
  ["pixels", "delete", "ID", "--yes"],
  ["qr", "get", "ID"],
  ["qr", "update", "ID", "--data", "x"],
  ["qr", "delete", "ID", "--yes"],
  ["tags", "update", "ID", "--name", "x"],
  ["tags", "delete", "ID", "--yes"],
  ["webhooks", "delete", "ID", "--yes"],
  ["webhooks", "test", "ID"],
];
const LINK_COMMANDS = [
  ["links", "get", "ID"],
  ["links", "update", "ID", "--note", "x"],
  ["links", "delete", "ID", "--yes"],
  ["stats", "link", "ID"],
];
const withId = (command, value) => command.map((a) => (a === "ID" ? value : a));

await step("CLI: the review's three commands are refused, nothing sent", async () => {
  for (const args of [
    ["links", "delete", "../../account?", "--yes"],
    ["domains", "delete", "../account?", "--yes"],
    ["links", "update", "../../account/settings?", "--note", "x"],
  ]) {
    const r = await cli(args);
    assert(r.code !== 0 && r.reqs.length === 0 && /is invalid for argument/.test(r.stderr), `linktwin ${args.join(" ")}: refused, nothing sent`);
  }
});

await step("CLI: every command that takes an id or a link refuses bad ones, nothing sent", async () => {
  const values = ["../../account?", "1/../../account", "%2e%2e", "1?x=1"];
  for (const command of [...ID_COMMANDS, ...LINK_COMMANDS]) {
    const wrong = [];
    for (const value of values) {
      const r = await cli(withId(command, value));
      if (r.code === 0 || r.reqs.length || !/is invalid for argument/.test(r.stderr)) wrong.push(show(value));
    }
    assert(wrong.length === 0, `linktwin ${withId(command, "<bad>").join(" ")}: refused${wrong.length ? `; NOT: ${wrong.join(", ")}` : ""}`);
  }
  let r = await cli(["domains", "delete", "abc", "--yes"]);
  assert(r.code !== 0 && r.reqs.length === 0 && r.stderr.includes("An id is a whole number"), "domains delete abc: says an id is a whole number");
  r = await cli(["links", "delete", "1e3", "--yes"]);
  assert(r.code !== 0 && r.reqs.length === 0, "links delete 1e3: refused (the API would read it as link 1000), nothing sent");
});

await step("CLI: good ids and links still work", async () => {
  let r = await cli(["links", "delete", "https://linktw.in/abc", "--yes"]);
  assert(r.code === 0 && r.reqs.length === 1 && r.reqs[0].method === "DELETE" && r.reqs[0].path === "/api/url/delete/https://linktw.in/abc", "links delete <short URL>: DELETE /api/url/delete/<short URL>");
  r = await cli(["stats", "link", "linktw.in/abc"]);
  assert(r.code === 0 && r.reqs[0]?.path === "/api/statistics/link/linktw.in/abc", "stats link linktw.in/abc: GET /api/statistics/link/linktw.in/abc");
  r = await cli(["domains", "delete", "5", "--yes"]);
  assert(r.code === 0 && r.reqs[0]?.method === "DELETE" && r.reqs[0].path === "/api/domain/5/delete", "domains delete 5: DELETE /api/domain/5/delete");
  r = await cli(["collections", "assign", "3", "1,2"]);
  assert(r.code === 0 && r.reqs[0]?.path === "/api/collection/3/links", "collections assign 3 1,2: POST /api/collection/3/links");
});

server.close();
console.log(`\n${failed === 0 ? "\x1b[32m" : "\x1b[31m"}${passed} passed, ${failed} failed\x1b[0m`);
process.exit(failed === 0 ? 0 : 1);
