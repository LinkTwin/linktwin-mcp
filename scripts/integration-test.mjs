// End-to-end integration test for @linktwin/client against a live LinkTwin API.
//
//   LINKTWIN_API_KEY=... LINKTWIN_BASE_URL=https://linktw.in node scripts/integration-test.mjs
//
// Both are required: it runs against the account and the site you name, never a default.
//
// Exercises a full CRUD round-trip for links, collections, pixels and QR codes,
// reads stats and account info, and checks error paths. Cleans up after itself.

import { LinkTwinClient, LinkTwinApiError } from "../packages/client/dist/index.js";

const apiKey = process.env.LINKTWIN_API_KEY;
const baseUrl = process.env.LINKTWIN_BASE_URL;
if (!apiKey || !baseUrl) {
  console.error(
    "Set LINKTWIN_API_KEY and LINKTWIN_BASE_URL (e.g. https://linktw.in). This test creates and deletes real data in that account.",
  );
  process.exit(2);
}

const client = new LinkTwinClient({ apiKey, baseUrl });
const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

let passed = 0;
let failed = 0;
const cleanup = [];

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
    console.log(`  \x1b[31m✗ threw:\x1b[0m ${err instanceof Error ? err.message : String(err)}`);
  }
}

await step("account.get", async () => {
  const res = await client.account.get();
  assert(res.error === 0 || res.error === "0", "error flag is success");
  assert(typeof res.data.email === "string" && res.data.email.length > 0, `email present (${res.data.email})`);
});

let linkId;
let shortUrl;
const alias = `mcptest-${suffix}`;

await step("links.create (with targeting + UTM params)", async () => {
  const res = await client.links.create({
    url: "https://example.com/integration-test",
    custom: alias,
    note: "integration test link",
    display_title: "Integration Test",
    parameters: [{ name: "utm_source", value: "linktwin-cli-test" }],
    geotarget: [{ location: "Canada", link: "https://example.ca" }],
  });
  assert(res.error === 0, "error flag is success");
  assert(/^\d+$/.test(String(res.id)), `returned numeric id (${res.id})`);
  assert(typeof res.shorturl === "string", `returned shorturl (${res.shorturl})`);
  linkId = res.id;
  shortUrl = res.shorturl;
  if (linkId) cleanup.push(() => client.links.delete(linkId).catch(() => {}));
});

await step("links.list (search for the new alias)", async () => {
  const res = await client.links.list({ search: alias, limit: 5 });
  assert(res.error === 0 || res.error === "0", "error flag is success");
  const found = res.data.urls.some((u) => u.id === linkId || u.alias === alias);
  assert(found, "created link appears in list results");
});

await step("links.get (by id)", async () => {
  const res = await client.links.get(linkId);
  assert(res.error === 0, "error flag is success");
  assert(res.details.longurl.includes("integration-test"), "destination matches");
  assert(res.details.display_title === "Integration Test", "display_title matches");
});

await step("links.get (by short URL)", async () => {
  const res = await client.links.get(shortUrl);
  assert(res.error === 0, `lookup by full short URL works (id ${res.details.id})`);
});

await step("links.update (change display_title)", async () => {
  const res = await client.links.update(linkId, { display_title: "Updated Title", note: "updated" });
  assert(res.error === 0, "update returns success");
  const after = await client.links.get(linkId);
  assert(after.details.display_title === "Updated Title", "display_title was updated");
});

await step("stats.link", async () => {
  const res = await client.stats.link(linkId);
  assert(res.error === 0 || res.error === "0", "stats returns success");
  assert(typeof res.data === "object" && res.data !== null, "stats data object present");
});

let collectionId;
await step("collections create / assign / get / delete", async () => {
  const created = await client.collections.create({ name: `mcptest-col-${suffix}`, description: "test" });
  assert(created.error === 0, `collection created (id ${created.id})`);
  collectionId = created.id;
  if (collectionId) cleanup.push(() => client.collections.delete(collectionId).catch(() => {}));

  const assigned = await client.collections.assignLinks(collectionId, { add: [Number(linkId)] });
  assert(
    assigned.error === 0 && assigned.added.map(String).includes(String(linkId)),
    "link assigned to collection",
  );

  const items = await client.collections.get(collectionId);
  assert(items.error === 0 || items.error === "0", "collection items fetched");

  const del = await client.collections.delete(collectionId);
  assert(del.error === 0, "collection deleted");
  collectionId = undefined;
});

let pixelId;
await step("pixels create / list / delete", async () => {
  const created = await client.pixels.create({ type: "fbpixel", name: `mcptest-px-${suffix}`, tag: "123456789012345" });
  assert(created.error === 0, `pixel created (id ${created.id})`);
  pixelId = created.id;
  if (pixelId) cleanup.push(() => client.pixels.delete(pixelId).catch(() => {}));

  const list = await client.pixels.list({ limit: 50 });
  assert(list.error === 0 || list.error === "0", "pixels listed");

  const del = await client.pixels.delete(pixelId);
  assert(del.error === 0, "pixel deleted");
  pixelId = undefined;
});

let qrId;
await step("qr create / get / delete", async () => {
  const created = await client.qr.create({ type: "link", data: "https://example.com/qr-test" });
  assert(created.error === 0, `qr created (id ${created.id})`);
  qrId = created.id;
  if (qrId) cleanup.push(() => client.qr.delete(qrId).catch(() => {}));

  const got = await client.qr.get(qrId);
  assert(got.error === 0, "qr fetched");

  const del = await client.qr.delete(qrId);
  assert(del.error === 0, "qr deleted");
  qrId = undefined;
});

await step("domains.list", async () => {
  const res = await client.domains.list();
  assert(res.error === 0 || res.error === "0", "domains listed");
  assert(Array.isArray(res.data.domains), `domains array present (${res.data.domains.length})`);
});

await step("links.delete (cleanup primary link)", async () => {
  const res = await client.links.delete(linkId);
  assert(res.error === 0, "link deleted");
  linkId = undefined;
});

await step("error path: invalid API key -> auth error", async () => {
  const bad = new LinkTwinClient({ apiKey: "definitely-not-a-valid-key", baseUrl });
  try {
    await bad.account.get();
    assert(false, "should have thrown");
  } catch (err) {
    assert(err instanceof LinkTwinApiError, "throws LinkTwinApiError");
    assert(err instanceof LinkTwinApiError && err.isAuthError, `flagged as auth error (HTTP ${err.status})`);
  }
});

await step("error path: get nonexistent link -> error", async () => {
  try {
    await client.links.get(999999999);
    assert(false, "should have thrown");
  } catch (err) {
    assert(err instanceof LinkTwinApiError, `throws LinkTwinApiError (${err.message})`);
  }
});

// Best-effort cleanup of anything left behind.
for (const fn of cleanup) {
  try {
    await fn();
  } catch {
    /* ignore */
  }
}

console.log(`\n\x1b[1mResult:\x1b[0m ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
