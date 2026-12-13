# Installing the LinkTwin MCP server (guide for AI agents)

This file tells an AI agent (Cline, Claude Code, Cursor and others) how to set up
the LinkTwin MCP server for a user. LinkTwin (https://linktw.in) makes short links
and deep links that open YouTube, Amazon, Spotify and 100+ apps in the app, QR
codes, UTM links and click analytics. Follow the steps in order.

## 1. Requirements

- Node.js 18 or newer (`node --version`). No global install is needed; the
  server runs with `npx`.
- A LinkTwin account and its API key. The user finds the key on
  https://linktw.in/user/settings (section "API") or on
  https://linktw.in/user/tools/mcp-server. API access is included on every plan,
  and a free account works (https://linktw.in/pricing). Ask the user for the key;
  never guess it and never write it anywhere but the client's MCP settings.

## 2. Add the server to the client configuration

Add this entry to the client's MCP settings file and replace
`your_api_key_here` with the user's key:

```json
{
  "mcpServers": {
    "linktwin": {
      "command": "npx",
      "args": ["-y", "@linktwin/mcp"],
      "env": {
        "LINKTWIN_API_KEY": "your_api_key_here"
      }
    }
  }
}
```

Where the file lives:

- Cline: the MCP settings opened from the MCP Servers panel
  (`cline_mcp_settings.json`).
- Claude Desktop: `claude_desktop_config.json`.
- Claude Code: `claude mcp add linktwin --scope user -e LINKTWIN_API_KEY=your_api_key_here -- npx -y @linktwin/mcp`
- Cursor: `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` in the project.
- Windsurf: `~/.codeium/windsurf/mcp_config.json`.
- VS Code: `.vscode/mcp.json`, with `"servers"` in place of `"mcpServers"` and
  `"type": "stdio"` on the entry.

Leave `LINKTWIN_BASE_URL` out of `env`: the server then uses `https://linktw.in`.
Another address is only for testing.

## 3. Verify

Restart the client or reload its MCP servers. The server lists 46 tools, for
example `create_link`, `list_links`, `get_link_stats`, `create_qr_code`,
`bulk_edit_links`, `list_link_tags` and `create_webhook`. A quick test: call
`get_account`. If it answers with the account's plan and usage, the key works.

## 4. Changing and deleting

Every tool says what it does in its annotations: the reads have
`readOnlyHint: true`; every change, delete, bulk edit, undo and webhook test has
`destructiveHint: true`. `bulk_edit_links` changes up to 500 links at once;
`preview_bulk_edit` with the same input shows the change without making it, and
`undo_bulk_edit` takes it back for 24 hours.

## 5. Troubleshooting

- Every call answers "Missing LinkTwin API key": the `LINKTWIN_API_KEY` variable
  is not set. Check the `env` block and restart the client.
- Auth errors on every call: the key is wrong or was regenerated. The user can
  copy the current key from https://linktw.in/user/settings.
- Plan limit errors are returned as tool results flagged `isError`, with the
  message from the API. They are not installation problems.
- `npx` not found: install Node.js 18 or newer from https://nodejs.org.
