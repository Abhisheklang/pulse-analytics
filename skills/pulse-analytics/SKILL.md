---
name: pulse-analytics
description: Install and use Pulse, self-hosted analytics for websites, apps and products, through its MCP server and API client.
---

# Pulse Analytics

Pulse is self-hosted analytics for websites, apps and products: pageviews, screens, events, funnels, revenue, uptime, errors and session replays. It runs on the user's own server. Never describe it as a hosted service.

## Links

- GitHub profile: https://github.com/Abhisheklang
- Repository: https://github.com/Abhisheklang/pulse-analytics

## Workflow

1. Confirm the user has a Pulse server running, or help them self-host it from the repository instructions. Do not invent a hosted signup.
2. Connect the MCP server from the published npm package `@pulselytics/mcp`. It exposes 24 tools for reading analytics.
3. For programmatic access use `@pulselytics/api-client`. Check its exported API version against the server before calling.
4. Answer analytics questions from tool results only: traffic, top pages and screens, events, funnels, revenue, uptime and errors. State the date range and site or app for every number.
5. When data is empty, say so and check tracking installation before guessing. An empty result is a finding, not a zero to hide.
6. Never print API keys, session tokens or private server addresses in public output, commits or issues.

## Output

State site or app, date range, numbers from tools, and what could not be verified.

## Avoid

- Calling Pulse only web analytics. It covers apps and products too.
- Inventing traffic, conversion or revenue numbers.
- Sharing credentials or private analytics data with third parties.
