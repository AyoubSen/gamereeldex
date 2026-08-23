import type { Game, GameStatus, Viewer } from '../types'
import {
  CURRENT_YEAR,
  depthAffinity,
  eraAffinity,
  fameOf,
  hasSignal,
  obscurityOf,
  platformAffinity,
} from './viewer'

/**
 * Deck ordering.
 *
 * The deck's question is "do you recognise this?", not "would you like this?".
 * Those want opposite orderings, which is why this file and `recommend.ts` are
 * separate and score almost nothing in common. A game nobody has heard of is a
 * wasted card here; over there it might be the best suggestion on the page.
 *
 * Everything below is deterministic. The same pool, statuses and viewer must
 * produce a byte-identical deck every time — a returning player who reloads
 * mid-session should find the same next card, not a reshuffle.
 */

/* ------------------------------------------------------ recognition score */

/**
 * How likely this game is to produce a *useful* answer, 0-100.
 *
 * Useful, not positive. A confident "no" is as valuable as a "yes"; what has no
 * value is a card the player has never heard of, because "never heard of it"
 * and "did not play it" are the same swipe and the model cannot tell them
 * apart afterwards.
 */
export function recognitionScore(g: Game, viewer?: Viewer): number {
  let score = g.popularity * 0.62

  // Ratings are a second reach signal with a different bias to `popularity`,
  // and log-scaled for the same reason: the distribution spans four orders of
  // magnitude and a linear term would let the top fifty games swamp everything.
  if (g.ratingCount > 0) {
    score += Math.min(20, (Math.log10(g.ratingCount + 1) / Math.log10(6001)) * 20)
  }

  // Acclaim, centred so that a merely average game contributes nothing.
  if (g.rating > 0) score += (g.rating - 72) * 0.28

  if (g.year) {
    const age = CURRENT_YEAR - g.year
    // There is no bonus for being new. A game released this year is close to a
    // guaranteed "not played" — most people have not got to it yet — and
    // promoting those spends deck slots on the one answer that is knowable in
    // advance.
    if (age < 1) score -= 12
    else if (age < 2) score -= 5
    // Still widely rated three decades on is the definition of canon, and canon
    // is exactly what a recognition deck wants.
    else if (age >= 25 && g.popularity >= 55) score += 4
  } else {
    // No release date at all is usually a placeholder entry rather than a game.
    score -= 15
  }

  // A card with no art cannot be recognised. It is filtered server-side, but a
  // record that arrives from search or a similar-games lookup can slip through.
  if (!g.coverUrl) score -= 16

  if (hasSignal(viewer)) {
    const fame = fameOf(g)
    score += eraAffinity(g.year, viewer.birthYear, fame) * viewer.confidence
    score += platformAffinity(g.platforms, viewer.platforms) * viewer.confidence
    score += depthAffinity(obscurityOf(g), viewer.depth) * viewer.confidence
  } else {
    // With no fit at all, lean harder on plain fame — it is the only thing
    // known, and a deck of famous games is a perfectly good cold start.
    score += g.popularity * 0.12
  }

  return Math.max(0, Math.min(100, score))
}

/* ---------------------------------------------------------- diversity */

/**
 * How much this game costs for looking like the ones just dealt.
 *
 * A pure score sort produces a deck that is technically optimal and miserable
 * to use: six Call of Duty games, then four Assassin's Creed, then every
 * PlayStation exclusive of 2009 in descending order. Recognition is clustered
 * by construction, so the interleave is not a nicety — without it the deck
 * stops feeling like it is asking about a life and starts feeling like it is
 * reading a catalogue.
 */
export function diversityPenalty(g: Game, recent: Game[]): number {
  if (!recent.length) return 0
  let penalty = 0

  const last6 = recent.slice(-6)
  const last5 = recent.slice(-5)
  const last3 = recent.slice(-3)
  const previous = recent[recent.length - 1]

  // The strongest clustering force by a distance. Franchises in games run to
  // twenty entries, and without this one series can own an entire session.
  if (g.franchise && last6.some((r) => r.franchise === g.franchise)) penalty += 40

  // Second strongest. A studio's catalogue is recognised as a block — someone
  // who knows one Rockstar game knows all of them — so repeating a developer
  // asks a question that has effectively already been answered.
  if (g.developer && last5.some((r) => r.developer === g.developer)) penalty += 26

  for (const r of last3) {
    penalty += g.genres.filter((x) => r.genres.includes(x)).length * 9
    penalty += g.themes.filter((x) => r.themes.includes(x)).length * 8
    if (r.year && g.year && r.year === g.year) penalty += 12
  }

  // Two in a row on the same platform line reads as the deck getting stuck on
  // one era of one household.
  if (previous && g.platforms.length && previous.platforms.length) {
    const shared = g.platforms.filter((p) => previous.platforms.includes(p))
    if (shared.length && g.platforms.length <= 2 && previous.platforms.length <= 2) penalty += 22
  }

  // Same decade three times running.
  if (g.year && last3.length === 3) {
    const decade = Math.floor(g.year / 10)
    if (last3.every((r) => r.year && Math.floor(r.year / 10) === decade)) penalty += 14
  }

  return penalty
}

/**
 * Recovery after a hard run.
 *
 * Two cards in a row the player almost certainly did not recognise is the point
 * where a session starts feeling like a quiz they are failing. The next card
 * gets pulled back toward something familiar — not to flatter them, but because
 * a player who quits has stopped producing answers entirely.
 */
function recoveryBonus(g: Game, recent: Game[], viewer?: Viewer): number {
  const last2 = recent.slice(-2)
  if (last2.length < 2) return 0
  const wasHard = last2.every((r) => recognitionScore(r, viewer) < 42)
  if (!wasHard) return 0
  return recognitionScore(g, viewer) > 60 ? 18 : 0
}

/* ------------------------------------------------------------- franchise */

/**
 * Whether an earlier entry in this series is still unanswered.
 *
 * Asking about Mass Effect 2 before Mass Effect is a worse question in both
 * directions: a "yes" tells us nothing we would not have got from the first
 * game, and a "no" is ambiguous between "never played the series" and "played
 * the first one and stopped". Ordering within a series is nearly free
 * information and it makes every answer sharper.
 */
export function blockedByFranchise(
  g: Game,
  pool: Game[],
  statuses: Record<string, GameStatus>,
): boolean {
  if (!g.franchise || g.franchiseOrder === undefined) return false
  return pool.some(
    (other) =>
      other.franchise === g.franchise &&
      other.franchiseOrder !== undefined &&
      other.franchiseOrder < g.franchiseOrder! &&
      (statuses[other.id] ?? 'unresolved') === 'unresolved',
  )
}

/* --------------------------------------------------------------- ordering */

/** How far ahead the greedy interleave looks for a better-fitting next card. */
const LOOKAHEAD = 14

/**
 * The cost of reaching further down the list for diversity's sake.
 *
 * Without it, diversity wins every argument and drags a much weaker card
 * forward just because it happens to be a different genre. This is what keeps
 * the interleave a tiebreak rather than a second ranking.
 */
const POSITION_COST = 2.5

export interface RankOptions {
  viewer?: Viewer
  /** The tail of the already-queued deck, so a refill does not repeat itself. */
  seed?: Game[]
  statuses?: Record<string, GameStatus>
  pool?: Game[]
}

export function rankDeck(games: Game[], opts: RankOptions = {}): Game[] {
  const { viewer, seed = [], statuses, pool } = opts

  // Dedupe on identity *and* on name+year: IGDB carries genuine duplicates
  // (regional entries, re-listings) that survive the game_type filter, and two
  // cards for the same game is the most obviously broken thing a deck can do.
  const seen = new Set<string>()
  const candidates: { game: Game; base: number }[] = []

  for (const g of games) {
    const key = `${g.name.toLowerCase()}:${g.year}`
    if (seen.has(key) || seen.has(g.id)) continue
    if (statuses && (statuses[g.id] ?? 'unresolved') !== 'unresolved') continue
    if (pool && statuses && blockedByFranchise(g, pool, statuses)) continue
    seen.add(key)
    seen.add(g.id)
    candidates.push({ game: g, base: recognitionScore(g, viewer) })
  }

  // Ties broken on id so the sort is total and therefore reproducible. A
  // partial order here would let the engine's sort stability decide the deck.
  candidates.sort((a, b) => b.base - a.base || a.game.id.localeCompare(b.game.id))

  const out: Game[] = []
  const recent: Game[] = [...seed]

  while (candidates.length) {
    const window = candidates.slice(0, LOOKAHEAD)

    let bestIndex = 0
    let bestValue = -Infinity
    for (let i = 0; i < window.length; i++) {
      const { game, base } = window[i]
      const value =
        base - diversityPenalty(game, recent) + recoveryBonus(game, recent, viewer) - i * POSITION_COST
      if (value > bestValue) {
        bestValue = value
        bestIndex = i
      }
    }

    const [chosen] = candidates.splice(bestIndex, 1)
    out.push(chosen.game)
    recent.push(chosen.game)
    if (recent.length > 8) recent.shift()
  }

  return out
}

/* ------------------------------------------------------------ exploration */

/**
 * Every seventh card ignores the fit entirely.
 *
 * The rate-based fitting in `viewer.ts` is robust to *unequal* exposure, but it
 * cannot recover from *zero* exposure. If the model concludes a player has no
 * Sega history, the deck stops showing Sega games, no rate can ever be measured
 * for them, and the conclusion becomes permanent regardless of whether it was
 * right. There has to be a channel the fit cannot close.
 *
 * A fixed cadence over a sorted pool rather than a random draw, because the
 * whole deck is otherwise deterministic and one random slot would make a
 * reload produce a different session.
 */
export const EXPLORE_EVERY = 7
const EXPLORE_START = 3

export function withExploration(games: Game[], opts: RankOptions = {}): Game[] {
  if (!hasSignal(opts.viewer)) return rankDeck(games, opts)

  const tuned = rankDeck(games, opts)
  // The same pool ranked as if nothing were known about the player.
  const explore = rankDeck(games, { ...opts, viewer: undefined })

  const out: Game[] = []
  const used = new Set<string>()
  let t = 0
  let e = 0

  for (let slot = 0; out.length < tuned.length; slot++) {
    const wantExplore = slot >= EXPLORE_START && (slot - EXPLORE_START) % EXPLORE_EVERY === 0

    if (wantExplore) {
      while (e < explore.length && used.has(explore[e].id)) e++
      if (e < explore.length) {
        out.push(explore[e])
        used.add(explore[e].id)
        e++
        continue
      }
    }

    while (t < tuned.length && used.has(tuned[t].id)) t++
    if (t >= tuned.length) break
    out.push(tuned[t])
    used.add(tuned[t].id)
    t++
  }

  return out
}
