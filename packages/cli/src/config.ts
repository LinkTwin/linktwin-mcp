import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const CONFIG_DIR = path.join(os.homedir(), ".linktwin");
export const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");
export const DEFAULT_BASE_URL = "https://linktw.in";

export interface CliConfig {
  apiKey?: string;
  baseUrl?: string;
}

export interface ResolvedCredentials {
  apiKey: string;
  baseUrl: string;
}

export interface GlobalFlags {
  apiKey?: string;
  baseUrl?: string;
}

/** Read the saved config file, returning {} if it does not exist or is invalid. */
export function loadConfig(): CliConfig {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as CliConfig;
  } catch {
    return {};
  }
}

/** Persist config with owner-only permissions (it holds a secret). */
export function saveConfig(config: CliConfig): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

export function clearConfig(): boolean {
  try {
    fs.rmSync(CONFIG_PATH);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve credentials with precedence: CLI flags > environment > saved config >
 * built-in default (base URL only). Throws if no API key can be found.
 */
export function resolveCredentials(flags: GlobalFlags = {}): ResolvedCredentials {
  const config = loadConfig();
  // The first value that is set and not blank ("" or spaces count as unset).
  const first = (...values: Array<string | undefined>): string | undefined =>
    values.find((value) => typeof value === "string" && value.trim() !== "");
  const apiKey = first(flags.apiKey, process.env.LINKTWIN_API_KEY, config.apiKey);
  const baseUrl = first(flags.baseUrl, process.env.LINKTWIN_BASE_URL, config.baseUrl) ?? DEFAULT_BASE_URL;
  if (!apiKey) {
    throw new Error(
      "No API key found. Run `linktwin login` (or pass --api-key / set LINKTWIN_API_KEY).\n" +
        "Get your key from the LinkTwin Settings page (/user/settings).",
    );
  }
  return { apiKey, baseUrl };
}
