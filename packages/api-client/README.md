# Pulse API client

A typed client for the Pulse analytics API. It works in Node and in browsers, and in any other runtime that provides a global `fetch`. If yours does not, pass your own fetch implementation in the options.

## Install

```bash
npm install @pulselytics/api-client
```

## Use

```ts
import { PulseClient } from "@pulselytics/api-client";

const client = new PulseClient({
  baseUrl: "https://analytics.example.com/api",
  apiKey: process.env.PULSE_API_KEY,
});

const websites = await client.listWebsites({ includeTeams: true });
const stats = await client.getWebsiteStats({
  websiteId: websites[0].id,
  startAt: Date.now() - 30 * 24 * 60 * 60 * 1000,
  endAt: Date.now(),
});
```

`baseUrl` points at the API root: the host root plus `/api`, as above. The default is `http://localhost:3000/api`, which suits a local instance. An invalid base URL, or one that is not http or https, throws at construction instead of failing on the first call.

Every operation is a method named after it, such as `listWebsites`, `getWebsiteStats` or `createTeam`. Each method takes one flat input object. Path parameters, query parameters and body fields all sit side by side in that object, and the client sorts them into the path, the query string and the JSON body for you. A second argument carries per-request headers and an abort signal:

```ts
const controller = new AbortController();
const events = await client.getWebsiteEvents(
  { websiteId, startAt, endAt, page: 1, pageSize: 50 },
  { signal: controller.signal },
);
```

Engagement and retention read the same reports the dashboard shows:
`getPulseWebsitesWebsiteIdEngagement` returns time on page per page
(visible time only), and `getWebsiteRetention` counts identified
users once across sessions and devices.

The exported `API_VERSION` is the Pulse release this client was
generated for. It matches the package version and the version in the
OpenAPI document the server serves at `/api/openapi`.

If you do not know an operation name at compile time, `client.call("getWebsiteStats", input)` does the same thing by name. The exported `operations` table lists every operation with its method, path and parameters, so you can look the surface up at runtime.

## Credentials

Pass `token` for a login token, or `apiKey` for an API key created in Pulse settings. An API key is sent in the `x-pulse-api-key` header and also as the bearer credential when no token is given, so either option works on its own. When both are given, the token is the bearer credential and the key still goes in its own header. Extra `headers` are sent on every request and win over the credential headers on a name clash.

`client.withToken(token)` returns a new client with the bearer credential replaced and any API key dropped, keeping the base URL, headers, fetch and timeout. That is handy right after a login:

```ts
const anonymous = new PulseClient({ baseUrl });
const { token } = await anonymous.login({ username, password });
const client = anonymous.withToken(token);
```

Nothing is stored or refreshed for you. When a login token expires, calls fail with an unauthorised error and your code decides what to do next.

## Errors

A failed call throws `PulseApiError`. It carries the HTTP `status`, a short `code` such as `unauthorized` or `rate-limited`, the server `message` when there is one, the request `method` and `url`, and the parsed response `body`. The getters `isUnauthorized`, `isForbidden`, `isNotFound`, `isRateLimited` and `isServerError` cover the common branches, and `isPulseApiError(error)` narrows an unknown error:

```ts
import { isPulseApiError } from "@pulselytics/api-client";

try {
  await client.getWebsite({ websiteId });
} catch (error) {
  if (isPulseApiError(error) && error.isNotFound) {
    // No such website, or this credential cannot see it.
  }
  throw error;
}
```

Network failures and timeouts throw `PulseApiError` too, with `status` 0 and code `network-error` or `timeout`, and the original error kept on `cause`. An abort from a signal you passed reaches you exactly as fetch raised it.

## Timeouts

Set `timeout` in the options to abort a request that takes longer than that many milliseconds. A signal you pass per request still works alongside it.

## Older calling form

Some website methods also accept the older positional form, for example `client.getWebsiteStats(websiteId, { startAt, endAt })`. It is kept for upgraders and marked deprecated. New code should use the flat input object.
