# Checkpoint

A recognition deck for video games. Swipe through cards and answer one question
— *have you played this?* — and the app rebuilds your gaming history, works out
roughly when you were playing and on what, and recommends from there.

Third in a line: [`recall`](../recall) does film and TV against TMDB,
[`soumatou`](../soumatou) does anime against AniList. This one does games
against IGDB.

## The idea

It is not a tracker. Typing three hundred games into a list is work nobody
finishes; recognising a cover in half a second is not. So the app only ever asks
the easy question, and derives everything else:

- **When you were playing** — from which release years you recognise. The
  formative window peaks at age **13**, younger than film (18) or anime (16),
  because a console is a childhood object.
- **What you played on** — from which platform-exclusives you recognise. A PS2
  exclusive is *impossible* to have played without a PS2, which makes it a
  sharper signal than film's language axis ever was.
- **How deep you go** — a *ceiling* on obscurity, not a preference for it.

Nothing is asked directly, and every derived term is scaled by a confidence
value, so a thin fit degrades back to plain popularity ordering instead of
guessing hard and being loudly wrong.

## Two rankers, deliberately opposed

`data/ranking.ts` orders the deck and **rewards** reach — a game you have never
heard of is a wasted question, since "never heard of it" and "did not play it"
are the same swipe.

`data/recommend.ts` builds *For You* and **penalises** it — discovery should not
collapse into the same famous games as the deck. A neutral *Not played yet*
answer may resurface when it genuinely fits; explicit disinterest never does.
It aims *just past* your depth ceiling where the deck aims just inside it.

Every time these have been collapsed into one scorer, the result is a page
recommending the ten most famous games of the last decade.

## Running it

```sh
npm install
npm run dev
```

Works immediately against a built-in catalogue of ~130 games — every screen
functions, the pool is just small and the cards use gradient placeholders
instead of art.

### The full catalogue

IGDB supplies actual portrait covers, curated themes, franchises, companies, and
similar-game links. It authenticates through Twitch and cannot be called safely
from a browser, so `worker/` contains a narrow Cloudflare Worker gateway.

1. Register a Twitch application at <https://dev.twitch.tv/console/apps>.
2. Install and configure the Worker:

```sh
cd worker
npm install
# create .dev.vars as described in worker/README.md
npm run dev
```

3. Point the frontend at it:

```sh
cp .env.example .env
# VITE_IGDB_API_URL=http://localhost:8787
npm run dev
```

For production, set `TWITCH_CLIENT_ID` and `ALLOWED_ORIGINS` on the Worker, store
`TWITCH_CLIENT_SECRET` with `wrangler secret put`, deploy it, and put the Worker
URL in the frontend's `VITE_IGDB_API_URL`. The secret and Twitch access token
must never use a `VITE_` prefix.

Then verify the deployed data path:

```sh
VITE_IGDB_API_URL=https://your-worker.workers.dev npm run verify
```

`verify` checks health, discovery, covers, metadata, ordered ID lookup, probes,
search, and the public image CDN. It is deliberately not in CI because it spends
real IGDB request budget.

## Why the gateway exists

The browser only receives normalized public catalogue data. The Worker owns
Twitch authentication and exposes four validated read operations; callers
cannot submit arbitrary IGDB query language. This is slightly more deployment
work than a browser API key, but it solves the actual product requirement:
recognizable portrait covers rather than landscape screenshots cropped into a
card.

When the gateway is absent, the app uses the bundled catalogue. When a configured
gateway fails on the first online fill, that same catalogue becomes the fallback.
It is no longer preloaded ahead of IGDB, so placeholder cards cannot suppress the
first online request.

## Commands

| | |
|---|---|
| `npm run dev` | Dev server |
| `npm test` | Model, IGDB normalization and render tests |
| `npm run build` | Typecheck and bundle |
| `npm run lint` | oxlint |
| `npm run verify` | Live deployed-gateway assertions |
| `npm run worker:dev` | Run the Worker locally |
| `npm run worker:check` | Typecheck and test the Worker |
| `npm run worker:deploy` | Deploy the Worker |

## Layout

```
scripts/            verify-igdb.ts — live gateway assertions
worker/             Cloudflare Worker; Twitch auth and narrow IGDB API
src/
  types.ts          Game, Viewer, GameStatus — the shared vocabulary
  data/
    igdb/           transport, normalization, covers and platform mapping
    providers/      CatalogProvider seam + the offline catalogue
    viewer.ts       era / platform / depth model, and the fitting
    ranking.ts      deck order: recognition, diversity, exploration
    recommend.ts    For You: the inverse
    calibration.ts  probe selection
    franchise.ts    series inference + clustering
    cache.ts pool.ts backup.ts profile.ts
  store/            state, migrations, the discovery walk
  ui/               Shell, deck, library, For You, profile, onboarding
```

## Notes on the shape of it

**Answers are the only irreplaceable thing.** They are written to IndexedDB as
they are made, migrations *refuse* rather than discard, a quota failure sheds
the game pool rather than the answers, and there is a JSON export. There is no
account, which also means there is no copy anywhere else.

**The deck is deterministic.** Same pool, same answers, same viewer produces a
byte-identical order. A reload mid-session returns the same next card.

**Three gestures, four answers.** Right/left/up are played / not played yet /
want to play. A played answer opens a quick progress and optional sentiment
follow-up. `unsure` is button-and-keyboard only — down competes with scrolling
on every touch device, and four directions was one too many in the app this
descends from.

**Feedback loops are defended against explicitly.** The deck decides what gets
shown and is itself ordered by the fit, so the fit is computed from *rates*
rather than counts, and every seventh card ignores the fit entirely. Without
that second part, a model that concludes "no Sega history" stops showing Sega
games, no rate can ever be measured, and the conclusion becomes permanent
whether or not it was right.

**Tests exist here.** `recall` has none — its scoring is only reachable through
console hooks. The scoring is where all the value is and it is already pure, so
the suite was close to free. It caught two real model bugs on the first run.

**The provider seam contains the external API.** IGDB response fields stop at
`data/igdb/normalize.ts`; screens, scoring, persistence, and the offline
catalogue all speak the shared `Game` shape.
