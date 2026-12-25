# Pulse MCP server

A Model Context Protocol server that answers questions about your Pulse analytics data. Every tool is read-only. Calls go through the Pulse API with your credential, so the same user and team permission checks apply as in the web app, and the server holds no data access of its own.

## Local setup

You need Node 20 or newer and an API key from Pulse settings. Point your MCP client at the package and set two environment variables:

```json
{
  "mcpServers": {
    "pulse": {
      "command": "npx",
      "args": ["-y", "@pulselytics/mcp"],
      "env": {
        "PULSE_URL": "https://analytics.example.com",
        "PULSE_API_KEY": "your-api-key"
      }
    }
  }
}
```

`PULSE_URL` is the address of your Pulse instance. If the API lives somewhere other than `/api` under that host, set `PULSE_API_URL` to the full API base URL instead; it takes precedence. `PULSE_API_TOKEN` accepts a bearer credential in place of, or alongside, `PULSE_API_KEY`. With a key but no URL, requests go to a local instance at `http://localhost:3000/api`.

The server speaks over stdio and takes no arguments. Tool call logs go to stderr as JSON lines, so stdout stays clean for protocol traffic. If no credential variable is set, it prints what to set and exits.

## What you can ask

The tools cover the questions people usually ask of their analytics: which websites exist, when their data starts, headline totals and trends, ranked breakdowns by page, referrer, country, browser and campaign tags, visitors right now, individual events and their custom properties, visitor sessions and what one visitor did, annotations, saved segments and cohorts, and reports for funnels, goals, journeys, retention, attribution, revenue, page performance and engagement, including time on page. Identified users count once in retention across sessions and devices.

A typical exchange starts by listing websites to find the right ID, then asks for stats or a breakdown over a date range. Dates are ISO 8601, and the end of a range defaults to now. Most tools accept filters, for example only mobile visitors from one country, and long lists page rather than returning everything at once.

Errors come back as tool results with a short code, such as `invalid_date`, `access_denied` or `rate_limited`, and a plain message saying what to check. Stack traces and credential material are never included.

## Embedding in your own server

If you host Pulse yourself, you can mount the same tools over streamable HTTP instead of stdio. Verify the caller's credential first, then hand the handler the result:

```ts
import { PulseClient } from "@pulselytics/api-client";
import { createPulseMcpHttpHandler } from "@pulselytics/mcp";

const handler = createPulseMcpHttpHandler({
  createClient: (authInfo) =>
    new PulseClient({
      baseUrl: "https://analytics.example.com/api",
      apiKey: authInfo.token,
    }),
});

// In your route, after verifying the bearer credential:
const response = await handler.fetch(request, {
  authInfo: { token, clientId, scopes: [] },
});
```

A request that arrives without `authInfo` fails, because the handler never guesses at credentials. `createPulseMcpServer({ client })` builds the underlying server directly if you want to attach your own transport, and you can pass a custom `tools` array to change what is registered. `resolveClientOptions(env)` turns the environment variables above into client options, which is what the stdio entry uses.
