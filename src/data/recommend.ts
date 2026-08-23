import type { Game, GameStatus, Recommendation, TasteProfile, Viewer } from '../types'
import { answeredFranchises } from './franchise'
import { tasteVectors, type TasteVectors } from './profile'
import { CURRENT_YEAR, depthCeiling, eraAffinity, fameOf, hasSignal, obscurityOf } from './viewer'

/**
 * For You.
 *
 * This file inverts the deck. `ranking.ts` rewards reach, because a game nobody
 * has heard of is a wasted question — a recommender must not, because a game
 * the player has already heard of is a wasted recommendation. The two share the
 * viewer model and almost nothing else, and every time they have been collapsed
 * into one scorer the result has been a page that recommends the ten most
 * famous games of the last decade.
 */

/**
 * Below this the profile is noise.
 *
 * Three played games is not a taste, it is three games, and a recommender that
 * fires on it produces confident nonsense that teaches the player not to trust
 * the page. Better to say "keep swiping" and mean it.
 */
export const MIN_PLAYED_FOR_RECS = 5

const MAX_RESULTS = 40

export interface RecommendOptions {
  profile: TasteProfile
  pool: Game[]
  statuses: Record<string, GameStatus>
  viewer?: Viewer
  /** Games surfaced by IGDB's `similar_games` — scored, not trusted. */
  seeded?: Set<string>
}

export function recommend(opts: RecommendOptions): Recommendation[] {
  const { profile, pool, statuses, viewer, seeded } = opts
  if (profile.playedCount < MIN_PLAYED_FOR_RECS) return []

  const vectors = tasteVectors(profile, pool)
  const excludedFranchises = answeredFranchises(pool, statuses)

  const out: Recommendation[] = []

  for (const game of pool) {
    if ((statuses[game.id] ?? 'unresolved') !== 'unresolved') continue

    // Whole-franchise exclusion, not just the answered entry. Recommending
    // Portal 2 to someone who played Portal is a reminder, not a
    // recommendation, and the same goes for the next Assassin's Creed.
    if (game.franchise && excludedFranchises.has(game.franchise)) continue

    const scored = scoreCandidate(game, vectors, profile, viewer, seeded?.has(game.id) ?? false)
    if (scored.score <= 0) continue
    out.push(scored)
  }

  return out
    .sort((a, b) => b.score - a.score || a.game.id.localeCompare(b.game.id))
    .slice(0, MAX_RESULTS)
}

/* ---------------------------------------------------------------- scoring */

/** Themes are capped so no single axis can carry a recommendation alone. */
const THEME_CAP = 46
const GENRE_CAP = 20

function scoreCandidate(
  game: Game,
  v: TasteVectors,
  profile: TasteProfile,
  viewer: Viewer | undefined,
  wasSeeded: boolean,
): Recommendation {
  let score = 0
  const reasons: string[] = []

  /* ---- themes: the main signal */
  //
  // Themes over genres, and it is not close. IGDB's ~23 genres put Dark Souls
  // and Kirby both under "Adventure"; the themes — Horror, Fantasy, Survival —
  // are what actually separate them. Genres are kept as a weak secondary
  // because a few of them (Racing, Sport, Strategy) really are the whole story.
  const themeHits = game.themes
    .map((t) => ({ name: t, weight: v.themes.get(t) ?? 0 }))
    .filter((t) => t.weight > 0)
    .sort((a, b) => b.weight - a.weight)

  if (themeHits.length) {
    // Diminishing returns: matching one strong theme is meaningful, matching
    // five is usually just a game with a lot of tags on it.
    let themeScore = 0
    themeHits.forEach((t, i) => {
      themeScore += t.weight * 26 * (1 / (1 + i * 0.45))
    })
    score += Math.min(THEME_CAP, themeScore)

    // Lead with the most *distinctive* shared theme, not the strongest. Without
    // the frequency divisor every card on the page reads "because you play a
    // lot of action", which is true of everyone and tells the player nothing.
    const lead = [...themeHits].sort(
      (a, b) =>
        b.weight / Math.log10((v.themeFrequency.get(b.name) ?? 1) + 9) -
        a.weight / Math.log10((v.themeFrequency.get(a.name) ?? 1) + 9),
    )[0]
    reasons.push(`Because you play a lot of ${lead.name.toLowerCase()}`)
  }

  /* ---- genres: weak secondary */
  const genreHits = game.genres.filter((g) => (v.genres.get(g) ?? 0) > 0.3)
  if (genreHits.length) {
    score += Math.min(GENRE_CAP, genreHits.reduce((s, g) => s + (v.genres.get(g) ?? 0), 0) * 8)
    if (!reasons.length) reasons.push(`More ${genreHits[0].toLowerCase()}`)
  }

  /* ---- developer */
  const devWeight = game.developer ? (v.developers.get(game.developer) ?? 0) : 0
  if (devWeight > 0) {
    score += 10 * devWeight
    reasons.push(`You have played more from ${game.developer}`)
  }

  /* ---- acclaim, capped hard */
  //
  // Acclaim is not taste. It belongs in the score because a well-made game is a
  // safer bet than a badly-made one, but if it is allowed to dominate the page
  // becomes a Metacritic top-40 list that ignores everything the player
  // actually answered.
  if (game.rating > 0) {
    const relative = profile.averageRating > 0 ? game.rating - profile.averageRating : game.rating - 75
    score += Math.max(-16, Math.min(16, relative * 0.5))
    if (game.rating >= 88 && reasons.length < 2) reasons.push('Very highly rated')
  }

  /* ---- era, at half the deck's weight */
  //
  // Deliberately weaker here than in ranking. Being outside the formative
  // window is a reason the player might not *recognise* something — which is
  // what the deck cares about — but it is a poor reason to think they would not
  // enjoy it, which is what this page is for.
  if (hasSignal(viewer)) {
    score += eraAffinity(game.year, viewer.birthYear, fameOf(game)) * 0.5 * viewer.confidence

    /* ---- depth, inverted */
    //
    // The deck aims *inside* the ceiling, where recognition is likely. The
    // recommender aims just *past* it, because inside it is mostly games the
    // player has already seen. This is the single clearest expression of the
    // two files wanting opposite things.
    const obsc = obscurityOf(game)
    const ceiling = depthCeiling(viewer.depth)
    if (obsc > ceiling && obsc < ceiling + 0.18) {
      score += 8
      if (reasons.length < 2) reasons.push('Just past your usual range')
    } else if (obsc > ceiling + 0.35) {
      // Far past it is not a discovery, it is a game with nine ratings.
      score -= 10
    }
  }

  /* ---- IGDB's own similarity, as a nudge */
  //
  // Weighted rather than trusted. `similar_games` is a decent candidate
  // generator and a poor ranker — it is heavily biased toward the same
  // franchise and the same publisher, which is exactly what the exclusion above
  // is trying to prevent.
  if (wasSeeded) {
    score += 12
    if (reasons.length < 2) reasons.push('Similar to what you have played')
  }

  // A faint reach term. Not enough to make this a popularity list, but enough
  // that between two equally-matched candidates the one that exists in the
  // culture wins.
  score += game.popularity * 0.04

  // Unreleased and just-released games cannot be recommended honestly — nobody
  // has played them, including the people whose ratings they carry.
  if (!game.year || game.year > CURRENT_YEAR) score -= 25

  return { game, score, reasons: reasons.slice(0, 2) }
}

/* ----------------------------------------------------------------- rails */

export interface Rail {
  id: string
  title: string
  subtitle: string
  items: Recommendation[]
}

/**
 * The page's shelves.
 *
 * Each is gated on the model actually supporting it. A "hidden gems" rail for
 * someone who only knows the canon is a list of games they will bounce off, and
 * a "safe bets" rail for a deep player is insulting — they have played all of
 * them. A rail that cannot be filled honestly is not shown.
 */
export function buildRails(recs: Recommendation[], viewer?: Viewer): Rail[] {
  if (!recs.length) return []

  const rails: Rail[] = []
  const used = new Set<string>()

  const take = (items: Recommendation[], n: number) => {
    const out: Recommendation[] = []
    for (const r of items) {
      if (used.has(r.game.id)) continue
      out.push(r)
      used.add(r.game.id)
      if (out.length === n) break
    }
    return out
  }

  const strongest = take(recs, 12)
  if (strongest.length) {
    rails.push({
      id: 'strongest',
      title: 'For you',
      subtitle: 'Closest to what you have played',
      items: strongest,
    })
  }

  if (viewer && viewer.depth >= 0.35) {
    const gems = take(
      recs.filter((r) => obscurityOf(r.game) > depthCeiling(viewer.depth)),
      8,
    )
    if (gems.length >= 3) {
      rails.push({
        id: 'gems',
        title: 'Further out',
        subtitle: 'Past where your deck usually goes',
        items: gems,
      })
    }
  }

  // Decades the player has barely touched. Framed as a gap rather than a
  // preference, because that is what it is.
  const thin = recs.filter((r) => {
    if (!r.game.year) return false
    return r.game.year < CURRENT_YEAR - 15
  })
  const era = take(thin, 8)
  if (era.length >= 3) {
    rails.push({
      id: 'eras',
      title: 'Before your time',
      subtitle: 'Older than most of what you have answered',
      items: era,
    })
  }

  if (!viewer || viewer.depth < 0.55) {
    const safe = take(
      recs.filter((r) => r.game.rating >= 85 && r.game.popularity >= 55),
      8,
    )
    if (safe.length >= 3) {
      rails.push({
        id: 'safe',
        title: 'Hard to go wrong',
        subtitle: 'Widely played and widely liked',
        items: safe,
      })
    }
  }

  return rails
}
