// Unit tests for the @linktwin/cli wrapper layer: no network, no live API.
//
// Covers the logic the client/MCP integration tests can't reach: credential
// precedence, secure config persistence, option parsers and output helpers.
//
// Run with HOME pointed at a throwaway dir so the real ~/.linktwin/config.json
// is never read or written:
//
//   HOME=$(mktemp -d) node scripts/cli-unit.mjs
//
// (npm run test:cli:unit does this for you.)
//
// The output checks expect plain text. output.js turns colors on when it loads
// if stdout is a terminal, so NO_COLOR is set before the CLI modules load: the
// result is then the same in a terminal and in a pipe (a release run from a
// terminal used to fail two checks here).

import fs from "node:fs";
import os from "node:os";

process.env.NO_COLOR = "1";
const {
  resolveCredentials,
  saveConfig,
  clearConfig,
  loadConfig,
  DEFAULT_BASE_URL,
  CONFIG_PATH,
} = await import("../packages/cli/dist/config.js");
const {
  commaList,
  parseRefs,
  parseIntList,
  parseIntOption,
  mergeJsonData,
} = await import("../packages/cli/dist/client.js");
const { setJsonMode, isJsonMode, table, truncate, keyValue } = await import("../packages/cli/dist/output.js");

// Refuse to run against a real home dir: this test writes/clears the config.
if (os.homedir() === process.env.REAL_HOME_GUARD) {
  console.error("Set HOME to a throwaway dir before running (see header).");
  process.exit(2);
}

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

function throws(fn, label) {
  try {
    fn();
    assert(false, `${label} (expected throw, none)`);
  } catch {
    assert(true, label);
  }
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

// Start from a clean slate and a clean env every run.
delete process.env.LINKTWIN_API_KEY;
delete process.env.LINKTWIN_BASE_URL;
clearConfig();

step("resolveCredentials: precedence flag > env > config > default", () => {
  // 1. nothing anywhere -> throws (no key)
  throws(() => resolveCredentials(), "no key anywhere throws");

  // 2. config file only
  saveConfig({ apiKey: "cfgkey", baseUrl: "http://cfg" });
  let r = resolveCredentials();
  assert(r.apiKey === "cfgkey" && r.baseUrl === "http://cfg", "config file is read");

  // 3. env overrides config
  process.env.LINKTWIN_API_KEY = "envkey";
  process.env.LINKTWIN_BASE_URL = "http://env";
  r = resolveCredentials();
  assert(r.apiKey === "envkey" && r.baseUrl === "http://env", "env overrides config");

  // 4. flags override env
  r = resolveCredentials({ apiKey: "flagkey", baseUrl: "http://flag" });
  assert(r.apiKey === "flagkey" && r.baseUrl === "http://flag", "flags override env");

  // 5. base URL falls back to the built-in default
  delete process.env.LINKTWIN_BASE_URL;
  clearConfig();
  r = resolveCredentials({ apiKey: "k" });
  assert(r.baseUrl === DEFAULT_BASE_URL, `base URL defaults to ${DEFAULT_BASE_URL}`);

  // 6. a blank value counts as unset (an installer may write LINKTWIN_BASE_URL="")
  saveConfig({ apiKey: "cfgkey", baseUrl: "http://cfg" });
  process.env.LINKTWIN_API_KEY = "  ";
  process.env.LINKTWIN_BASE_URL = "";
  r = resolveCredentials({ baseUrl: " " });
  assert(r.apiKey === "cfgkey" && r.baseUrl === "http://cfg", "blank flags and env fall through to the config");
  clearConfig();
  r = resolveCredentials({ apiKey: "k" });
  assert(r.baseUrl === DEFAULT_BASE_URL, "a blank LINKTWIN_BASE_URL falls back to the default");
  delete process.env.LINKTWIN_BASE_URL;

  delete process.env.LINKTWIN_API_KEY;
});

step("saveConfig: persists secret with 0600 perms", () => {
  clearConfig();
  saveConfig({ apiKey: "secret", baseUrl: "http://x" });
  const mode = fs.statSync(CONFIG_PATH).mode & 0o777;
  assert(mode === 0o600, `config file mode is 0600 (got ${mode.toString(8)})`);
  assert(loadConfig().apiKey === "secret", "loadConfig round-trips the saved key");
  assert(clearConfig() === true, "clearConfig removes the file");
  assert(clearConfig() === false, "clearConfig on missing file returns false");
  assert(Object.keys(loadConfig()).length === 0, "loadConfig on missing file returns {}");
});

step("parseIntOption: strict integers", () => {
  assert(parseIntOption("5") === 5, '"5" -> 5');
  assert(parseIntOption("0") === 0, '"0" -> 0');
  throws(() => parseIntOption("abc"), '"abc" throws');
  throws(() => parseIntOption("1.5"), '"1.5" throws');
});

step("parseIntList: comma ints, rejects junk", () => {
  assert(JSON.stringify(parseIntList("1,2,3")) === "[1,2,3]", '"1,2,3" -> [1,2,3]');
  assert(JSON.stringify(parseIntList(" 4 , 5 ")) === "[4,5]", "trims whitespace");
  throws(() => parseIntList("1,x"), '"1,x" throws');
});

step("parseRefs: numbers stay numbers, names stay strings", () => {
  assert(JSON.stringify(parseRefs("1,foo,2")) === '[1,"foo",2]', "mixed refs");
  assert(JSON.stringify(parseRefs("a,b")) === '["a","b"]', "all names");
});

step("commaList: split/trim/drop empties", () => {
  assert(JSON.stringify(commaList(" a, b ,,c ")) === '["a","b","c"]', "splits, trims, drops empties");
  assert(JSON.stringify(commaList("")) === "[]", "empty string -> []");
});

step("mergeJsonData: merge valid object, reject the rest", () => {
  assert(JSON.stringify(mergeJsonData({ a: 1 })) === '{"a":1}', "no json -> unchanged");
  assert(JSON.stringify(mergeJsonData({ a: 1 }, '{"b":2}')) === '{"a":1,"b":2}', "merges object");
  assert(JSON.stringify(mergeJsonData({ a: 1 }, '{"a":9}')) === '{"a":9}', "json overrides body");
  throws(() => mergeJsonData({}, "not json"), "invalid JSON throws");
  throws(() => mergeJsonData({}, "[1,2]"), "JSON array throws (must be object)");
  throws(() => mergeJsonData({}, "42"), "JSON scalar throws (must be object)");
});

step("output: json mode toggle and text helpers", () => {
  setJsonMode(true);
  assert(isJsonMode() === true, "setJsonMode(true) takes effect");
  setJsonMode(false);
  assert(isJsonMode() === false, "setJsonMode(false) resets");

  const t = table(["ID", "Name"], [[1, "alpha"], [2, "beta"]]);
  assert(t.includes("ID") && t.includes("alpha") && t.includes("─"), "table renders headers/rows/rule");
  // With NO_COLOR set (see the header), no ANSI color codes, terminal or not.
  assert(!t.includes("\x1b["), "table is plain with NO_COLOR, terminal or not");

  assert(truncate("abcdefghij", 5).length <= 5, "truncate respects max length");
  assert(truncate("abcdefghij", 5).endsWith("…"), "truncate adds ellipsis");
  assert(truncate(null) === "", "truncate(null) -> empty string");

  const kv = keyValue([["Plan", "Medium"]]);
  assert(kv.includes("Plan") && kv.includes("Medium"), "keyValue renders pair");
  assert(keyValue([["X", null]]) === "X: -", "keyValue shows - for null (no em dash)");
});

console.log(`\n${failed === 0 ? "\x1b[32m" : "\x1b[31m"}${passed} passed, ${failed} failed\x1b[0m`);
process.exit(failed > 0 ? 1 : 0);
