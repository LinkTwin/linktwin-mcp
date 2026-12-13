# @linktwin/client: TypeScript client for the LinkTwin API

A small, typed TypeScript/JavaScript client for the [LinkTwin](https://linktw.in)
API: **short links** and **deep links** that open YouTube, Amazon, Spotify and 100+
apps in the app, **QR codes**, **UTM** parameters, bulk edits, tags, collections,
branded domains, retargeting pixels, webhooks and **click analytics**. It powers
[`@linktwin/mcp`](https://www.npmjs.com/package/@linktwin/mcp) (the MCP server for
AI agents) and [`@linktwin/cli`](https://www.npmjs.com/package/@linktwin/cli), and you
can use it directly. API docs: [linktw.in/developers](https://linktw.in/developers).

## Install

```bash
npm install @linktwin/client
```

Requires Node.js 18+ (uses the global `fetch`).

## Usage

```ts
import { LinkTwinClient, LinkTwinApiError } from "@linktwin/client";

const client = new LinkTwinClient({
  apiKey: process.env.LINKTWIN_API_KEY,   // from https://linktw.in/user/settings, or set LINKTWIN_API_KEY
  baseUrl: "https://linktw.in",            // optional; or LINKTWIN_BASE_URL
});

try {
  const link = await client.links.create({
    url: "https://example.com",
    custom: "spring-sale",
    geotarget: [{ location: "Canada", link: "https://example.ca" }],
  });
  console.log(link.shorturl);

  const list = await client.links.list({ search: "sale", limit: 20 });
  const stats = await client.stats.link(link.id);
} catch (err) {
  if (err instanceof LinkTwinApiError) {
    console.error(err.message, err.status, err.isRateLimited);
  }
}
```

## API surface

`client.links` · `client.tags` · `client.webhooks` · `client.collections` ·
`client.domains` · `client.pixels` · `client.qr` · `client.stats` ·
`client.account`

A method that takes a link (`links.get`, `links.update`, `links.delete`,
`stats.link`) takes its numeric id or its full short URL, not a bare alias.

Ids, links and webhook event names go into the request's path, so each one is
checked before anything is sent: an id is a whole number, a link is its id or a
short URL with one alias after the domain, an event name is lowercase words with
dots. A value with `..`, `?`, `#`, `\`, spaces or control characters is refused
with a `LinkTwinApiError` (code `invalid_id`, or `invalid_event`), and the client
never sends a path that resolves anywhere else under the API (code
`invalid_path`). `isWholeId`, `isLinkRef` and `isEventName` run the same checks.

### Bulk edit, link tags, webhooks (1.2.0)

```ts
// Many links at once (at most 500): see what would change, then change it
const preview = await client.links.bulkPreview([12, 14, 15], { op: "utm", utm_source: "newsletter" });
console.log(preview.data.changing, preview.data.samples);

// bulkEdit: the preview, then the links that change in chunks (one edit_id for the whole change)
const result = await client.links.bulkEdit([12, 14, 15], { op: "destination", url: "https://example.com/new" });
console.log(result.changed, result.failed, result.stopped);

// Take it back within 24 hours (no id: the last change)
await client.links.bulkUndoAll(result.edit_id ?? undefined);

// Link tags, and links by tag
await client.tags.create({ name: "spring", color: "#16a34a" });
await client.links.create({ url: "https://example.com", tags: ["spring", "sale"] });
await client.links.list({ tags: ["spring", "sale"], tags_mode: "all" });

// Webhooks: the secret is in the create answer only
const hook = await client.webhooks.create({ url: "https://example.com/hooks", events: ["link.created", "link.clicked"] });
console.log(hook.data.secret);
await client.webhooks.test(hook.data.id);   // a failed delivery answers delivered: false
```

| Method | What it does |
| --- | --- |
| `links.bulkPreview(ids, change)` | What a bulk edit would do, nothing saved: counts, samples, issues, `ids` (the links that change), `chunk` |
| `links.bulkApply(ids, change, editId?)` | One chunk of a bulk edit (at most `chunk` ids); send the first answer's `edit_id` with the next ones |
| `links.bulkEdit(ids, change, { onChunk }?)` | The whole bulk edit: preview, then every chunk; answers `edit_id`, `changed`, `unchanged`, `failed`, `flagged`, and `stopped` / `skipped` when an error ends it part way |
| `links.bulkUndo(editId?)` | Takes back up to 25 links of a bulk edit (no id: the last change) |
| `links.bulkUndoAll(editId?)` | Takes back the whole bulk edit (calls again while `remaining` is above 0) |
| `links.bulkLast()` | The bulk edit that can still be undone, or `null` |
| `tags.list()` / `tags.create({ name, color })` / `tags.update(id, { name, color })` / `tags.delete(id)` | Link tags |
| `webhooks.list()` / `webhooks.get(id)` / `webhooks.create({ url, events, name, filters })` / `webhooks.delete(id)` | Webhooks; `create` answers the signing secret once |
| `webhooks.test(id)` | Sends a test event now: `delivered`, the HTTP status, the time |
| `webhooks.events()` / `webhooks.recent(event, limit?)` | Every event with a sample; the latest events of one kind |

A bulk edit's change is `{ op, ...fields }`: `destination` (`url`), `replace`
(`find`, `replace`, `match_case`), `utm` (`utm_mode`, `utm_source`,
`utm_medium`, `utm_campaign`, `utm_term`, `utm_content`), `domain`, `expiry`,
`clicklimit`, `pixels_add` / `pixels_remove` (`pixels`), `collection_add` /
`collection_remove` (`collection`), `tags_add` / `tags_remove` (`tags`). Apply
and undo calls wait up to 120 seconds (a chunk of new destinations reads every
page again); `RequestOptions.timeout` sets a request's own timeout.

Every method returns the parsed JSON response. Any unsuccessful call (transport
error, non-JSON body, auth failure, rate limit, or an API `error` flag other
than `0`) throws a `LinkTwinApiError` with `status`, `code`, `isAuthError`,
`isRateLimited` and `isLimitReached` helpers. Rate-limited requests are retried
once with a bounded wait.

## Links

[LinkTwin](https://linktw.in) · [API docs](https://linktw.in/developers) ·
[MCP server for AI agents](https://linktw.in/mcp-server) · [CLI](https://linktw.in/cli) ·
[Supported deep links](https://linktw.in/supported-deep-links) ·
[Source and issues](https://github.com/LinkTwin/linktwin-mcp) · hello@linktw.in

## License

MIT
