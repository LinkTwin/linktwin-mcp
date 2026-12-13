# @linktwin/cli: the LinkTwin command-line tool

The **`linktwin` command** for [LinkTwin](https://linktw.in): create and manage
**short links** and **deep links** that open YouTube, Amazon, Spotify and 100+ apps
in the app, **QR codes**, **UTM** parameters, bulk edits of up to 500 links, tags,
collections, branded domains, retargeting pixels, webhooks and **click analytics**
from your terminal and scripts. Product page: [linktw.in/cli](https://linktw.in/cli).

## Install

```bash
npm install -g @linktwin/cli
```

## Quick start

```bash
linktwin login                       # save your API key (or pass --key / --url)
linktwin whoami                      # show account, plan and usage

linktwin links create https://example.com --custom spring-sale
linktwin links list --search sale --order clicks_desc --limit 20
linktwin links get linktw.in/spring-sale
linktwin links update linktw.in/spring-sale --expiry "2026-12-31 23:59:59"
linktwin links delete linktw.in/spring-sale --yes
```

A command that takes a link takes its numeric ID or its short URL (with or
without `https://`), never a bare alias: `linktwin links list` shows both.

Get your API key from the LinkTwin dashboard's **Tools & Integrations > CLI
Tool** page (https://linktw.in/user/tools/cli) or **Settings**
(https://linktw.in/user/settings). API access is included on every plan, and you
can [start free](https://linktw.in/pricing).

## Commands

- `login` / `logout` / `whoami` / `config`
- `links`: `create`, `list`, `get`, `update`, `delete`, `bulk-delete`,
  `bulk`, `bulk-undo` (`create` and `update` take `--tags`; `list` takes
  `--tags` and `--all-tags`)
- `tags`: `list`, `create`, `update`, `delete` (link tags)
- `webhooks`: `list`, `create`, `delete`, `test`, `events`
- `stats`: `link`, `dashboard`, `detailed`, `trend`
- `collections`: `list`, `get`, `create`, `update`, `assign`, `delete`
- `domains`: `list`, `add`, `update`, `delete`
- `pixels`: `list`, `get`, `create`, `update`, `assign`, `delete`
- `qr`: `list`, `get`, `create`, `update`, `delete`

Run `linktwin <command> --help` for details on any command.

## Global options

| Flag | Description |
| --- | --- |
| `--json` | Output raw JSON instead of formatted tables (ideal for scripting / `jq`) |
| `--api-key <key>` | Override the saved/env API key |
| `--base-url <url>` | Another LinkTwin address, only for testing (default `https://linktw.in`) |

### Bulk edit, tags and webhooks

`links bulk <op> --ids <ids>` changes up to 500 links at once. Without `--yes`
it only shows what would change (counts, before and after samples, the links
that cannot change and why); with `--yes` it runs the change step by step and
prints what changed, what failed and the undo command. `links bulk-undo
[edit-id]` takes it back for 24 hours (default: the last change).

| `<op>` | Flags |
| --- | --- |
| `destination` | `--url <url>` |
| `replace` | `--find <text> --replace <text> [--match-case]` |
| `utm` | `[--utm-mode add\|replace] --utm-source --utm-medium --utm-campaign --utm-term --utm-content` |
| `domain` | `--domain <domain>` |
| `expiry` | `--expiry "YYYY-MM-DD HH:MM"` (`""` removes it) |
| `clicklimit` | `--clicklimit <n>` (`0` or `""` removes it) |
| `pixels_add`, `pixels_remove` | `--pixels <ids>` |
| `collection_add`, `collection_remove` | `--collection <id>` |
| `tags_add`, `tags_remove` | `--tags <names>` (`tags_add` makes new names) |

```bash
linktwin links bulk utm --ids 12,14,15 --utm-source newsletter --utm-campaign spring   # preview
linktwin links bulk utm --ids 12,14,15 --utm-source newsletter --utm-campaign spring --yes
linktwin links bulk-undo

linktwin tags create spring --color "#16a34a"
linktwin links create https://example.com --tags spring,sale
linktwin links list --tags spring,sale --all-tags
linktwin tags delete 4 --yes

linktwin webhooks events                       # the events, e.g. link.created, link.clicked
linktwin webhooks create --url https://example.com/hooks --events link.created,link.clicked --links 12,14
linktwin webhooks test 7
linktwin webhooks delete 7 --yes
```

`webhooks create` prints the signing secret once: keep it. `tags delete` and
`webhooks delete` need `--yes`.

### Advanced link fields

Targeting and other structured fields can be passed as raw JSON via `--data`,
which is merged into the request body:

```bash
linktwin links create https://example.com --custom promo \
  --data '{"geotarget":[{"location":"Canada","link":"https://example.ca"}],
           "parameters":[{"name":"utm_source","value":"newsletter"}]}'
```

## Credential precedence

Flags, then the environment (`LINKTWIN_API_KEY`, `LINKTWIN_BASE_URL`), then the saved
config (`~/.linktwin/config.json`, mode `0600`), then the default base URL
`https://linktw.in`. The CLI sends your key and requests only to that address.

## Privacy

Each request names the CLI's version, the platform (e.g. `darwin`) and the Node.js
version (headers `X-Source` and `X-Device`), so LinkTwin can count CLI usage. The
CLI keeps no data besides the config file above.
[Privacy policy](https://linktw.in/page/privacy).

## Links

[LinkTwin](https://linktw.in) · [CLI page](https://linktw.in/cli) ·
[MCP server for AI agents](https://linktw.in/mcp-server) ·
[API docs](https://linktw.in/developers) ·
[Source and issues](https://github.com/LinkTwin/linktwin-mcp) · hello@linktw.in

## License

MIT
