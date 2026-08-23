import type { AnswerRecord, Game, GameStatus, PlatformFamily, TasteProfile } from '../types'

/**
 * What the player's answers add up to.
 *
 * Derived from `played` games only. A backlog entry describes an intention, not
 * a history, and letting intentions into the taste vectors means the
 * recommender starts recommending more of what the player has already decided
 * to get around to.
 */

export function buildProfile(
  games: Record<string, Game>,
  statuses: Record<string, GameStatus>,
  history: AnswerRecord[],
): TasteProfile {
  const genres = new Map<string, number>()
  const themes = new Map<string, number>()
  const decades = new Map<string, number>()
  const developers = new Map<string, number>()
  const platforms = new Map<PlatformFamily, number>()

  let playedCount = 0
  let backlogCount = 0
  let ratingSum = 0
  let ratingN = 0

  for (const [id, status] of Object.entries(statuses)) {
    if (status === 'backlog') backlogCount++
    if (status !== 'played') continue
    const g = games[id]
    if (!g) continue

    playedCount++
    for (const x of g.genres) genres.set(x, (genres.get(x) ?? 0) + 1)
    for (const x of g.themes) themes.set(x, (themes.get(x) ?? 0) + 1)
    for (const p of g.platforms) platforms.set(p, (platforms.get(p) ?? 0) + 1)
    if (g.developer) developers.set(g.developer, (developers.get(g.developer) ?? 0) + 1)
    if (g.year) {
      const d = `${Math.floor(g.year / 10) * 10}s`
      decades.set(d, (decades.get(d) ?? 0) + 1)
    }
    if (g.rating > 0) {
      ratingSum += g.rating
      ratingN++
    }
  }

  /**
   * Newest answer first. Ordering by the history rather than by the statuses
   * map matters: object key order is insertion order, which after a migration
   * or a backup import bears no relation to when anything was answered, and the
   * recommender seeds from the front of this list.
   */
  const playedIds: string[] = []
  const seen = new Set<string>()
  for (let i = history.length - 1; i >= 0; i--) {
    const r = history[i]
    if (seen.has(r.gameId)) continue
    if (statuses[r.gameId] !== 'played') continue
    seen.add(r.gameId)
    playedIds.push(r.gameId)
  }
  // Anything played but not in the (capped) history still belongs in the list,
  // just at the back where its age is honestly represented.
  for (const [id, status] of Object.entries(statuses)) {
    if (status === 'played' && !seen.has(id)) playedIds.push(id)
  }

  return {
    playedCount,
    backlogCount,
    genres: rank(genres),
    themes: rank(themes),
    decades: rank(decades).map(({ name, count }) => ({ decade: name, count })),
    developers: rank(developers).filter((d) => d.count > 1),
    platforms: rank(platforms).map(({ name, count }) => ({ name, count })) as unknown as {
      family: PlatformFamily
      count: number
    }[],
    averageRating: ratingN ? Math.round(ratingSum / ratingN) : 0,
    playedIds,
  }
}

function rank<K extends string>(m: Map<K, number>): { name: K; count: number }[] {
  return [...m.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name)))
}

/* --------------------------------------------------------- taste vectors */

/**
 * Normalised taste weights for the recommender.
 *
 * Normalised by the *strongest* signal rather than by the total count, so a
 * player with 20 played games and one with 300 produce vectors on the same
 * scale. Dividing by the count instead would make every weight shrink as the
 * library grows, and the recommender's thresholds would slowly stop firing.
 */
export interface TasteVectors {
  themes: Map<string, number>
  genres: Map<string, number>
  developers: Map<string, number>
  /** Global frequency, for damping signals that are common everywhere. */
  themeFrequency: Map<string, number>
  genreFrequency: Map<string, number>
}

export function tasteVectors(profile: TasteProfile, pool: Game[]): TasteVectors {
  const themeFrequency = new Map<string, number>()
  const genreFrequency = new Map<string, number>()
  for (const g of pool) {
    for (const t of g.themes) themeFrequency.set(t, (themeFrequency.get(t) ?? 0) + 1)
    for (const t of g.genres) genreFrequency.set(t, (genreFrequency.get(t) ?? 0) + 1)
  }

  return {
    themes: normalize(profile.themes),
    genres: normalize(profile.genres),
    developers: normalize(profile.developers),
    themeFrequency,
    genreFrequency,
  }
}

function normalize(entries: { name: string; count: number }[]): Map<string, number> {
  const max = entries[0]?.count ?? 0
  const out = new Map<string, number>()
  if (!max) return out
  for (const e of entries) out.set(e.name, e.count / max)
  return out
}
