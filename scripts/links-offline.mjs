// Offline tests for the 2026-11-12 link tools: bulk edit (preview, apply in chunks, undo),
// link tags and webhooks, in the client, the MCP server and the CLI.
//
// A stub LinkTwin API on 127.0.0.1 answers /api/urls/bulk/*, /api/tags, /api/tag/*,
// /api/webhooks* and the link endpoints that take tags, records every request, and the
// three packages are driven against it: the client directly, the MCP server in process,
// the CLI as a child process. No network, no real account.
//
//   npm run build && node scripts/links-offline.mjs     (npm run test:links)

import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { LinkTwinClient, LinkTwinApiError } from "../packages/client/dist/index.js";
import { createServer, EDITION } from "../packages/mcp/dist/index.js";
import { BULK_OPS, bulkChange, parseBulkOp, parseClickLimit, parseUtmMode } from "../packages/cli/dist/commands/links-bulk.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI_BIN = path.join(here, "..", "packages", "cli", "dist", "bin.js");
const KEY = "links-offline-key";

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
const throws = (fn, pattern) => {
  try {
    fn();
    return false;
  } catch (err) {
    return pattern ? pattern.test(err instanceof Error ? err.message : String(err)) : true;
  }
};
/** Deep equality where the order of an object's keys does not matter (a list's order does). */
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const noDashes = (text) => !text.includes("\u2014") && !/ \u2013 /.test(text);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/* ------------------------------------------------------------------ the stub's data */

const TAG = (id, extra = {}) => ({ id, name: "sale", color: "#dc2626", ...extra });
const LINK_TAGS = [TAG(3), TAG(4, { name: "summer", color: "#16a34a" })];
const link = (id) => ({ id, alias: `a${id}`, shorturl: `https://linktw.in/a${id}`, longurl: `https://example.com/${id}`, clicks: 2, uniqueclicks: 1, title: `Page ${id}`, description: null, display_title: null, custom_title: null, custom_description: null, metaimage: null, collections: [], pixels: [], tags: LINK_TAGS, date: "2026-11-10 10:00:00" });
/** The chunk size of each op (the contract). */
const CHUNK = { destination: 4, replace: 4, utm: 4, domain: 25, expiry: 25, clicklimit: 25, pixels_add: 25, pixels_remove: 25, collection_add: 100, collection_remove: 100, tags_add: 100, tags_remove: 100 };
const WEBHOOK = (id, extra = {}) => ({ id, name: "Zap", url: "https://example.com/hooks", events: ["link.created", "link.clicked"], filters: {}, status: "active", source: "api", failures: 0, disabled_reason: null, disabled_at: null, last_delivery_at: null, last_status: null, created_at: "2026-11-12T10:00:00+00:00", ...extra });
const EVENTS = [
  { event: "link.created", name: "New link", description: "A link was created.", sample: { link_id: 1 } },
  { event: "link.clicked", name: "Link clicked", description: "Someone clicked a link.", sample: { link_id: 1, country: "Italy" } },
];
/** What each bulk edit has left to undo, by edit id (31: a normal one; 55: one that never moves). */
let undo = {};
const resetUndo = () => (undo = { 31: 60, 55: 5 });
resetUndo();

/* ------------------------------------------------------------------ the stub API */

const requests = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function route(method, p, query, body) {
  const json = (data, status = 200) => [status, "application/json", JSON.stringify(data)];
  let m;

  /* links that take tags */
  if (method === "GET" && p === "/api/urls") return json({ error: 0, data: { result: 2, perpage: 15, currentpage: 1, nextpage: null, maxpage: 1, urls: [link(5), { ...link(6), tags: [] }] } });
  if (method === "POST" && p === "/api/url/add") return json({ error: 0, id: "77", shorturl: "https://linktw.in/new", title: "New", description: null, tags: (body.tags ?? []).map((t, i) => TAG(10 + i, { name: String(t) })) });
  if ((m = p.match(/^\/api\/url\/(\d+)\/update$/)) && method === "PUT") return json({ error: 0, id: Number(m[1]), shorturl: `https://linktw.in/a${m[1]}`, title: "Page", description: null, tags: [] });
  if ((m = p.match(/^\/api\/url\/(\d+)$/)) && method === "GET") return json({ error: 0, id: Number(m[1]), details: { ...link(Number(m[1])), domain: "linktw.in", note: null, pass: false, expiry: null, clicklimit: null, expirationredirect: null } });

  /* bulk edit */
  if (method === "POST" && p === "/api/urls/bulk/preview") {
    if (body.url === "https://slow.example") await sleep(300);
    const ids = body.ids ?? [];
    if (ids.length > 500) return json({ error: 1, message: "Select at most 500 links." });
    if (body.op === "domain" && !body.domain) return json({ error: 1, message: "Choose a domain." });
    // 901+: already like that; 666: cannot change.
    const changing = ids.filter((id) => id < 900 && id !== 666);
    const issues = ids.includes(666) ? [{ id: 666, short: "linktw.in/a666", message: "This link is locked." }] : [];
    return json({
      error: 0,
      data: {
        op: body.op,
        label: `Change: ${body.op}`,
        selected: ids.length,
        found: ids.length,
        changing: changing.length,
        unchanged: ids.filter((id) => id > 900).length,
        problems: issues.length,
        ids: changing,
        samples: changing.slice(0, 2).map((id) => ({ id, short: `linktw.in/a${id}`, title: `Page ${id}`, before: `https://example.com/${id}`, after: body.url ?? `https://example.com/${id}?utm_source=x` })),
        issues,
        chunk: CHUNK[body.op] ?? 4,
      },
    });
  }
  if (method === "POST" && p === "/api/urls/bulk/apply") {
    if (body.url === "https://slow.example") await sleep(300);
    const ids = body.ids ?? [];
    if (ids.length > (CHUNK[body.op] ?? 4)) return json({ error: 1, message: "Too many links in one step. Please try again." });
    if (body.domain === "bad.example") return json({ error: 1, message: "This domain is not yours." });
    if (body.url === "https://stop.example" && body.edit_id) return json({ error: 1, message: "This change can no longer be continued." });
    if (body.url === "https://malware.example") {
      return json({ error: 0, data: { edit_id: 0, changed: [], unchanged: [], failed: ids.map((id) => ({ id, short: `linktw.in/a${id}`, message: "This address is not safe." })), flagged: { url: body.url, source: "VirusTotal" } } });
    }
    const failedIds = ids.filter((id) => id === 3);
    const unchanged = ids.filter((id) => id === 4 && body.op !== "destination");
    return json({
      error: 0,
      data: {
        edit_id: body.edit_id ?? 31,
        changed: ids.filter((id) => !failedIds.includes(id) && !unchanged.includes(id)),
        unchanged,
        failed: failedIds.map((id) => ({ id, short: `linktw.in/a${id}`, message: "Not a valid URL." })),
        flagged: null,
      },
    });
  }
  if (method === "POST" && p === "/api/urls/bulk/undo") {
    const id = body.edit_id ?? 31;
    if (!(id in undo)) return json({ error: 1, message: "This change can no longer be undone." });
    if (id === 55) return json({ error: 0, message: "", data: { edit_id: 55, restored: 0, kept: 0, remaining: 5, done: false, issues: [] } });
    const restored = Math.min(25, undo[id]);
    const kept = undo[id] === 60 ? 1 : 0;
    undo[id] -= restored;
    const done = undo[id] === 0;
    return json({ error: 0, ...(done ? { message: "Undone." } : {}), data: { edit_id: id, restored: restored - kept, kept, remaining: undo[id], done, issues: kept ? [{ id: 8, short: "linktw.in/a8", message: "Edited since: kept the newer values." }] : [] } });
  }
  if (method === "GET" && p === "/api/urls/bulk/last") return json({ error: 0, data: { edit: { id: 31, op: "destination", label: "Change: destination", changed: 60, created_at: "2026-11-12 10:00:00", expires_at: "2026-11-13 10:00:00" } } });

  /* link tags */
  if (method === "GET" && p === "/api/tags") return json({ error: 0, data: { tags: LINK_TAGS.map((t) => ({ ...t, links: 9 })), colors: ["#dc2626", "#ea580c", "#ca8a04", "#16a34a", "#0d9488", "#2563eb", "#7c3aed", "#db2777"] } });
  if (method === "POST" && p === "/api/tag/add") return json({ error: 0, message: "Tag added.", data: { tag: TAG(12, { name: body.name, color: body.color ?? "#2563eb" }) } });
  if ((m = p.match(/^\/api\/tag\/(\d+)\/(update|delete)$/))) {
    if (m[1] === "999") return json({ error: 1, message: "Tag not found." }, 404);
    if (m[2] === "update" && method === "PUT") return json({ error: 0, message: "Tag saved.", data: { tag: TAG(Number(m[1]), { ...(body.name ? { name: body.name } : {}), ...(body.color ? { color: body.color } : {}) }) } });
    if (m[2] === "delete" && method === "DELETE") return json({ error: 0, message: "Tag deleted." });
  }

  /* webhooks */
  if (method === "GET" && p === "/api/webhooks") return json({ error: 0, data: { result: 2, limit: 25, webhooks: [WEBHOOK(7), WEBHOOK(8, { status: "disabled", disabled_reason: "Too many failures.", last_delivery_at: "2026-11-11T10:00:00+00:00", last_status: 500 })] } });
  if (method === "POST" && p === "/api/webhooks") {
    if ((body.events ?? []).includes("nope")) return json({ error: 1, message: "Unknown event: nope. See GET /api/webhooks/events." }, 422);
    return json({ error: 0, data: { ...WEBHOOK(9, { name: body.name ?? "", url: body.url, events: body.events, filters: body.filters ?? {} }), secret: "whsec_0123456789" } }, 201);
  }
  if (method === "GET" && p === "/api/webhooks/events") return json({ error: 0, data: { events: EVENTS } });
  if ((m = p.match(/^\/api\/webhooks\/events\/([a-z._]+)\/recent$/)) && method === "GET") return json({ error: 0, data: { event: m[1], sample: true, events: [{ link_id: 1 }] } });
  if ((m = p.match(/^\/api\/webhooks\/(\d+)(\/test)?$/))) {
    const id = Number(m[1]);
    if (id === 999) return json({ error: 1, message: "Webhook not found." }, 404);
    if (!m[2] && method === "GET") return json({ error: 0, data: WEBHOOK(id) });
    if (!m[2] && method === "DELETE") return json({ error: 0, message: "Webhook deleted." });
    if (m[2] && method === "POST") {
      if (id === 8) return json({ error: 1, data: { delivered: false, status: 500, duration_ms: 120 }, message: "HTTP 500 in 120 ms" });
      return json({ error: 0, data: { delivered: true, status: 200, duration_ms: 85 }, message: "HTTP 200 in 85 ms" });
    }
  }
  return [404, "text/html", "<html>Page not found</html>"];
}

const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", async () => {
    const url = new URL(req.url, "http://stub");
    let body;
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      body = { unparsed: raw };
    }
    const query = Object.fromEntries(url.searchParams);
    requests.push({ method: req.method, path: url.pathname, query, body, raw, headers: req.headers });
    const key = (req.headers.authorization ?? "").replace("Bearer ", "");
    const [status, type, out] = key === KEY ? await route(req.method, url.pathname, query, body) : [403, "application/json", JSON.stringify({ error: 1, message: "Invalid API key." })];
    if (res.destroyed) return;
    res.writeHead(status, { "Content-Type": type });
    res.end(out);
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;
const last = () => requests[requests.length - 1];
/** The requests made by `fn`. */
async function made(fn) {
  const before = requests.length;
  const value = await fn();
  return { value, reqs: requests.slice(before) };
}

/* ------------------------------------------------------------------ client */

const client = new LinkTwinClient({ apiKey: KEY, baseUrl: BASE });

await step("client: tags on links", async () => {
  await client.links.list({ tags: ["sale", 3], tags_mode: "all", limit: 5 });
  assert(last().path === "/api/urls" && last().query.tags === "sale,3" && last().query.tags_mode === "all" && last().query.limit === "5", "list: tags as one text with commas (?tags=sale,3), tags_mode");
  await client.links.list({ tags: "sale" });
  assert(last().query.tags === "sale" && last().query.tags_mode === undefined, "list: tags as a text passes as is");
  const created = await client.links.create({ url: "https://example.com", tags: ["sale", 4] });
  assert(last().method === "POST" && last().path === "/api/url/add" && same(last().body, { url: "https://example.com", tags: ["sale", 4] }) && created.tags?.length === 2, "create: tags in the body; the answer carries the tags");
  await client.links.update(5, { tags: null });
  assert(last().method === "PUT" && last().path === "/api/url/5/update" && last().raw === '{"tags":null}', "update: tags null clears them");
  const one = await client.links.get(5);
  assert(one.details.tags?.[0]?.name === "sale", "get: the link's tags");
});

await step("client: bulk edit", async () => {
  const preview = await client.links.bulkPreview([1, 2, 666, 901], { op: "utm", utm_source: "news", utm_mode: "add" });
  assert(last().method === "POST" && last().path === "/api/urls/bulk/preview" && same(last().body, { op: "utm", utm_source: "news", utm_mode: "add", ids: [1, 2, 666, 901] }), "bulkPreview: POST /api/urls/bulk/preview with the op, its fields and the ids");
  assert(preview.data.changing === 2 && same(preview.data.ids, [1, 2]) && preview.data.problems === 1 && preview.data.chunk === 4, "bulkPreview: the answer");

  await client.links.bulkApply([1, 2], { op: "destination", url: "https://new.example" });
  assert(last().path === "/api/urls/bulk/apply" && same(last().body, { op: "destination", url: "https://new.example", ids: [1, 2] }), "bulkApply: no edit_id on the first chunk");
  await client.links.bulkApply([5], { op: "destination", url: "https://new.example" }, 31);
  assert(last().body.edit_id === 31, "bulkApply: edit_id on the next ones");

  const progress = [];
  const { value: result, reqs } = await made(() => client.links.bulkEdit(range(1, 10), { op: "destination", url: "https://new.example" }, { onChunk: ({ done, total }) => progress.push(`${done}/${total}`) }));
  const applies = reqs.filter((r) => r.path === "/api/urls/bulk/apply");
  assert(reqs.length === 4 && reqs[0].path === "/api/urls/bulk/preview" && applies.length === 3, "bulkEdit: the preview, then three apply calls (chunk 4 of 10 links)");
  assert(same(applies.map((r) => r.body.ids), [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10]]), "bulkEdit: chunks of the preview's size, in order");
  assert(applies[0].body.edit_id === undefined && applies[1].body.edit_id === 31 && applies[2].body.edit_id === 31, "bulkEdit: the first answer's edit_id goes with every next chunk");
  assert(result.edit_id === 31 && same(result.changed, [1, 2, 4, 5, 6, 7, 8, 9, 10]) && result.failed.length === 1 && result.failed[0].id === 3 && result.flagged === null && result.stopped === null && same(result.skipped, []), "bulkEdit: changed and failed summed over the chunks");
  assert(result.preview.changing === 10 && result.label === "Change: destination" && same(progress, ["4/10", "8/10", "10/10"]), "bulkEdit: the preview, the label, onChunk after each chunk");

  const tagsRun = await made(() => client.links.bulkEdit(range(1, 150), { op: "tags_add", tags: ["sale", 4] }));
  const tagApplies = tagsRun.reqs.filter((r) => r.path === "/api/urls/bulk/apply");
  assert(tagApplies.length === 2 && tagApplies[0].body.ids.length === 100 && tagApplies[1].body.ids.length === 50 && same(tagApplies[1].body.tags, ["sale", 4]), "bulkEdit tags_add: chunks of 100, the tags in each");
  assert(tagsRun.value.unchanged.length === 1 && tagsRun.value.unchanged[0] === 4, "bulkEdit: unchanged ids summed too");

  const stopped = await made(() => client.links.bulkEdit(range(1, 10), { op: "destination", url: "https://stop.example" }));
  assert(stopped.reqs.length === 3 && stopped.value.stopped === "This change can no longer be continued." && same(stopped.value.skipped, [5, 6, 7, 8, 9, 10]) && stopped.value.edit_id === 31 && stopped.value.changed.length === 3, "bulkEdit: an error after the first chunk stops it: stopped, skipped, what changed stays");

  const err = await client.links.bulkEdit([1, 2], { op: "domain", domain: "bad.example" }).catch((e) => e);
  assert(err instanceof LinkTwinApiError && err.message === "This domain is not yours.", "bulkEdit: an error on the first chunk throws (nothing changed)");

  const flagged = await client.links.bulkEdit([1, 2], { op: "destination", url: "https://malware.example" });
  assert(flagged.flagged?.source === "VirusTotal" && flagged.failed.length === 2 && flagged.changed.length === 0 && flagged.edit_id === null, "bulkEdit: a flagged address: flagged, failed, no edit");

  const nothing = await made(() => client.links.bulkEdit([901, 902], { op: "domain", domain: "go.example" }));
  assert(nothing.reqs.length === 1 && nothing.value.edit_id === null && nothing.value.changed.length === 0 && nothing.value.unchanged.length === 0, "bulkEdit: nothing would change: no apply call");

  const refused = await client.links.bulkPreview(range(1, 501), { op: "destination", url: "https://x.example" }).catch((e) => e);
  assert(refused instanceof LinkTwinApiError && refused.message === "Select at most 500 links.", "bulkPreview over 500: the API's message");

  resetUndo();
  await client.links.bulkUndo();
  assert(last().path === "/api/urls/bulk/undo" && last().raw === "{}", "bulkUndo(): an empty body (the last change)");
  await client.links.bulkUndo(31);
  assert(last().raw === '{"edit_id":31}', "bulkUndo(31): edit_id");

  resetUndo();
  const all = await made(() => client.links.bulkUndoAll());
  assert(all.reqs.length === 3 && all.reqs[0].raw === "{}" && all.reqs[1].body.edit_id === 31 && all.reqs[2].body.edit_id === 31, "bulkUndoAll(): calls again while remaining, naming the change the first call found");
  assert(all.value.restored + all.value.kept === 60 && all.value.kept === 1 && all.value.remaining === 0 && all.value.done === true && all.value.calls === 3 && all.value.edit_id === 31 && all.value.issues.length === 1 && all.value.message === "Undone.", "bulkUndoAll: the totals");
  const stuck = await made(() => client.links.bulkUndoAll(55));
  assert(stuck.reqs.length === 1 && stuck.value.remaining === 5 && stuck.value.done === false, "bulkUndoAll: a call that moves nothing stops the loop (no endless calls)");

  const lastEdit = await client.links.bulkLast();
  assert(last().method === "GET" && last().path === "/api/urls/bulk/last" && lastEdit.data.edit.id === 31, "bulkLast: GET /api/urls/bulk/last");
});

await step("client: per-request timeout", async () => {
  const quick = new LinkTwinClient({ apiKey: KEY, baseUrl: BASE, timeout: 100 });
  const err = await quick.links.bulkPreview([1], { op: "destination", url: "https://slow.example" }).catch((e) => e);
  assert(err instanceof LinkTwinApiError && /timed out after 100ms/.test(err.message), "a slow preview: the client's own timeout (100 ms)");
  const ok = await quick.links.bulkApply([1], { op: "destination", url: "https://slow.example" });
  assert(ok.data.edit_id === 31, "a slow apply: the bulk timeout (120 s) instead");
});

await step("client: link tags", async () => {
  const list = await client.tags.list();
  assert(last().method === "GET" && last().path === "/api/tags" && list.data.tags[0].links === 9 && list.data.colors.length === 8, "list: GET /api/tags");
  await client.tags.create({ name: "autumn", color: "#ea580c" });
  assert(last().method === "POST" && last().path === "/api/tag/add" && same(last().body, { name: "autumn", color: "#ea580c" }), "create: POST /api/tag/add");
  await client.tags.update(4, { name: "winter" });
  assert(last().method === "PUT" && last().path === "/api/tag/4/update" && same(last().body, { name: "winter" }), "update: PUT /api/tag/4/update");
  await client.tags.delete("4");
  assert(last().method === "DELETE" && last().path === "/api/tag/4/delete", "delete: DELETE /api/tag/4/delete");
  const count = requests.length;
  let err = await client.tags.update("4/../../url/1", { name: "x" }).catch((e) => e);
  assert(err instanceof LinkTwinApiError && err.code === "invalid_id" && requests.length === count, "an id that is not a number: refused before any request");
  err = await client.tags.delete(999).catch((e) => e);
  assert(err instanceof LinkTwinApiError && err.message === "Tag not found." && err.status === 404, "an unknown tag: the API's message");
});

await step("client: webhooks", async () => {
  const list = await client.webhooks.list();
  assert(last().path === "/api/webhooks" && list.data.limit === 25 && list.data.webhooks.length === 2, "list: GET /api/webhooks");
  const one = await client.webhooks.get(7);
  assert(last().path === "/api/webhooks/7" && one.data.id === 7, "get: GET /api/webhooks/7");
  const created = await client.webhooks.create({ url: "https://example.com/in", events: ["link.created"], name: "Mine", filters: { link_ids: [1] } });
  assert(last().method === "POST" && last().path === "/api/webhooks" && same(last().body, { url: "https://example.com/in", events: ["link.created"], name: "Mine", filters: { link_ids: [1] } }) && created.data.secret === "whsec_0123456789", "create: POST /api/webhooks; HTTP 201 answers the webhook with its secret");
  const refused = await client.webhooks.create({ url: "https://example.com/in", events: ["nope"] }).catch((e) => e);
  assert(refused instanceof LinkTwinApiError && refused.status === 422 && refused.message.startsWith("Unknown event: nope."), "create refused (HTTP 422, error 1): throws with the API's message");
  const deleted = await client.webhooks.delete(7);
  assert(last().method === "DELETE" && last().path === "/api/webhooks/7" && deleted.message === "Webhook deleted.", "delete: DELETE /api/webhooks/7");
  const good = await client.webhooks.test(7);
  assert(last().method === "POST" && last().path === "/api/webhooks/7/test" && good.data.delivered === true && good.data.status === 200, "test: POST /api/webhooks/7/test, delivered");
  const bad = await client.webhooks.test(8);
  assert(bad.data.delivered === false && bad.data.status === 500 && bad.message === "HTTP 500 in 120 ms", "test: a failed delivery is an answer (delivered false), not a throw");
  const missing = await client.webhooks.test(999).catch((e) => e);
  assert(missing instanceof LinkTwinApiError && missing.status === 404, "test of an unknown webhook: throws (404)");
  const events = await client.webhooks.events();
  assert(last().path === "/api/webhooks/events" && events.data.events.length === 2, "events: GET /api/webhooks/events");
  const recent = await client.webhooks.recent("link.clicked", 5);
  assert(last().path === "/api/webhooks/events/link.clicked/recent" && last().query.limit === "5" && recent.data.sample === true, "recent: GET /api/webhooks/events/<event>/recent?limit=");
});

await step("CLI flag parsers", async () => {
  assert(BULK_OPS.length === 12 && parseBulkOp("pixels-add") === "pixels_add" && parseBulkOp("UTM") === "utm" && throws(() => parseBulkOp("delete"), /one of: destination/), "<op>: the 12 ops, dashes and capitals fine");
  assert(parseClickLimit("") === "" && parseClickLimit("0") === 0 && parseClickLimit("500") === 500 && throws(() => parseClickLimit("x")) && throws(() => parseClickLimit("-1")), '--clicklimit: a whole number, or "" to remove it');
  assert(parseUtmMode("Replace") === "replace" && throws(() => parseUtmMode("merge")), "--utm-mode: add or replace");
  assert(same(bulkChange("replace", { find: "http:", replace: "https:", matchCase: true }), { op: "replace", find: "http:", replace: "https:", match_case: true }), "bulkChange: the op's flags under the API's names");
  assert(same(bulkChange("utm", { utmMode: "replace", utmSource: "a", utmContent: "b" }), { op: "utm", utm_mode: "replace", utm_source: "a", utm_content: "b" }), "bulkChange utm");
  assert(throws(() => bulkChange("utm", { url: "https://x" }), /--url is for destination, not utm/) && throws(() => bulkChange("tags_add", { pixels: [1] }), /--pixels is for pixels_add or pixels_remove/), "bulkChange: a flag of another op is refused, naming its op");
});

/* ------------------------------------------------------------------ MCP */

const LINK_TOOLS = [
  "create_link", "list_links", "get_link", "update_link", "delete_link", "bulk_delete_links",
  "get_link_stats", "get_dashboard_stats", "get_detailed_stats", "get_day_trend",
  "list_collections", "get_collection", "create_collection", "update_collection", "add_links_to_collection", "delete_collection",
  "list_domains", "add_domain", "update_domain", "delete_domain",
  "list_pixels", "get_pixel", "create_pixel", "update_pixel", "delete_pixel", "assign_pixel_to_links",
  "list_qr_codes", "get_qr_code", "create_qr_code", "update_qr_code", "delete_qr_code",
  "get_account", "update_account_settings", "switch_workspace",
];
const NEW_TOOLS = ["preview_bulk_edit", "bulk_edit_links", "undo_bulk_edit", "list_link_tags", "create_link_tag", "update_link_tag", "delete_link_tag", "list_webhooks", "create_webhook", "delete_webhook", "test_webhook", "list_webhook_events"];
const TITLES = { preview_bulk_edit: "Preview a bulk edit", bulk_edit_links: "Bulk edit links", undo_bulk_edit: "Undo a bulk edit", list_link_tags: "List link tags", create_link_tag: "Create link tag", update_link_tag: "Update link tag", delete_link_tag: "Delete link tag", list_webhooks: "List webhooks", create_webhook: "Create webhook", delete_webhook: "Delete webhook", test_webhook: "Send a test event", list_webhook_events: "List webhook events" };

/** An MCP server in process (InMemoryTransport): its tools, instructions and call(). */
async function mcp() {
  const srv = createServer({ client: new LinkTwinClient({ apiKey: KEY, baseUrl: BASE }) });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await srv.connect(a);
  const c = new Client({ name: "links-offline", version: "1.0.0" });
  await c.connect(b);
  const { tools } = await c.listTools();
  const call = async (name, args) => {
    const res = await c.callTool({ name, arguments: args });
    const text = res.content?.[0]?.text ?? "";
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { isError: res.isError === true, text, json };
  };
  return { tools, byName: Object.fromEntries(tools.map((t) => [t.name, t])), instructions: c.getInstructions() ?? "", call, close: () => c.close() };
}

await step("MCP: the link tools are listed", async () => {
  const plain = await mcp();
  const names = plain.tools.map((t) => t.name);
  assert([...LINK_TOOLS, ...NEW_TOOLS].every((n) => names.includes(n)), `every link tool is listed (${LINK_TOOLS.length} + ${NEW_TOOLS.length} of 1.2.0)`);
  // With EDITION "public" it lists exactly these (edition.ts is an extension point that can add tools).
  assert(EDITION !== "public" || plain.tools.length === LINK_TOOLS.length + NEW_TOOLS.length, `edition ${EDITION}: ${plain.tools.length} tools`);
  assert(NEW_TOOLS.every((n) => plain.byName[n]?.title === TITLES[n]), "each new tool has its title from the contract");
  const hints = (n) => plain.byName[n]?.annotations ?? {};
  assert(["preview_bulk_edit", "list_link_tags", "list_webhooks", "list_webhook_events"].every((n) => hints(n).readOnlyHint === true), "readOnlyHint on the reads (preview_bulk_edit, list_link_tags, list_webhooks, list_webhook_events)");
  assert(["bulk_edit_links", "undo_bulk_edit", "create_link_tag", "update_link_tag", "delete_link_tag", "create_webhook", "delete_webhook", "test_webhook"].every((n) => hints(n).readOnlyHint === false && ["destructiveHint", "idempotentHint", "openWorldHint"].every((h) => typeof hints(n)[h] === "boolean")), "every tool that changes something states all four hints");
  assert(NEW_TOOLS.filter((n) => hints(n).destructiveHint === true).sort().join() === "bulk_edit_links,delete_link_tag,delete_webhook,test_webhook,undo_bulk_edit,update_link_tag", "destructiveHint on every write that changes, removes or delivers (1.3.0 rule), not on the creates");
  assert(NEW_TOOLS.filter((n) => hints(n).openWorldHint === true).sort().join() === "bulk_edit_links,create_webhook,test_webhook,undo_bulk_edit", "openWorldHint on the tools that reach an address outside the account");
  const d = (n) => plain.byName[n]?.description ?? "";
  assert(/undo_bulk_edit/.test(d("bulk_edit_links")) && /24 hours/.test(d("bulk_edit_links")) && /many links/.test(d("bulk_edit_links")) && /preview_bulk_edit/.test(d("bulk_edit_links")) && !/confirm/i.test(d("bulk_edit_links")), "bulk_edit_links: many links, preview first, undo for 24 hours, no confirm line");
  assert(/nothing|without changing/.test(d("preview_bulk_edit")) && /list_links/.test(d("preview_bulk_edit")), "preview_bulk_edit: changes nothing; ids from list_links");
  assert(/secret/.test(d("create_webhook")) && /only time/.test(d("create_webhook")) && /list_webhook_events/.test(d("create_webhook")), "create_webhook: the secret is shown once; events from list_webhook_events");
  assert(/cannot be undone/.test(d("delete_link_tag")) && /cannot be undone/.test(d("delete_webhook")), "the deletes say they cannot be undone");
  assert(["preview_bulk_edit", "bulk_edit_links", "undo_bulk_edit", "list_link_tags", "create_webhook"].every((w) => plain.instructions.includes(w)), "the instructions name bulk edit, tags and webhooks");
  const props = (n) => plain.byName[n]?.inputSchema?.properties ?? {};
  assert(props("list_links").tags && props("list_links").tags_mode?.enum?.join() === "any,all" && props("create_link").tags?.type === "array" && props("update_link").tags, "list_links takes tags and tags_mode; create_link and update_link take tags");
  assert(props("preview_bulk_edit").op?.enum?.length === 12 && props("preview_bulk_edit").ids?.maxItems === 500 && JSON.stringify(props("preview_bulk_edit")) === JSON.stringify(props("bulk_edit_links")), "preview and apply take the same input: ids (at most 500), op (12) and the op fields");
  const filters = props("create_webhook").filters?.properties ?? {};
  assert(filters.link_ids && filters.collection_ids && (EDITION !== "public" || Object.keys(filters).length === 2), "create_webhook filters: link_ids and collection_ids");
  const texts = [...LINK_TOOLS, ...NEW_TOOLS].map((n) => JSON.stringify(plain.byName[n] ?? {})).join("") + plain.instructions;
  assert(noDashes(texts), "no em dash or spaced en dash in any link tool or the instructions");
  await plain.close();
});

await step("MCP: each new link tool sends the right request", async () => {
  const s = await mcp();
  try {
    const cases = [
      ["preview_bulk_edit", { ids: [1, 2], op: "utm", utm_source: "news" }, [["POST", "/api/urls/bulk/preview", { ids: [1, 2], op: "utm", utm_source: "news" }]], (j) => j.data.changing === 2],
      ["list_link_tags", {}, [["GET", "/api/tags"]], (j) => j.data.tags.length === 2],
      ["create_link_tag", { name: "autumn", color: "#ea580c" }, [["POST", "/api/tag/add", { name: "autumn", color: "#ea580c" }]], (j) => j.data.tag.name === "autumn"],
      ["create_link_tag", { name: "plain" }, [["POST", "/api/tag/add", { name: "plain" }]], (j) => j.data.tag.id === 12],
      ["update_link_tag", { id: 4, name: "winter" }, [["PUT", "/api/tag/4/update", { name: "winter" }]], (j) => j.data.tag.name === "winter"],
      ["delete_link_tag", { id: "4" }, [["DELETE", "/api/tag/4/delete"]], (j) => j.message === "Tag deleted."],
      ["list_webhooks", {}, [["GET", "/api/webhooks"]], (j) => j.data.limit === 25],
      ["create_webhook", { url: "https://example.com/in", events: ["link.clicked"], name: "Mine", filters: { link_ids: [5], collection_ids: [2] } }, [["POST", "/api/webhooks", { url: "https://example.com/in", events: ["link.clicked"], name: "Mine", filters: { link_ids: [5], collection_ids: [2] } }]], (j) => j.data.secret === "whsec_0123456789"],
      ["delete_webhook", { id: 7 }, [["DELETE", "/api/webhooks/7"]], (j) => j.message === "Webhook deleted."],
      ["test_webhook", { id: 7 }, [["POST", "/api/webhooks/7/test"]], (j) => j.data.delivered === true],
      ["test_webhook", { id: 8 }, [["POST", "/api/webhooks/8/test"]], (j) => j.data.delivered === false && j.data.status === 500],
      ["list_webhook_events", {}, [["GET", "/api/webhooks/events"]], (j) => j.data.events[0].event === "link.created"],
      ["list_webhook_events", { event: "link.clicked", limit: 5 }, [["GET", "/api/webhooks/events/link.clicked/recent"]], (j) => j.data.event === "link.clicked"],
      ["list_links", { tags: ["sale", 3], tags_mode: "all" }, [["GET", "/api/urls"]], (j) => j.data.urls[0].tags.length === 2],
      ["create_link", { url: "https://example.com", tags: ["sale"] }, [["POST", "/api/url/add", { url: "https://example.com", tags: ["sale"] }]], (j) => j.id === "77"],
      ["update_link", { id: 5, tags: [] }, [["PUT", "/api/url/5/update", { tags: [] }]], (j) => j.id === 5],
    ];
    for (const [name, args, expected, check] of cases) {
      const before = requests.length;
      const r = await s.call(name, args);
      const reqs = requests.slice(before);
      const reqOk = reqs.length === expected.length && expected.every(([method, p, body], i) => reqs[i].method === method && reqs[i].path === p && (body === undefined ? reqs[i].raw === "" : same(reqs[i].body, body)));
      let ok = false;
      try {
        ok = !r.isError && r.json !== undefined && check(r.json);
      } catch {
        ok = false;
      }
      assert(reqOk && ok, `${name}: ${expected.map(([m, p]) => `${m} ${p}`).join(", ")}`);
    }
    const q = requests.filter((r) => r.path === "/api/urls").pop()?.query ?? {};
    assert(q.tags === "sale,3" && q.tags_mode === "all", "list_links: ?tags=sale,3&tags_mode=all");

    let before = requests.length;
    let r = await s.call("bulk_edit_links", { ids: range(1, 6), op: "destination", url: "https://new.example" });
    let reqs = requests.slice(before);
    assert(!r.isError && reqs.length === 3 && reqs[0].path === "/api/urls/bulk/preview" && same(reqs[1].body.ids, [1, 2, 3, 4]) && same(reqs[2].body.ids, [5, 6]) && reqs[2].body.edit_id === 31, "bulk_edit_links: the preview, then the chunks with the edit_id");
    assert(r.json?.edit_id === 31 && r.json.changed.length === 5 && r.json.failed[0].id === 3 && r.json.preview.changing === 6, "bulk_edit_links: the whole change's summary");

    resetUndo();
    before = requests.length;
    r = await s.call("undo_bulk_edit", {});
    reqs = requests.slice(before);
    assert(!r.isError && reqs.length === 3 && reqs.every((x) => x.path === "/api/urls/bulk/undo") && r.json?.done === true && r.json.restored + r.json.kept === 60, "undo_bulk_edit {}: the last change, every call until it is all back");
    resetUndo();
    r = await s.call("undo_bulk_edit", { edit_id: 31 });
    assert(!r.isError && requests[requests.length - 3].body.edit_id === 31, "undo_bulk_edit edit_id: that change");

    r = await s.call("preview_bulk_edit", { ids: [1], op: "domain" });
    assert(r.isError && r.text.includes("Choose a domain."), "a refused preview: isError with the API's message");
    r = await s.call("create_webhook", { url: "https://example.com/in", events: ["nope"] });
    assert(r.isError && r.text.includes("Unknown event: nope.") && r.text.includes("HTTP 422"), "a refused webhook: isError, the message and HTTP 422");
    r = await s.call("delete_link_tag", { id: 999 });
    assert(r.isError && r.text.includes("Tag not found."), "an unknown tag: not found");

    for (const [name, args, label] of [
      ["preview_bulk_edit", { ids: range(1, 501), op: "destination", url: "https://x.example" }, "more than 500 ids"],
      ["bulk_edit_links", { ids: [1], op: "delete" }, "an unknown op"],
      ["bulk_edit_links", { ids: [1] }, "no op"],
      ["bulk_edit_links", { ids: [], op: "utm", utm_source: "x" }, "no ids"],
      ["bulk_edit_links", { ids: [1], op: "clicklimit", clicklimit: -1 }, "a negative click limit"],
      ["create_webhook", { url: "https://example.com/in", events: [] }, "no events"],
      ["undo_bulk_edit", { edit_id: "x" }, "an edit id that is not a number"],
      ["update_link_tag", { id: "4/../1", name: "x" }, "a path in the tag id"],
      ["list_links", { tags_mode: "some" }, "a tags_mode other than any or all"],
    ]) {
      before = requests.length;
      r = await s.call(name, args);
      assert(r.isError && requests.length === before, `${label}: refused by the input schema, nothing sent`);
    }
  } finally {
    await s.close();
  }
});

/* ------------------------------------------------------------------ CLI */

let everything = "";

/** Runs the built CLI (asynchronously: the stub lives in this process) and keeps the requests it made. */
function cli(args) {
  const before = requests.length;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI_BIN, ...args], { env: { ...process.env, LINKTWIN_API_KEY: KEY, LINKTWIN_BASE_URL: BASE, NO_COLOR: "1" } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => (stdout += c.toString()));
    child.stderr.on("data", (c) => (stderr += c.toString()));
    child.stdin.end();
    child.on("close", (code) => {
      let json;
      try {
        json = JSON.parse(stdout);
      } catch {
        json = undefined;
      }
      everything += `${stdout}\n${stderr}\n`;
      const reqs = requests.slice(before);
      resolve({ code, stdout, stderr, json, reqs, req: reqs[reqs.length - 1] });
    });
  });
}
const one = (r, method, p) => r.reqs.length === 1 && r.req.method === method && r.req.path === p;

await step("CLI links bulk: preview without --yes, the change with --yes", async () => {
  let r = await cli(["links", "bulk", "destination", "--ids", "1,2,3,4,5,6", "--url", "https://new.example"]);
  assert(r.code === 0 && one(r, "POST", "/api/urls/bulk/preview") && same(r.req.body, { op: "destination", url: "https://new.example", ids: [1, 2, 3, 4, 5, 6] }), "without --yes: only the preview is asked");
  assert(r.stdout.includes("Bulk edit: Change: destination") && /Will change:\s+6/.test(r.stdout) && r.stdout.includes("https://example.com/1") && r.stdout.includes("Run it again with --yes to change these 6 links."), "the preview: counts, samples, and the line to add --yes");
  r = await cli(["links", "bulk", "destination", "--ids", "1,2,666", "--url", "https://new.example"]);
  assert(r.stdout.includes("This link is locked.") && /Cannot change:\s+1/.test(r.stdout), "the preview: the links that cannot change and why");
  r = await cli(["--json", "links", "bulk", "utm", "--ids", "1,2", "--utm-source", "news"]);
  assert(r.code === 0 && r.json?.data?.changing === 2 && r.reqs.length === 1, "--json without --yes: the preview's JSON");

  r = await cli(["links", "bulk", "destination", "--ids", "1,2,3,4,5,6", "--url", "https://new.example", "--yes"]);
  assert(r.reqs.length === 3 && r.reqs[0].path === "/api/urls/bulk/preview" && same(r.reqs[1].body.ids, [1, 2, 3, 4]) && same(r.reqs[2].body.ids, [5, 6]) && r.reqs[2].body.edit_id === 31, "--yes: the preview, then the chunks with the edit_id");
  assert(r.stdout.includes("Changed 5 links: Change: destination.") && /Failed:\s+1/.test(r.stdout) && r.stdout.includes("Not a valid URL.") && r.stdout.includes("linktwin links bulk-undo 31"), "--yes: changed, failed with why, the edit id and the undo command");
  assert(r.code === 1, "--yes with a failed link: exit 1");
  r = await cli(["--json", "links", "bulk", "pixels-add", "--ids", "5,6", "--pixels", "3,9", "--yes"]);
  assert(r.code === 0 && r.reqs.length === 2 && same(r.req.body, { op: "pixels_add", pixels: [3, 9], ids: [5, 6] }) && r.json?.edit_id === 31 && same(r.json?.changed, [5, 6]), "pixels-add --pixels --yes --json: op pixels_add, the summary as JSON");
  r = await cli(["links", "bulk", "tags_add", "--ids", "5,6", "--tags", "sale,4", "--yes"]);
  assert(r.code === 0 && same(r.req.body.tags, ["sale", 4]) && r.stdout.includes("Changed 2 links"), "tags_add --tags: names and ids");
  r = await cli(["links", "bulk", "replace", "--ids", "5", "--find", "http:", "--replace", "https:", "--match-case"]);
  assert(r.code === 0 && same(r.req.body, { op: "replace", find: "http:", replace: "https:", match_case: true, ids: [5] }), "replace --find --replace --match-case");
  r = await cli(["links", "bulk", "clicklimit", "--ids", "5", "--clicklimit", ""]);
  assert(r.code === 0 && r.req.body.clicklimit === "", 'clicklimit --clicklimit "": removes the limit');
  r = await cli(["links", "bulk", "utm", "--ids", "5", "--utm-mode", "replace", "--utm-source", "a", "--utm-medium", "b", "--utm-campaign", "c", "--utm-term", "d", "--utm-content", "e"]);
  assert(r.code === 0 && same(r.req.body, { op: "utm", utm_mode: "replace", utm_source: "a", utm_medium: "b", utm_campaign: "c", utm_term: "d", utm_content: "e", ids: [5] }), "utm: every --utm flag");
  r = await cli(["links", "bulk", "domain", "--ids", "901,902", "--domain", "go.example", "--yes"]);
  assert(r.code === 0 && r.reqs.length === 1 && r.stdout.includes("None of these links would change: nothing was sent."), "--yes when nothing would change: only the preview");
  r = await cli(["links", "bulk", "destination", "--ids", "1,2", "--url", "https://malware.example", "--yes"]);
  assert(r.code === 1 && r.stdout.includes("No link changed.") && r.stdout.includes("! A security check stopped this address: https://malware.example (VirusTotal)"), "a flagged address: said, exit 1");
  r = await cli(["links", "bulk", "destination", "--ids", "1,2,3,4,5,6", "--url", "https://stop.example", "--yes"]);
  assert(r.code === 1 && r.stdout.includes("! Stopped part way: This change can no longer be continued. 2 links were not changed.") && r.stdout.includes("linktwin links bulk-undo 31"), "stopped part way: says so, what was not changed, still the undo command");
  r = await cli(["links", "bulk", "domain", "--ids", "5", "--domain", "bad.example", "--yes"]);
  assert(r.code === 1 && r.stderr.includes("This domain is not yours."), "the first chunk refused: the API's message, exit 1");

  for (const [args, what, label] of [
    [["utm", "--ids", "1", "--url", "https://x.example"], "--url is for destination, not utm", "a flag of another op"],
    [["explode", "--ids", "1"], "What to change is one of", "an unknown op"],
    [["destination", "--url", "https://x.example"], "--ids", "no --ids"],
    [["destination", "--ids", "1,x", "--url", "https://x.example"], "Invalid id", "an id that is not a number"],
    [["clicklimit", "--ids", "1", "--clicklimit", "lots"], "--clicklimit is a whole number", "a click limit that is not a number"],
    [["utm", "--ids", "1", "--utm-mode", "merge"], "--utm-mode is add or replace", "an unknown --utm-mode"],
  ]) {
    r = await cli(["links", "bulk", ...args]);
    assert(r.code === 1 && r.reqs.length === 0 && r.stderr.includes(what), `links bulk with ${label}: refused, nothing sent`);
  }
});

await step("CLI links bulk-undo", async () => {
  resetUndo();
  let r = await cli(["links", "bulk-undo"]);
  assert(r.code === 0 && r.reqs.length === 3 && r.reqs[0].raw === "{}" && r.reqs[2].body.edit_id === 31, "bulk-undo: the last change, every call until it is all back");
  assert(r.stdout.includes("Undone. 59 links put back.") && r.stdout.includes("1 link was edited since and kept the newer values.") && r.stdout.includes("Edited since: kept the newer values."), "bulk-undo: how many came back, which kept their newer values");
  resetUndo();
  r = await cli(["--json", "links", "bulk-undo", "31"]);
  assert(r.code === 0 && r.reqs[0].body.edit_id === 31 && r.json?.done === true && r.json?.calls === 3, "bulk-undo 31 --json");
  r = await cli(["links", "bulk-undo", "55"]);
  assert(r.code === 1 && r.reqs.length === 1 && r.stdout.includes("! 5 links are left: run it again."), "bulk-undo that moves nothing: stops, says what is left, exit 1");
  r = await cli(["links", "bulk-undo", "x"]);
  assert(r.code === 1 && r.reqs.length === 0, "bulk-undo x: refused");
});

await step("CLI links: tags on create, update, list, get", async () => {
  let r = await cli(["links", "list", "--tags", "sale,3", "--all-tags"]);
  assert(r.code === 0 && one(r, "GET", "/api/urls") && r.req.query.tags === "sale,3" && r.req.query.tags_mode === "all" && /Tags/.test(r.stdout) && r.stdout.includes("sale, summer"), "list --tags --all-tags: the filter, a Tags column");
  r = await cli(["links", "list", "--all-tags"]);
  assert(r.code === 1 && r.reqs.length === 0 && r.stderr.includes("--all-tags goes with --tags"), "list --all-tags alone: refused");
  r = await cli(["links", "create", "https://example.com", "--tags", "sale,summer"]);
  assert(r.code === 0 && same(r.req.body, { url: "https://example.com", tags: ["sale", "summer"] }), "create --tags");
  r = await cli(["links", "update", "5", "--tags", ""]);
  assert(r.code === 0 && one(r, "PUT", "/api/url/5/update") && r.req.raw === '{"tags":[]}', 'update --tags "": removes them');
  r = await cli(["links", "get", "5"]);
  assert(r.code === 0 && /Tags:\s+sale, summer/.test(r.stdout), "get: the tags");
});

await step("CLI tags", async () => {
  let r = await cli(["tags", "list"]);
  assert(r.code === 0 && one(r, "GET", "/api/tags") && /3\s+sale\s+#dc2626\s+9/.test(r.stdout) && r.stdout.includes("Colors: #dc2626"), "tags list: a table and the colors");
  r = await cli(["tags", "create", "autumn", "--color", "#ea580c"]);
  assert(r.code === 0 && one(r, "POST", "/api/tag/add") && same(r.req.body, { name: "autumn", color: "#ea580c" }) && r.stdout.includes("Tag added."), "tags create --color");
  r = await cli(["--json", "tags", "create", "plain"]);
  assert(r.code === 0 && same(r.req.body, { name: "plain" }) && r.json?.data?.tag?.id === 12, "tags create --json");
  r = await cli(["tags", "update", "4", "--name", "winter"]);
  assert(r.code === 0 && one(r, "PUT", "/api/tag/4/update") && same(r.req.body, { name: "winter" }), "tags update --name");
  r = await cli(["tags", "update", "4"]);
  assert(r.code === 1 && r.reqs.length === 0 && r.stderr.includes("--name or --color"), "tags update with nothing to change: refused");
  r = await cli(["tags", "delete", "4"]);
  assert(r.code === 1 && r.reqs.length === 0 && r.stderr.includes("--yes"), "tags delete without --yes: refused, nothing sent");
  r = await cli(["tags", "delete", "4", "--yes"]);
  assert(r.code === 0 && one(r, "DELETE", "/api/tag/4/delete") && r.stdout.includes("Tag deleted."), "tags delete --yes");
  r = await cli(["tags", "delete", "999", "--yes"]);
  assert(r.code === 1 && r.stderr.includes("Tag not found."), "tags delete of an unknown tag: the API's message");
});

await step("CLI webhooks", async () => {
  let r = await cli(["webhooks", "list"]);
  assert(r.code === 0 && one(r, "GET", "/api/webhooks") && r.stdout.includes("disabled: Too many failures.") && r.stdout.includes("500 at 2026-11-11") && r.stdout.includes("2 of at most 25"), "webhooks list: status, last delivery, the limit");
  r = await cli(["webhooks", "create", "--url", "https://example.com/in", "--events", "link.created, link.clicked", "--name", "Zap", "--links", "1,2", "--collections", "3"]);
  assert(r.code === 0 && one(r, "POST", "/api/webhooks") && same(r.req.body, { url: "https://example.com/in", events: ["link.created", "link.clicked"], name: "Zap", filters: { link_ids: [1, 2], collection_ids: [3] } }), "webhooks create: url, events, name and filters");
  assert(r.stdout.includes("whsec_0123456789") && r.stdout.includes("not shown again"), "webhooks create: the secret, once, and to keep it");
  r = await cli(["--json", "webhooks", "create", "--url", "https://example.com/in", "--events", "link.created"]);
  assert(r.code === 0 && same(r.req.body, { url: "https://example.com/in", events: ["link.created"] }) && r.json?.data?.secret === "whsec_0123456789", "webhooks create --json");
  r = await cli(["webhooks", "create", "--url", "https://example.com/in", "--events", "nope"]);
  assert(r.code === 1 && r.stderr.includes("Unknown event: nope.") && r.stderr.includes("HTTP 422"), "webhooks create refused: the API's message, exit 1");
  r = await cli(["webhooks", "create", "--url", "https://example.com/in"]);
  assert(r.code === 1 && r.reqs.length === 0 && r.stderr.includes("--events"), "webhooks create without --events: refused");
  r = await cli(["webhooks", "create", "--url", "https://example.com/in", "--events", " , "]);
  assert(r.code === 1 && r.reqs.length === 0 && r.stderr.includes("at least one event"), "webhooks create with empty --events: refused");
  r = await cli(["webhooks", "delete", "7"]);
  assert(r.code === 1 && r.reqs.length === 0 && r.stderr.includes("--yes"), "webhooks delete without --yes: refused");
  r = await cli(["webhooks", "delete", "7", "--yes"]);
  assert(r.code === 0 && one(r, "DELETE", "/api/webhooks/7") && r.stdout.includes("Webhook deleted."), "webhooks delete --yes");
  r = await cli(["webhooks", "test", "7"]);
  assert(r.code === 0 && one(r, "POST", "/api/webhooks/7/test") && r.stdout.includes("Delivered: HTTP 200 in 85 ms"), "webhooks test: delivered");
  r = await cli(["webhooks", "test", "8"]);
  assert(r.code === 1 && r.stderr.includes("Not delivered: HTTP 500 in 120 ms") && /HTTP status:\s+500/.test(r.stdout), "webhooks test not delivered: says so, exit 1");
  r = await cli(["webhooks", "events"]);
  assert(r.code === 0 && one(r, "GET", "/api/webhooks/events") && /link\.clicked\s+Link clicked/.test(r.stdout), "webhooks events: a table");
});

await step("CLI help and copy", async () => {
  let r = await cli(["--help"]);
  assert(r.code === 0 && /^ {2}tags /m.test(r.stdout) && /^ {2}webhooks /m.test(r.stdout), "linktwin --help lists tags and webhooks");
  r = await cli(["links", "--help"]);
  assert(/^ {2}bulk /m.test(r.stdout) && /^ {2}bulk-undo /m.test(r.stdout), "links --help lists bulk and bulk-undo");
  const missing = [];
  for (const c of [["links", "bulk"], ["links", "bulk-undo"], ["tags", "list"], ["tags", "create"], ["tags", "update"], ["tags", "delete"], ["webhooks", "list"], ["webhooks", "create"], ["webhooks", "delete"], ["webhooks", "test"], ["webhooks", "events"]]) {
    const h = await cli([...c, "--help"]);
    if (h.code !== 0 || !/\nExamples?:\n {2}\$ linktwin /.test(h.stdout)) missing.push(c.join(" "));
  }
  assert(missing.length === 0, `every new command's help has an example${missing.length ? ` (missing: ${missing.join(", ")})` : ""}`);
  r = await cli(["links", "bulk", "--help"]);
  assert(["--url", "--find", "--replace", "--match-case", "--utm-mode", "--utm-source", "--utm-medium", "--utm-campaign", "--utm-term", "--utm-content", "--domain", "--expiry", "--clicklimit", "--pixels", "--collection", "--tags", "--yes"].every((f) => r.stdout.includes(f)), "links bulk --help: every op flag of the contract");
  r = await cli(["--version"]);
  assert(r.code === 0 && /^\d+\.\d+\.\d+\n$/.test(r.stdout), "linktwin --version still prints the version");
  assert(noDashes(everything), "no em dash or spaced en dash in anything the CLI printed");
});

server.closeAllConnections();
server.close();
console.log(`\n${failed === 0 ? "\x1b[32m" : "\x1b[31m"}${passed} passed, ${failed} failed\x1b[0m`);
process.exit(failed > 0 ? 1 : 0);
