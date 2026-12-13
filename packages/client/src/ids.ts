import { LinkTwinApiError } from "./errors.js";

/*
 * The values a caller passes that the client puts into an API path: whole-number ids, link
 * references (a link's id or short URL) and webhook event names. Each one goes through a
 * check here, so a value can never point a request at another endpoint: `..` and `.`
 * segments, `?`, `#`, `\`, spaces and control characters are refused before any request
 * (a LinkTwinApiError). request() then checks the final address once more (LinkTwinClient).
 */

/**
 * What a short URL is on: a domain (or IPv4 address) of two labels or more, letters of any
 * script included, or localhost (for testing), with an optional port.
 */
const HOST = /^(?:localhost|[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}-]*[\p{L}\p{M}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}-]*[\p{L}\p{M}\p{N}])?)+)(?::\d{1,5})?$/iu;

/** What no link reference may hold: whitespace, control characters, `?`, `#` and `\`. */
const FORBIDDEN_IN_LINK = /[\s\p{Cc}?#\\]/u;

/** A webhook event name: lowercase words with dots, e.g. link.clicked. */
const EVENT = /^[a-z_]+(?:\.[a-z_]+)*$/;

/** Short URLs are short; anything this long is not one. */
const MAX_LINK_LENGTH = 2048;

const LINK_HELP = "A link is its numeric id (e.g. 123) or its short URL (e.g. https://linktw.in/abc)";

/** Whether a value is a whole-number id: digits only (a number or a text), no sign or decimals. */
export function isWholeId(value: unknown): boolean {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0;
  return typeof value === "string" && /^\d+$/.test(value.trim());
}

/** A whole-number id as a path segment; anything else is refused before any request. */
export const wholeId = (what: string, id: string | number): string => {
  const value = String(id).trim();
  if (!isWholeId(typeof id === "number" ? id : value)) {
    throw new LinkTwinApiError(`${what} must be a number (e.g. 12), got "${value}".`, { code: "invalid_id" });
  }
  return value;
};

/** The reason a link reference is refused, or the path it becomes. */
function linkRefPath(value: string | number): { path: string } | { problem: string } {
  if (typeof value === "number") {
    return isWholeId(value) ? { path: String(value) } : { problem: `${LINK_HELP}, got ${value}.` };
  }
  if (typeof value !== "string") return { problem: `${LINK_HELP}.` };
  const text = value.trim();
  if (/^\d+$/.test(text)) return { path: text };
  if (text === "") return { problem: `${LINK_HELP}, got an empty value.` };
  if (text.length > MAX_LINK_LENGTH) return { problem: `${LINK_HELP}; this value is ${text.length} characters long.` };
  if (FORBIDDEN_IN_LINK.test(text)) {
    return { problem: `${LINK_HELP}, without ?, #, \\, spaces or control characters, got "${text}".` };
  }

  // [scheme] host / alias. A trailing slash is dropped (the API ignores it). A bare alias is
  // refused: the API finds a link by its id or its short URL only, and it reads an alias
  // that looks like a number (1e3, +12, 12.0) as the id of another link.
  const [, scheme = "", rest = ""] = text.match(/^(https?:\/\/)?(.*)$/i) ?? [];
  const trimmed = rest.replace(/\/+$/, "");
  const slash = trimmed.indexOf("/");
  if (slash === -1) {
    return { problem: `${LINK_HELP}: "${text}" has no domain (a short URL is domain/alias, e.g. linktw.in/abc).` };
  }
  const host = trimmed.slice(0, slash);
  const alias = trimmed.slice(slash + 1);

  if (!HOST.test(host)) return { problem: `${LINK_HELP}: "${host}" is not a domain.` };
  if (alias === "" || alias.includes("/")) {
    return { problem: `${LINK_HELP}: the short URL has one alias after the domain, got "${text}".` };
  }
  // "." and ".." (also written %2e) would move the request to another endpoint.
  if (/^(?:\.|%2e){1,2}$/i.test(alias)) return { problem: `${LINK_HELP}, got "${text}".` };

  // The API's lookup (Traits\ApiUrlLookup) reads the short URL from the rest of the path, so
  // the scheme's ":" and the "/"s stay literal: an encoded %2F would be refused before the
  // API's router. The alias is encoded on its own, so nothing in it can add a path segment,
  // a query or a fragment.
  try {
    return { path: `${scheme.toLowerCase()}${encodeURI(host)}/${encodeURIComponent(alias)}` };
  } catch {
    // A lone UTF-16 surrogate cannot be encoded.
    return { problem: `${LINK_HELP}; this one is not valid text.` };
  }
}

/**
 * Whether a value is a link reference the client accepts: a whole-number id or a short URL
 * (`https://linktw.in/abc`, `http://...` or `linktw.in/abc`). Never throws.
 */
export function isLinkRef(value: unknown): boolean {
  return (typeof value === "string" || typeof value === "number") && "path" in linkRefPath(value);
}

/** A link reference as a path; anything else is refused before any request. */
export const linkRef = (value: string | number): string => {
  const ref = linkRefPath(value);
  if ("problem" in ref) throw new LinkTwinApiError(ref.problem, { code: "invalid_id" });
  return ref.path;
};

/** Whether a value is a webhook event name (e.g. link.clicked). */
export function isEventName(value: unknown): boolean {
  return typeof value === "string" && EVENT.test(value);
}

/** A webhook event name as a path segment; anything else is refused before any request. */
export const eventName = (event: string): string => {
  if (!isEventName(event)) {
    throw new LinkTwinApiError(`An event name is lowercase words with dots (e.g. link.clicked), got "${String(event)}".`, {
      code: "invalid_event",
    });
  }
  return event;
};
