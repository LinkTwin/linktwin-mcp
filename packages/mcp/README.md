# @linktwin/mcp: the LinkTwin MCP server

The official **Model Context Protocol (MCP) server for [LinkTwin](https://linktw.in)**.
It lets Claude, Cursor, VS Code, Windsurf, Cline, Gemini CLI and other AI agents
create and manage your links: **deep links** that open YouTube, Amazon, Spotify and
100+ apps in the app instead of the in-app browser, **short links** on branded
domains, **QR codes**, **UTM** parameters, bulk edits, tags, webhooks and **click
analytics**. 46 tools, MIT licensed. Product page:
[linktw.in/mcp-server](https://linktw.in/mcp-server).

## Install

Node.js 18 or newer; `npx` runs the server on demand. Get your API key from
[linktw.in/user/settings](https://linktw.in/user/settings) (API access is included
on every plan, and you can [start free](https://linktw.in/pricing)).

**Claude Code**

```bash
claude mcp add linktwin --scope user -e LINKTWIN_API_KEY=your_api_key_here -- npx -y @linktwin/mcp
```

**Claude Desktop, Cursor, Windsurf, Cline and other clients**

```json
{
  "mcpServers": {
    "linktwin": {
      "command": "npx",
      "args": ["-y", "@linktwin/mcp"],
      "env": { "LINKTWIN_API_KEY": "your_api_key_here" }
    }
  }
}
```

One-click installs for Cursor and VS Code, the Claude Code plugin, the Gemini CLI
extension and Docker are in the
[repository README](https://github.com/LinkTwin/linktwin-mcp#install-the-mcp-server).

| Variable | Required | Default | What it is |
| --- | --- | --- | --- |
| `LINKTWIN_API_KEY` | yes | (none) | Your API key from https://linktw.in/user/settings |
| `LINKTWIN_BASE_URL` | no | `https://linktw.in` | Another LinkTwin address, only for testing |

Without a key the server still starts and lists its tools; each call then answers
that the key is missing and how to set it.

## What you can ask

- *"Make a deep link for https://www.youtube.com/@mychannel that opens the YouTube app, with the alias yt."*
- *"Create a link to my Amazon product with utm_source=tiktok, send iPhone users to the App Store page, and make a QR code for it."*
- *"Which links got the most clicks this week? Break the top one down by country and device."*
- *"Move every link tagged black-friday to my go.example.com domain. Show me first."*
- *"Delete the links in the Old campaign collection."* (your AI app asks you before a delete)

## Tools

| Group | Tools | What they do |
| --- | --- | --- |
| Links | `create_link`, `list_links`, `get_link`, `update_link`, `delete_link`, `bulk_delete_links` | Short links and deep links with a custom alias, password, branded domain, expiry, click limit, geo / device / language targeting, A/B tests, UTM parameters, social preview, pixels, collections and tags |
| Bulk edit | `preview_bulk_edit`, `bulk_edit_links`, `undo_bulk_edit` | Change up to 500 links at once (destination, text in the addresses, UTM parameters, domain, expiry, click limit, pixels, collection, tags); a preview first, undo for 24 hours |
| Link tags | `list_link_tags`, `create_link_tag`, `update_link_tag`, `delete_link_tag` | Labels on links, used as filters |
| Analytics | `get_link_stats`, `get_dashboard_stats`, `get_detailed_stats`, `get_day_trend` | Clicks by country, city, referrer, browser, OS, device, language and hour |
| Collections | `list_collections`, `get_collection`, `create_collection`, `update_collection`, `add_links_to_collection`, `delete_collection` | Folders of links |
| Branded domains | `list_domains`, `add_domain`, `update_domain`, `delete_domain` | Your own short domain, its root and 404 redirects |
| Retargeting pixels | `list_pixels`, `get_pixel`, `create_pixel`, `update_pixel`, `delete_pixel`, `assign_pixel_to_links` | Facebook, Google Tag Manager and other pixels on your links |
| QR codes | `list_qr_codes`, `get_qr_code`, `create_qr_code`, `update_qr_code`, `delete_qr_code` | QR codes for a link, text, vCard, email, phone, SMS or Wi-Fi, with colors and a logo |
| Webhooks | `list_webhooks`, `create_webhook`, `delete_webhook`, `test_webhook`, `list_webhook_events` | Every new link, click and more sent to your server, signed |
| Account | `get_account`, `update_account_settings`, `switch_workspace` | Plan, limits, usage, default domain, time zone, team workspaces |

A tool that takes a link (`get_link`, `update_link`, `delete_link`,
`get_link_stats`) takes its numeric id or its full short URL.

**Annotations.** Every tool has a title and states all four MCP hints. The reads
(`list_*`, `get_*`, `preview_bulk_edit`) are `readOnlyHint: true`. Every change,
delete, bulk edit, undo and webhook test is `destructiveHint: true`, so a careful AI
app asks you first; only the creates are not. Tools that point LinkTwin at an
address outside your account (a destination, a custom domain, a pixel, a logo, a
webhook) are `openWorldHint: true`.

**Errors** (a wrong key, a rate limit, a plan limit, invalid input) come back as
tool results flagged `isError`, with the API's message, so the agent can explain
or fix them.

## Privacy and security

The server runs on your computer and sends your key and the tool calls only to the
LinkTwin API over HTTPS (`https://linktw.in/api`, or your `LINKTWIN_BASE_URL`).
Each request names the server's version and the AI app that runs it (headers
`X-Source` and `X-Device`). It reads no local files and keeps no data. It can do
what your API key can do, and regenerating the key revokes it.
[Privacy policy](https://linktw.in/page/privacy).

## Library use

```ts
import { createServer } from "@linktwin/mcp";
import { LinkTwinClient } from "@linktwin/client";

const server = createServer({ client: new LinkTwinClient({ apiKey: process.env.LINKTWIN_API_KEY }) });
// connect it to any MCP transport: server.connect(transport)
```

## Links

[LinkTwin](https://linktw.in) · [MCP server page](https://linktw.in/mcp-server) ·
[CLI](https://linktw.in/cli) · [API docs](https://linktw.in/developers) ·
[Supported deep links](https://linktw.in/supported-deep-links) ·
[Source and issues](https://github.com/LinkTwin/linktwin-mcp) · hello@linktw.in

## License

MIT
