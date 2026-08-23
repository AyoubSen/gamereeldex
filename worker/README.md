# Checkpoint IGDB gateway

A standalone TypeScript Cloudflare Worker that keeps Twitch credentials out of
the browser and exposes a small, validated GET API. Callers cannot submit raw
APICalypse.

## Setup

```sh
cd worker
npm install
```

For local development, create an ignored `worker/.dev.vars`:

```dotenv
TWITCH_CLIENT_ID="your Twitch application client ID"
TWITCH_CLIENT_SECRET="your Twitch application client secret"
ALLOWED_ORIGINS="http://localhost:5173,https://checkpoint.example.com"
```

Then run `npm run dev`. Origins are trimmed when the comma-separated setting is
read, but each request `Origin` must otherwise match an entry exactly. A present
but unlisted origin receives `403`; requests without an `Origin` remain usable
for server-to-server calls and command-line diagnostics.

For deployment, configure `TWITCH_CLIENT_ID` and `ALLOWED_ORIGINS` as Worker
variables in Cloudflare, and configure the credential as a secret:

```sh
npx wrangler secret put TWITCH_CLIENT_SECRET
npm run deploy
```

Do not put real values in `wrangler.jsonc`. The client ID and allowed origins can
be set in the Cloudflare dashboard under **Settings > Variables and Secrets**;
the client secret must use the Secret type. `keep_vars` is enabled so Wrangler
deployments preserve those dashboard-managed bindings.

## HTTP contract

All game endpoints return:

```json
{
  "data": [{ "id": 1942, "name": "Example" }],
  "meta": { "count": 1, "limit": 24, "offset": 0 }
}
```

The game objects are predictable IGDB records intended for frontend
normalization. Fields include identity and descriptions, release/rating
data, cover, genres, themes, platforms, franchises, current collections,
developer/publisher involved companies, similar game IDs, and current
`game_type`. Missing optional IGDB fields are simply absent.

Errors use `{ "error": { "code": "invalid_query", "message": "..." } }`.
Unknown and duplicate query parameters are rejected. Limits are `1..50`, offsets
are `0..5000`, years are `1950` through two years beyond the current year, and
ID lists contain positive decimal integers only, except `gameTypeIds`, which
also accepts IGDB's main-game value `0`.

| Route | Query parameters | Behavior |
|---|---|---|
| `GET /health` | none | Liveness; does not call Twitch or IGDB |
| `GET /v1/games/discover` | `limit=24`, `offset=0`, `sort=popular\|rated\|recent`, `yearFrom`, `yearTo`, `genreIds`, `themeIds`, `platformIds`, `gameTypeIds` | Filtered catalogue page with covers |
| `GET /v1/games/search` | required `q` (2-80 chars), `limit=20`, `offset=0`, `gameTypeIds` | IGDB text search with escaped input |
| `GET /v1/games/by-ids` | required `ids` (up to 50) | Exact lookup, returned in requested ID order |
| `GET /v1/games/probe` | `limit=12`, `offset=0`, `yearFrom`, `yearTo`, `minRatingCount`, `genreIds`, `themeIds`, `platformIds`, `excludePlatformIds`, `gameTypeIds` | Well-rated calibration candidates; exclusions keep ownership probes platform-specific |

Comma-separated ID filters default `gameTypeIds` to main games, remakes,
remasters, expanded games, and ports (`0,8,9,10,11`). Passing `gameTypeIds`
replaces that default. Multiple filter groups are combined with AND; IGDB
handles IDs within one group as its relation-list match.

Allowed origins receive preflight support for `GET` and `Content-Type`. Only the
listed paths accept `OPTIONS`; other routes return `404`.

## Token behavior

The Worker uses Twitch's client-credentials flow. A token is cached in module
memory and considered expired early (up to 60 seconds before Twitch's expiry).
Concurrent refreshes in the same isolate share one promise. An IGDB `401`
invalidates the cached token, refreshes it, and retries that IGDB request once.

Module memory is isolate-local and ephemeral: cold starts and separate
Cloudflare isolates each obtain their own token, and deployments discard cached
state. This can cause occasional duplicate token requests across isolates but is
correct for a first version. Durable Objects or KV are not needed unless token
request volume becomes material.

The gateway does not add an IGDB response cache or a distributed rate limiter.
IGDB currently limits clients to four requests per second, so callers should
avoid bursty fan-out and handle `429` responses.

## Verification

```sh
npm run typecheck
npm test
```

Live IGDB requests require real credentials and are intentionally not part of
the unit tests.
