// End-to-end smoke test for the `linktwin` CLI against a live LinkTwin API.
//
// Spawns the built CLI (packages/cli/dist/bin.js) and drives one real round-trip
// per command group plus the guard/error paths. Proves the CLI *wires* flags to
// the client and renders output/exit codes correctly — the deep API behaviour is
// already covered by scripts/integration-test.mjs (the shared client).
//
//   LINKTWIN_API_KEY=... LINKTWIN_BASE_URL=https://linktw.in node scripts/cli-smoke.mjs
//
// Both are required: it runs against the account and the site you name, never a default.
// Set LINKTWIN_FREE_API_KEY too to additionally probe free-plan gating (optional).
// Creates real links/collections/pixels/qr and deletes them again on the way out.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const apiKey = process.env.LINKTWIN_API_KEY;
const baseUrl = process.env.LINKTWIN_BASE_URL;
const freeKey = process.env.LINKTWIN_FREE_API_KEY;
if (!apiKey || !baseUrl) {
  console.error(
    "Set LINKTWIN_API_KEY and LINKTWIN_BASE_URL (e.g. https://linktw.in), and optionally LINKTWIN_FREE_API_KEY. " +
      "This test creates and deletes real data in that account.",
  );
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(here, "..", "packages", "cli", "dist", "bin.js");
const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

let passed = 0;
let failed = 0;
const cleanup = []; // { args } to run (best-effort) at the end

function assert(cond, label) {
  if (cond) {
    passed++;
    console.log(`  \x1b[32m✓\x1b[0m ${label}`);
  } else {
    failed++;
    console.log(`  \x1b[31m✗\x1b[0m ${label}`);
  }
}

/** Run the CLI. Defaults to PRO key + --json. Returns { code, stdout, stderr, json }. */
function cli(args, { key = apiKey, json = true, base = baseUrl } = {}) {
  const argv = json ? ["--json", ...args] : args;
  const res = spawnSync("node", [BIN, ...argv], {
    encoding: "utf8",
    env: { ...process.env, LINKTWIN_API_KEY: key ?? "", LINKTWIN_BASE_URL: base },
  });
  let parsed;
  if (json) {
    try {
      parsed = JSON.parse(res.stdout);
    } catch {
      parsed = undefined;
    }
  }
  return { code: res.status, stdout: res.stdout, stderr: res.stderr, json: parsed };
}

function step(name, fn) {
  console.log(`\n\x1b[1m${name}\x1b[0m`);
  try {
    fn();
  } catch (err) {
    failed++;
    console.log(`  \x1b[31m✗ threw:\x1b[0m ${err instanceof Error ? err.message : String(err)}`);
  }
}

const ok = (r) => r.code === 0 && r.json && (r.json.error === 0 || r.json.error === "0");

/* ------------------------------- auth/account ------------------------------ */

step("whoami", () => {
  const r = cli(["whoami"]);
  assert(ok(r), "exit 0 + success flag");
  assert(typeof r.json?.data?.email === "string", `email present (${r.json?.data?.email})`);
});

step("config (no network)", () => {
  const r = cli(["config"], { json: false });
  assert(r.code === 0, "exit 0");
  assert(r.stdout.includes("Env LINKTWIN_API_KEY"), "reports env key source");
});

/* ---------------------------------- links ---------------------------------- */

let linkId;
const alias = `clismoke-${suffix}`;

step("links create", () => {
  const r = cli(["links", "create", "https://example.com/cli-smoke", "--custom", alias, "--note", "cli smoke"]);
  assert(ok(r), "exit 0 + success flag");
  linkId = r.json?.id;
  assert(linkId != null, `returned id (${linkId})`);
  assert(String(r.json?.shorturl ?? "").includes(alias), "short URL contains alias");
  if (linkId != null) cleanup.push(["links", "delete", String(linkId), "--yes"]);
});

step("links create (pretty output)", () => {
  const r = cli(["links", "create", `https://example.com/cli-pretty-${suffix}`], { json: false });
  assert(r.code === 0, "exit 0");
  assert(r.stdout.includes("Created"), "prints Created …");
  const m = r.stdout.match(/ID:\s*(\d+)/);
  if (m) cleanup.push(["links", "delete", m[1], "--yes"]);
});

step("links list", () => {
  const r = cli(["links", "list", "--limit", "5"]);
  assert(ok(r), "exit 0 + success flag");
  assert(Array.isArray(r.json?.data?.urls), "data.urls is an array");
});

step("links get", () => {
  const r = cli(["links", "get", String(linkId)]);
  assert(ok(r), "exit 0 + success flag");
  assert(r.json?.details?.alias === alias, "details.alias matches created alias");
});

step("links update", () => {
  const r = cli(["links", "update", String(linkId), "--note", "cli smoke edited"]);
  assert(ok(r), "exit 0 + success flag");
});

/* ---------------------------------- stats ---------------------------------- */

step("stats link / dashboard / detailed / trend", () => {
  assert(ok(cli(["stats", "link", String(linkId)])), "stats link exit 0");
  assert(ok(cli(["stats", "dashboard"])), "stats dashboard exit 0");
  assert(ok(cli(["stats", "detailed", "--range", "7d"])), "stats detailed exit 0");
  assert(ok(cli(["stats", "trend", "--period", "1w"])), "stats trend exit 0");
});

/* ------------------------------- collections ------------------------------- */

let collId;
step("collections create / list / assign / delete", () => {
  const name = `clismoke-col-${suffix}`;
  const c = cli(["collections", "create", name, "--description", "smoke"]);
  assert(ok(c), "create exit 0");
  collId = c.json?.id;
  assert(collId != null, `returned id (${collId})`);
  if (collId != null) cleanup.push(["collections", "delete", String(collId), "--yes"]);

  const l = cli(["collections", "list", "--limit", "50"]);
  assert(ok(l), "list exit 0");

  if (collId != null && linkId != null) {
    const a = cli(["collections", "assign", String(collId), String(linkId)]);
    assert(ok(a), "assign link exit 0");
  }
});

/* ---------------------------------- pixels --------------------------------- */

step("pixels create / get / delete", () => {
  const p = cli(["pixels", "create", "--type", "fbpixel", "--name", `clismoke-px-${suffix}`, "--tag", "1234567890"]);
  assert(ok(p), "create exit 0");
  const pid = p.json?.id;
  assert(pid != null, `returned id (${pid})`);
  if (pid != null) {
    assert(ok(cli(["pixels", "get", String(pid)])), "get exit 0");
    assert(ok(cli(["pixels", "delete", String(pid), "--yes"])), "delete exit 0");
  }
});

/* ------------------------------------ qr ----------------------------------- */

step("qr create / get / delete", () => {
  const q = cli(["qr", "create", "--type", "link", "--data", "https://example.com/cli-qr"]);
  assert(ok(q), "create exit 0");
  const qid = q.json?.id;
  assert(qid != null, `returned id (${qid})`);
  if (qid != null) {
    assert(ok(cli(["qr", "get", String(qid)])), "get exit 0");
    assert(ok(cli(["qr", "delete", String(qid), "--yes"])), "delete exit 0");
  }
});

/* --------------------------------- domains --------------------------------- */

step("domains list (read-only)", () => {
  const r = cli(["domains", "list"]);
  assert(ok(r), "exit 0 + success flag");
  assert(Array.isArray(r.json?.data?.domains), "data.domains is an array");
});

/* ----------------------------- guards / errors ----------------------------- */

step("guard: delete without --yes refuses (exit 1)", () => {
  const r = cli(["links", "delete", String(linkId)], { json: false });
  assert(r.code === 1, "exit 1");
  assert(/Refusing to delete/i.test(r.stderr), "stderr explains the refusal");
});

step("guard: update with no fields refuses (exit 1)", () => {
  const r = cli(["links", "update", String(linkId)], { json: false });
  assert(r.code === 1, "exit 1");
  assert(/Nothing to update/i.test(r.stderr), "stderr asks for a field");
});

step("guard: --data invalid JSON refuses (exit 1)", () => {
  const r = cli(["links", "create", "https://example.com/x", "--data", "not-json"], { json: false });
  assert(r.code === 1, "exit 1");
  assert(/not valid JSON/i.test(r.stderr), "stderr names the bad --data");
});

step("guard: missing required option refuses (exit non-zero)", () => {
  const r = cli(["pixels", "create", "--type", "fbpixel"], { json: false });
  assert(r.code !== 0, "non-zero exit");
  assert(/required/i.test(r.stderr), "stderr names the missing required option");
});

step("guard: missing API key refuses (exit 1)", () => {
  const r = cli(["links", "list"], { key: "", json: false });
  assert(r.code === 1, "exit 1");
  assert(/No API key found/i.test(r.stderr), "stderr tells you to log in");
});

step("guard: bad API key is an auth error (exit 1)", () => {
  const r = cli(["whoami"], { key: "deadbeefdeadbeefdeadbeefdeadbeef", json: false });
  assert(r.code === 1, "exit 1");
  assert(r.stderr.includes("✗"), "stderr shows an error");
});

/* ------------------------- optional: free-plan probe ----------------------- */

if (freeKey) {
  step("free plan: whoami works (informational)", () => {
    const r = cli(["whoami"], { key: freeKey });
    assert(ok(r), "free user whoami exit 0");
    console.log(`    \x1b[2mfree plan: ${r.json?.data?.current_plan}\x1b[0m`);
  });
}

/* --------------------------------- cleanup --------------------------------- */

console.log(`\n\x1b[1mcleanup\x1b[0m`);
for (const args of cleanup) {
  const r = cli(args);
  console.log(`  ${ok(r) ? "\x1b[32m✓\x1b[0m" : "\x1b[33m·\x1b[0m"} ${args.join(" ")}`);
}

console.log(`\n${failed === 0 ? "\x1b[32m" : "\x1b[31m"}${passed} passed, ${failed} failed\x1b[0m`);
process.exit(failed > 0 ? 1 : 0);
