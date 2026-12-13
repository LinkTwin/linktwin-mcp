// Smoke test for the LinkTwin MCP server: speaks JSON-RPC over stdio,
// runs the initialize handshake, lists tools and exercises a create/list/delete
// cycle through tools/call.
//
//   LINKTWIN_API_KEY=... LINKTWIN_BASE_URL=https://linktw.in node scripts/mcp-smoke.mjs
//
// Both are required: it runs against the account and the site you name, never a default.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const apiKey = process.env.LINKTWIN_API_KEY;
const baseUrl = process.env.LINKTWIN_BASE_URL;
if (!apiKey || !baseUrl) {
  console.error(
    "Set LINKTWIN_API_KEY and LINKTWIN_BASE_URL (e.g. https://linktw.in). This test creates and deletes real data in that account.",
  );
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.join(here, "..", "packages", "mcp", "dist", "bin.js");

const child = spawn(process.execPath, [serverPath], {
  env: { ...process.env, LINKTWIN_API_KEY: apiKey, LINKTWIN_BASE_URL: baseUrl },
  stdio: ["pipe", "pipe", "inherit"],
});

let nextId = 1;
const pending = new Map();
let buffer = "";

child.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});

function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), 20000);
  });
}

function notify(method, params) {
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
}

let pass = 0;
let fail = 0;
const check = (cond, label) => {
  if (cond) {
    pass++;
    console.log(`  \x1b[32m✓\x1b[0m ${label}`);
  } else {
    fail++;
    console.log(`  \x1b[31m✗\x1b[0m ${label}`);
  }
};

// Parse the JSON payload out of a tools/call text result.
function toolJson(res) {
  const text = res?.result?.content?.[0]?.text ?? "";
  try {
    return JSON.parse(text);
  } catch {
    return { __raw: text };
  }
}

try {
  const init = await request("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "mcp-smoke", version: "1.0.0" },
  });
  check(init.result?.serverInfo?.name === "linktwin", `initialize → serverInfo.name=${init.result?.serverInfo?.name}`);
  notify("notifications/initialized");

  const list = await request("tools/list", {});
  const tools = list.result?.tools ?? [];
  const names = tools.map((t) => t.name);
  console.log(`\n  tools (${names.length}): ${names.join(", ")}`);
  check(names.length >= 25, `tools/list returned ${names.length} tools`);
  for (const expected of ["create_link", "list_links", "update_link", "delete_link", "get_link_stats", "get_account"]) {
    check(names.includes(expected), `exposes ${expected}`);
  }

  console.log("\ntools/call: get_account");
  const acct = toolJson(await request("tools/call", { name: "get_account", arguments: {} }));
  check(acct?.data?.email != null, `get_account → ${acct?.data?.email}`);

  console.log("\ntools/call: create_link → list_links → delete_link");
  const created = toolJson(
    await request("tools/call", {
      name: "create_link",
      arguments: { url: "https://example.com/mcp-smoke", custom: `mcpsmoke-${Date.now().toString(36)}` },
    }),
  );
  check(created?.error === 0 && created?.id, `create_link → id ${created?.id}`);
  const linkId = created?.id;

  const listed = toolJson(await request("tools/call", { name: "list_links", arguments: { limit: 3 } }));
  check(Array.isArray(listed?.data?.urls), `list_links → ${listed?.data?.urls?.length} links`);

  if (linkId) {
    const updated = toolJson(
      await request("tools/call", { name: "update_link", arguments: { id: linkId, display_title: "MCP Smoke" } }),
    );
    check(updated?.error === 0, "update_link → success");

    const deleted = toolJson(await request("tools/call", { name: "delete_link", arguments: { id: linkId } }));
    check(deleted?.error === 0, "delete_link → success");
  }

  console.log("\ntools/call: error path (bad id surfaces isError)");
  const badRes = await request("tools/call", { name: "get_link", arguments: { id: 999999999 } });
  check(badRes.result?.isError === true, "get_link(bad id) → isError=true");
} catch (err) {
  fail++;
  console.error(`\nHarness error: ${err.message}`);
} finally {
  child.kill();
}

console.log(`\n\x1b[1mResult:\x1b[0m ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
