import type {
  AnswerRecord,
  Game,
  GameStatus,
  PlatformFamily,
  Sentiment,
  TasteProfile,
} from '../types'

/**
 * What the player's answers add up to.
 *
 * Lifecycle and sentiment are deliberately separate. Lifecycle says how much
 * engagement there was; sentiment says whether that engagement was positive or
 * negative. An intention to play is neither and never trains taste.
 */

export function buildProfile(
  games: Record<string, Game>,
  statuses: Record<string, GameStatus>,
  history: AnswerRecord[],
  sentiments: Record<string, Sentiment> = {},
): TasteProfile {
  const genres = new Map<string, number>()
  const themes = new Map<string, number>()
  const decades = new Map<string, number>()
  const developers = new Map<string, number>()
  const negativeGenres = new Map<string, number>()
  const negativeThemes = new Map<string, number>()
  const negativeDevelopers = new Map<string, number>()
  const platforms = new Map<PlatformFamily, number>()

  let playedCount = 0
  let playingCount = 0
  let pausedCount = 0
  let droppedCount = 0
  let completedCount = 0
  let wantToPlayCount = 0
  let ratingSum = 0
  let ratingWeight = 0

  for (const [id, status] of Object.entries(statuses)) {
    if (status === 'want_to_play') wantToPlayCount++
    if (isPlayed(status)) playedCount++
    if (status === 'playing') playingCount++
    if (status === 'paused') pausedCount++
    if (status === 'dropped') droppedCount++
    if (status === 'completed') completedCount++

    const g = games[id]
    if (!g) continue

    const positive = positiveWeight(status, sentiments[id])
    if (positive > 0) {
      addAll(genres, g.genres, positive)
      addAll(themes, g.themes, positive)
      addAll(platforms, g.platforms, positive)
      if (g.developer) add(developers, g.developer, positive)
      if (g.year) add(decades, `${Math.floor(g.year / 10) * 10}s`, positive)
      if (g.rating > 0) {
        ratingSum += g.rating * positive
        ratingWeight += positive
      }
    }

    const negative = negativeWeight(status, sentiments[id])
    if (negative > 0) {
      addAll(negativeGenres, g.genres, negative)
      addAll(negativeThemes, g.themes, negative)
      if (g.developer) add(negativeDevelopers, g.developer, negative)
    }
  }

  /**
   * Similar-game seeds lead with the strongest positive engagement. Recency
   * breaks ties so a new favourite takes effect without letting a recent weak
   * signal jump ahead of an older loved game.
   */
  const recency = new Map<string, number>()
  for (let i = history.length - 1; i >= 0; i--) {
    if (!recency.has(history[i].gameId)) recency.set(history[i].gameId, i)
  }
  const playedIds = Object.entries(statuses)
    .map(([id, status]) => ({ id, weight: positiveWeight(status, sentiments[id]) }))
    .filter(({ id, weight }) => weight > 0 && Boolean(games[id]))
    .sort(
      (a, b) =>
        b.weight - a.weight ||
        (recency.get(b.id) ?? -1) - (recency.get(a.id) ?? -1) ||
        a.id.localeCompare(b.id),
    )
    .map(({ id }) => id)

  return {
    playedCount,
    playingCount,
    pausedCount,
    droppedCount,
    completedCount,
    wantToPlayCount,
    genres: rank(genres),
    themes: rank(themes),
    decades: rank(decades).map(({ name, count }) => ({ decade: name, count })),
    developers: rank(developers),
    negativeGenres: rank(negativeGenres),
    negativeThemes: rank(negativeThemes),
    negativeDevelopers: rank(negativeDevelopers),
    platforms: rank(platforms).map(({ name: family, count }) => ({ family, count })),
    averageRating: ratingWeight ? Math.round(ratingSum / ratingWeight) : 0,
    playedIds,
  }
}

function isPlayed(status: GameStatus): boolean {
  return (
    status === 'played' ||
    status === 'playing' ||
    status === 'paused' ||
    status === 'dropped' ||
    status === 'completed'
  )
}

function positiveWeight(status: GameStatus, sentiment: Sentiment | undefined): number {
  if (!isPlayed(status)) return 0
  if (sentiment === 'loved') return 4
  if (sentiment === 'liked') return 3
  if (sentiment === 'mixed') return 0.35
  if (sentiment === 'disliked') return 0

  if (status === 'completed') return 2
  if (status === 'played') return 1.25
  if (status === 'playing') return 1
  if (status === 'paused') return 0.5
  return 0
}

function negativeWeight(status: GameStatus, sentiment: Sentiment | undefined): number {
  if (isPlayed(status) && sentiment === 'disliked') return 4
  if (status === 'not_interested') return 0.5
  return 0
}

function add<K extends string>(map: Map<K, number>, key: K, weight: number): void {
  map.set(key, (map.get(key) ?? 0) + weight)
}

function addAll<K extends string>(map: Map<K, number>, keys: K[], weight: number): void {
  for (const key of keys) add(map, key, weight)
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
 * Normalised by the *strongest* signal rather than by the total count, with a
 * floor of one so intentionally light signals stay light. A player with 20
 * played games and one with 300 still produce vectors on the same scale.
 */
export interface TasteVectors {
  themes: Map<string, number>
  genres: Map<string, number>
  developers: Map<string, number>
  negativeThemes: Map<string, number>
  negativeGenres: Map<string, number>
  negativeDevelopers: Map<string, number>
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
    negativeThemes: normalize(profile.negativeThemes),
    negativeGenres: normalize(profile.negativeGenres),
    negativeDevelopers: normalize(profile.negativeDevelopers),
    themeFrequency,
    genreFrequency,
  }
}

function normalize(entries: { name: string; count: number }[]): Map<string, number> {
  const max = Math.max(1, entries[0]?.count ?? 0)
  const out = new Map<string, number>()
  for (const e of entries) out.set(e.name, e.count / max)
  return out
}
