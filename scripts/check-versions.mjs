// Checks that every version and every pinned @linktwin/mcp in this repository agree with
// packages/mcp/package.json: the three packages, their exact pins on @linktwin/client, the
// server's VERSION constant (packages/mcp/src/version.ts),
// package-lock.json, the MCP Registry's server.json, the Claude Code plugin (.mcp.json),
// the Cursor plugin and the Gemini CLI extension. A pin must be an exact version: never
// @latest, never a range. Exits 1 and lists every difference.
//
//   node scripts/check-versions.mjs        (run it before every release)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];
const read = (file) => {
  const at = path.join(root, file);
  if (!fs.existsSync(at)) {
    problems.push(`${file}: missing`);
    return undefined;
  }
  return JSON.parse(fs.readFileSync(at, "utf8"));
};
const expect = (where, actual, wanted) => {
  if (actual !== wanted) problems.push(`${where}: ${JSON.stringify(actual)}, expected ${JSON.stringify(wanted)}`);
};

const version = read("packages/mcp/package.json")?.version;
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) problems.push(`packages/mcp/package.json version: ${JSON.stringify(version)} is not x.y.z`);

for (const pkg of ["client", "mcp", "cli"]) {
  const json = read(`packages/${pkg}/package.json`);
  expect(`packages/${pkg}/package.json version`, json?.version, version);
  if (json?.dependencies?.["@linktwin/client"] !== undefined) {
    expect(`packages/${pkg}/package.json dependencies @linktwin/client`, json.dependencies["@linktwin/client"], version);
  }
}

const versionTs = fs.readFileSync(path.join(root, "packages/mcp/src/version.ts"), "utf8").match(/VERSION = "([^"]+)"/)?.[1];
expect("packages/mcp/src/version.ts VERSION", versionTs, version);

const lock = read("package-lock.json");
expect("package-lock.json version", lock?.version, read("package.json")?.version);
for (const pkg of ["client", "mcp", "cli"]) {
  expect(`package-lock.json packages/${pkg}`, lock?.packages?.[`packages/${pkg}`]?.version, version);
}

const server = read("packages/mcp/server.json");
expect("packages/mcp/server.json version", server?.version, version);
for (const [i, p] of (server?.packages ?? []).entries()) {
  if (p.identifier === "@linktwin/mcp") expect(`packages/mcp/server.json packages[${i}].version`, p.version, version);
}
expect("packages/mcp/server.json name = package.json mcpName", server?.name, read("packages/mcp/package.json")?.mcpName);

/** The @linktwin/mcp version an MCP server entry runs with npx. */
const pinOf = (entry) => {
  const arg = (entry?.args ?? []).find((a) => typeof a === "string" && a.startsWith("@linktwin/mcp"));
  return arg?.slice("@linktwin/mcp@".length);
};
const servers = [
  [".mcp.json (Claude Code plugin)", read(".mcp.json")?.mcpServers],
  [".cursor-plugin/plugin.json", read(".cursor-plugin/plugin.json")?.mcpServers],
  ["gemini-extension.json", read("gemini-extension.json")?.mcpServers],
];
for (const [file, map] of servers) {
  for (const [name, entry] of Object.entries(map ?? {})) expect(`${file} mcpServers.${name} pin @linktwin/mcp@`, pinOf(entry), version);
}
expect(".claude-plugin/plugin.json version", read(".claude-plugin/plugin.json")?.version, version);
expect("plugins/claude/.claude-plugin/plugin.json version", read("plugins/claude/.claude-plugin/plugin.json")?.version, version);
expect(".cursor-plugin/plugin.json version", read(".cursor-plugin/plugin.json")?.version, version);
expect("gemini-extension.json version", read("gemini-extension.json")?.version, version);
for (const [i, plugin] of (read(".claude-plugin/marketplace.json")?.plugins ?? []).entries()) {
  if (plugin.version !== undefined) expect(`.claude-plugin/marketplace.json plugins[${i}].version`, plugin.version, version);
}

if (problems.length) {
  console.error(`Versions differ from ${version}:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`Every version and pin is ${version}.`);
