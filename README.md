# LinkTwin MCP Server, CLI and TypeScript Client: Deep Links, Short Links and QR Codes

[![npm @linktwin/mcp](https://img.shields.io/npm/v/%40linktwin%2Fmcp?label=%40linktwin%2Fmcp)](https://www.npmjs.com/package/@linktwin/mcp)
[![npm @linktwin/cli](https://img.shields.io/npm/v/%40linktwin%2Fcli?label=%40linktwin%2Fcli)](https://www.npmjs.com/package/@linktwin/cli)
[![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![LinkTwin/linktwin-mcp MCP server](https://glama.ai/mcp/servers/LinkTwin/linktwin-mcp/badges/score.svg)](https://glama.ai/mcp/servers/LinkTwin/linktwin-mcp)

The official [LinkTwin](https://linktw.in) MCP server lets Claude, Cursor, VS Code,
Windsurf, Cline, Gemini CLI and any other MCP client create and manage your links:
**deep links** that open YouTube, Amazon, Spotify and 100+ apps in the app,
**short links** on your own branded domain, **QR codes**, **UTM** parameters and
**click analytics**. The same repository holds the `linktwin` command-line tool and
the typed TypeScript client they share.

- MCP server: [`@linktwin/mcp`](packages/mcp), 46 tools; its name in the
  [MCP Registry](https://registry.modelcontextprotocol.io) is `in.linktw/mcp`.
  Product page: [linktw.in/mcp-server](https://linktw.in/mcp-server)
- CLI: [`@linktwin/cli`](packages/cli), the `linktwin` command.
  Product page: [linktw.in/cli](https://linktw.in/cli)
- TypeScript client: [`@linktwin/client`](packages/client).
  API docs: [linktw.in/developers](https://linktw.in/developers)

## What LinkTwin does

A link shared on Instagram, TikTok or Facebook usually opens inside that app's
in-app browser, where people are signed out of YouTube, Amazon or Spotify. A
LinkTwin link opens the destination in its own app on the phone instead, and falls
back to the web when the app is not installed. The list of
[supported deep links](https://linktw.in/supported-deep-links) names the apps one by
one; a site that publishes app links on its pages gets one too, found automatically.

- [YouTube links that open the YouTube app](https://linktw.in/youtube-app-links)
- [Amazon affiliate links that open the Amazon app](https://linktw.in/amazon-app-deep-links)
- [Spotify links that open the Spotify app](https://linktw.in/spotify-deep-links)
- [Instagram links out of the in-app browser](https://linktw.in/instagram-links-browser)
- [TikTok bio links that open in Safari or Chrome](https://linktw.in/tiktok-deep-links) (a one-tap step)

Every link also gets geo, device and language targeting, A/B tests, UTM
parameters, password protection, expiry and click limits, retargeting pixels,
collections and tags, plus a [link shortener](https://linktw.in/link-shortener),
a [QR code generator](https://linktw.in/qr-code-generator) and
[click analytics](https://linktw.in/click-analytics) by country, referrer, device and
day. API access is included on every plan, and you can start with a free account:
see [pricing](https://linktw.in/pricing).

## Ask your AI assistant

- *"Make a short link for https://www.youtube.com/watch?v=dQw4w9WgXcQ with the alias launch-video."*
- *"Create a deep link to my Amazon product page with utm_source=instagram and a QR code for it."*
- *"Which of my links got the most clicks this month, and from which countries?"*
- *"Add utm_campaign=spring to every link tagged spring. Show me the preview first."*
- *"Send every new click to https://example.com/hooks with a webhook."*

## Get your API key

Sign in at [linktw.in](https://linktw.in) and copy your API key from
**Settings** (`https://linktw.in/user/settings`) or **Tools & Integrations > MCP
Server** (`https://linktw.in/user/tools/mcp-server`), which shows the setup with
your key filled in. Regenerating the key there revokes the old one at once.

## Install the MCP server

The server runs on your computer with Node.js 18 or newer (`npx` fetches it; no
global install) and talks to your AI app over stdio.

### Claude Code

```bash
claude mcp add linktwin --scope user -e LINKTWIN_API_KEY=your_api_key_here -- npx -y @linktwin/mcp
```

Or install the plugin from this repository (it asks for the key and keeps it in
Claude Code's credential store):

```
/plugin marketplace add LinkTwin/linktwin-mcp
/plugin install linktwin@linktwin
```

### Claude Desktop

Add this to `claude_desktop_config.json` (Settings > Developer > Edit Config) and
restart Claude:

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

### Cursor

[![Add the LinkTwin MCP server to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/install-mcp?name=linktwin&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBsaW5rdHdpbi9tY3AiXSwiZW52Ijp7IkxJTktUV0lOX0FQSV9LRVkiOiJ5b3VyX2FwaV9rZXlfaGVyZSJ9fQ%3D%3D)

Then put your key in place of `your_api_key_here`. Or add the same `mcpServers`
block as above to `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one
project).

### VS Code (GitHub Copilot)

[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_LinkTwin-0098FF?logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect/mcp/install?name=linktwin&inputs=%5B%7B%22type%22%3A%22promptString%22%2C%22id%22%3A%22linktwin_api_key%22%2C%22description%22%3A%22LinkTwin%20API%20key%20%28linktw.in%2Fuser%2Fsettings%29%22%2C%22password%22%3Atrue%7D%5D&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40linktwin%2Fmcp%22%5D%2C%22env%22%3A%7B%22LINKTWIN_API_KEY%22%3A%22%24%7Binput%3Alinktwin_api_key%7D%22%7D%7D)
[![Install in VS Code Insiders](https://img.shields.io/badge/VS_Code_Insiders-Install_LinkTwin-24bfa5?logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=linktwin&inputs=%5B%7B%22type%22%3A%22promptString%22%2C%22id%22%3A%22linktwin_api_key%22%2C%22description%22%3A%22LinkTwin%20API%20key%20%28linktw.in%2Fuser%2Fsettings%29%22%2C%22password%22%3Atrue%7D%5D&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40linktwin%2Fmcp%22%5D%2C%22env%22%3A%7B%22LINKTWIN_API_KEY%22%3A%22%24%7Binput%3Alinktwin_api_key%7D%22%7D%7D&quality=insiders)

VS Code asks for the key once and stores it securely. By hand, in `.vscode/mcp.json`:

```json
{
  "inputs": [
    { "type": "promptString", "id": "linktwin_api_key", "description": "LinkTwin API key", "password": true }
  ],
  "servers": {
    "linktwin": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@linktwin/mcp"],
      "env": { "LINKTWIN_API_KEY": "${input:linktwin_api_key}" }
    }
  }
}
```

### Windsurf

Add the `mcpServers` block from the Claude Desktop section to
`~/.codeium/windsurf/mcp_config.json`, then refresh the MCP servers in Cascade.

### Cline

Open **MCP Servers > Configure MCP Servers** and add the same `mcpServers` block
to `cline_mcp_settings.json`. Cline can also install it for you from
[llms-install.md](llms-install.md).

### Gemini CLI

```bash
gemini extensions install https://github.com/LinkTwin/linktwin-mcp
```

The extension asks for your API key and keeps it in the system keychain.

### Docker

```bash
docker build -t linktwin-mcp https://github.com/LinkTwin/linktwin-mcp.git
```

```json
{
  "mcpServers": {
    "linktwin": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "-e", "LINKTWIN_API_KEY", "linktwin-mcp"],
      "env": { "LINKTWIN_API_KEY": "your_api_key_here" }
    }
  }
}
```

### Any other MCP client

Run `npx -y @linktwin/mcp` with `LINKTWIN_API_KEY` in its environment.

| Variable | Required | Default | What it is |
| --- | --- | --- | --- |
| `LINKTWIN_API_KEY` | yes | (none) | Your API key from https://linktw.in/user/settings |
| `LINKTWIN_BASE_URL` | no | `https://linktw.in` | Another LinkTwin address, only for testing |

Without a key the server still starts and lists its tools; each tool call then
answers that the key is missing and how to set it.

## The 46 tools

| Group | Tools |
| --- | --- |
| Links | `create_link`, `list_links`, `get_link`, `update_link`, `delete_link`, `bulk_delete_links` |
| Bulk edit | `preview_bulk_edit`, `bulk_edit_links`, `undo_bulk_edit` |
| Link tags | `list_link_tags`, `create_link_tag`, `update_link_tag`, `delete_link_tag` |
| Analytics | `get_link_stats`, `get_dashboard_stats`, `get_detailed_stats`, `get_day_trend` |
| Collections | `list_collections`, `get_collection`, `create_collection`, `update_collection`, `add_links_to_collection`, `delete_collection` |
| Branded domains | `list_domains`, `add_domain`, `update_domain`, `delete_domain` |
| Retargeting pixels | `list_pixels`, `get_pixel`, `create_pixel`, `update_pixel`, `delete_pixel`, `assign_pixel_to_links` |
| QR codes | `list_qr_codes`, `get_qr_code`, `create_qr_code`, `update_qr_code`, `delete_qr_code` |
| Webhooks | `list_webhooks`, `create_webhook`, `delete_webhook`, `test_webhook`, `list_webhook_events` |
| Account | `get_account`, `update_account_settings`, `switch_workspace` |

Every tool has a title and all four MCP hints (`readOnlyHint`, `destructiveHint`,
`idempotentHint`, `openWorldHint`), so your AI app can run reads freely and ask
you before a change or a delete. A bulk edit changes up to 500 links, shows a
preview first and can be undone for 24 hours. The full list with examples is in
[packages/mcp/README.md](packages/mcp/README.md).

## Privacy and security

- The server runs on your computer. It sends your API key and the tool calls only
  to the LinkTwin API (`https://linktw.in/api`, or your `LINKTWIN_BASE_URL`) over
  HTTPS, and nowhere else. It reads no local files and collects no conversation data.
- Each request carries the server's name and version and the name of the AI app
  that runs it (headers `X-Source` and `X-Device`), so LinkTwin can count MCP usage.
- It can do what your API key can do in your account, nothing more. Nothing is
  deleted unless a delete tool is called; regenerate the key to revoke access.
- [Privacy policy](https://linktw.in/page/privacy) ·
  [Terms](https://linktw.in/page/terms)

## CLI

```bash
npm install -g @linktwin/cli

linktwin login                                   # save your API key (prompts, or --key / --url)
linktwin links create https://www.amazon.com/dp/B0EXAMPLE --custom desk-lamp
linktwin links list --search amazon --limit 20
linktwin stats link linktw.in/desk-lamp         # a link is its ID or short URL
linktwin qr create --type link --data https://linktw.in/desk-lamp
linktwin links bulk utm --ids 12,14,15 --utm-source newsletter   # a preview: nothing changes
linktwin links bulk utm --ids 12,14,15 --utm-source newsletter --yes
linktwin webhooks create --url https://example.com/hooks --events link.created,link.clicked
```

Add `--json` to any command for raw JSON. Every command:
[packages/cli/README.md](packages/cli/README.md).

## TypeScript client

```ts
import { LinkTwinClient } from "@linktwin/client";

const client = new LinkTwinClient({ apiKey: process.env.LINKTWIN_API_KEY });
const { shorturl } = await client.links.create({
  url: "https://open.spotify.com/album/EXAMPLE",
  parameters: [{ name: "utm_source", value: "newsletter" }],
});
console.log(shorturl); // opens the Spotify app on phones that have it
```

Every method: [packages/client/README.md](packages/client/README.md).

## Development

Requires Node.js 18+ (it uses the global `fetch`).

```bash
npm ci               # install the workspace
npm run build        # build the three packages (tsc -b, project references)
npm test             # offline suites: links (client, MCP, CLI), every MCP tool's annotations, ids and links in API paths, CLI unit tests

# Against a live API:
LINKTWIN_API_KEY=... LINKTWIN_BASE_URL=https://linktw.in node scripts/integration-test.mjs   # @linktwin/client
LINKTWIN_API_KEY=... LINKTWIN_BASE_URL=https://linktw.in node scripts/mcp-smoke.mjs          # MCP server
LINKTWIN_API_KEY=... LINKTWIN_BASE_URL=https://linktw.in npm run test:cli                   # CLI
```

The repository is also a Claude Code plugin and marketplace (`.claude-plugin/`,
`.mcp.json`), a Cursor plugin (`.cursor-plugin/`) and a Gemini CLI extension
(`gemini-extension.json`); `node scripts/check-versions.mjs` keeps their pinned
versions in step with the packages.

## Links

- LinkTwin: [linktw.in](https://linktw.in) ·
  [MCP server](https://linktw.in/mcp-server) · [CLI](https://linktw.in/cli) ·
  [API docs](https://linktw.in/developers) · [Pricing](https://linktw.in/pricing)
- Agent install guide: [llms-install.md](llms-install.md)
- Issues and feature requests: [GitHub issues](https://github.com/LinkTwin/linktwin-mcp/issues)
- Support: hello@linktw.in

## License

MIT, see [LICENSE](LICENSE).
