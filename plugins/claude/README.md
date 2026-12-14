# LinkTwin for Claude

The official [LinkTwin](https://linktw.in) plugin for Claude. It connects Claude to the hosted LinkTwin MCP server at `https://mcp.linktw.in/mcp`, so you manage your LinkTwin account in plain language: no API key and nothing to install.

LinkTwin makes links that open in the app. A YouTube, Amazon or Spotify link shared on Instagram, TikTok or Facebook usually opens in that app's in-app browser, where people are signed out. A LinkTwin [deep link](https://linktw.in/mcp-server) opens the YouTube, Amazon or Spotify app on the phone instead (100+ apps), and the web when the app is not installed.

## What Claude can do with it

- Create short links and deep links with a custom alias, your branded domain, a password, an expiry date or click limit, geo, device and language targeting, A/B tests and UTM parameters.
- Change up to 500 links at once, with a preview first and a 24-hour undo.
- Create QR codes for a link, text, vCard, email, phone, SMS or Wi-Fi.
- Read click analytics by country, city, referrer, browser, device, language and hour.
- Organize links with tags and collections, add retargeting pixels, and send new links and clicks to your server with signed webhooks.

Every tool has a title and the MCP hints: reads run freely, and every change or delete is marked destructive so Claude asks first.

## Sign-in and access

The first time Claude uses LinkTwin, it asks you to sign in to your LinkTwin account and shows what it requests before you press **Allow**: read access, or read and write. API access is included on every LinkTwin plan, and you can start with a [free account](https://linktw.in/user/register).

To disconnect, open **Connected apps** on the [Webhooks page](https://linktw.in/user/tools/webhooks) of your dashboard: it ends every token of that app at once.

The hosted server keeps no data of its own: it passes each request to the LinkTwin API with your token and logs one line per request, without tool arguments or answers.

## Example prompts

- "Make a short link for my latest YouTube video that opens the YouTube app"
- "Which of my links got the most clicks this month, and from which countries?"
- "Create a QR code for my Amazon product link with utm_source=flyer"

## Links

- Documentation: https://linktw.in/mcp-server
- Privacy policy: https://linktw.in/page/privacy
- Terms: https://linktw.in/page/terms
- Support: hello@linktw.in or https://github.com/LinkTwin/linktwin-mcp/issues
- Run it on your own computer instead (API key): the [npm package](https://www.npmjs.com/package/@linktwin/mcp) `@linktwin/mcp`, described in the [repository README](https://github.com/LinkTwin/linktwin-mcp#readme).
