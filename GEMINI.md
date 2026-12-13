# LinkTwin

The `linktwin` MCP server manages the user's LinkTwin account (https://linktw.in):
short links and deep links that open YouTube, Amazon, Spotify and 100+ apps in the
app, QR codes, UTM parameters, branded domains, retargeting pixels, collections,
tags, webhooks and click analytics.

- A tool that takes a link (`get_link`, `update_link`, `delete_link`,
  `get_link_stats`) takes its numeric id or its full short URL, not a bare alias.
- `preview_bulk_edit` shows what a bulk edit of up to 500 links would change
  without changing anything; `bulk_edit_links` takes the same input and applies
  it; `undo_bulk_edit` takes it back for 24 hours.
- The tools that change or delete something are marked `destructiveHint: true`.
- `get_account` shows the plan, limits and usage; plan limits come back as tool
  errors with the API's message.
