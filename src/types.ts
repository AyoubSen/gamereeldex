/**
 * The shared model.
 *
 * Every provider normalises into these shapes, so no IGDB response field ever
 * reaches a component. The boundary is `src/data/igdb/normalize.ts`.
 */

/**
 * The lifecycle answer records what happened with a game. Opinion stays in the
 * separate sentiment field so completion never silently means enjoyment.
 *
 * `unsure` is the honest answer when someone cannot confidently remember
 * whether they played it. It carries no fitting signal until corrected.
 */
export type GameStatus =
  | 'unresolved'
  | 'played'
  | 'not_played'
  | 'want_to_play'
  | 'playing'
  | 'paused'
  | 'dropped'
  | 'completed'
  | 'not_interested'
  | 'unsure'

export const ANSWERED: GameStatus[] = [
  'played',
  'not_played',
  'want_to_play',
  'playing',
  'paused',
  'dropped',
  'completed',
  'not_interested',
  'unsure',
]

export type Sentiment = 'loved' | 'liked' | 'mixed' | 'disliked'

/**
 * The seven platform families recognition actually clusters around.
 *
 * IGDB exposes ~200 platform ids, but a player does not remember owning "Wii U"
 * and "Nintendo 3DS" as unrelated facts — they remember being a Nintendo
 * household. The families are the resolution the era model can actually fit at:
 * ownership of any member implies exposure to the rest of the line's catalogue.
 */
export type PlatformFamily =
  | 'nintendo-home'
  | 'nintendo-handheld'
  | 'playstation'
  | 'xbox'
  | 'sega'
  | 'pc'
  | 'mobile'
  | 'arcade'
  | 'other'

/**
 * A game, as the app understands it.
 *
   * `id` is `igdb:1234` / `local:doom` — prefixed rather than bare so a bundled
 * catalogue entry and a fetched record can never collide in the pool, and so a
 * persisted answer survives a provider swap without being silently reassigned
 * to a different game.
 */
export interface Game {
  id: string
  source: 'igdb' | 'rawg' | 'local'
  /** The provider's own id, when the record came from one. */
  externalId?: number
  /** Provider slug, kept for linking out. */
  slug?: string
  name: string
  /** 0 when IGDB has no release date — an unreleased or undated entry. */
  year: number
  /** Broad categories such as Adventure, RPG, and Platform; see `themes`. */
  genres: string[]
  /**
   * The fine-grained taste signal — Horror, Open World, Atmospheric, Survival.
   *
   * These carry most of the weight in the recommender. Genres put Dark Souls
   * and Kirby both under "Adventure"; themes are what separate them.
   */
  themes: string[]
  /** Platform families this game shipped on, deduped. */
  platforms: PlatformFamily[]
  /** Raw platform abbreviations, for display only. */
  platformLabels: string[]
  summary: string
  coverUrl?: string
  /** Provider image reference, kept so URLs can be rebuilt without a refetch. */
  coverImageId?: string
  /** 0-100. IGDB's combined critic + user rating. */
  rating: number
  /** How many ratings back it. The fame ladder pages on this. */
  ratingCount: number
  /** Secondary reach count; IGDB currently uses ratingCount here. */
  follows: number
  /** Normalised 0-100 reach score, derived in `normalize`. */
  popularity: number
  developer?: string
  publisher?: string
  /** Franchise or collection name — "Mario", "Souls", "Grand Theft Auto". */
  franchise?: string
  /**
   * Position within the franchise, when IGDB's collection ordering gives one.
   * Used to avoid dealing Mass Effect 2 before Mass Effect is answered.
   */
  franchiseOrder?: number
  /** IGDB ids of similar games. Seeds For You without an extra round trip. */
  similarIds?: number[]

  // ---- lazily filled ------------------------------------------------------
  /** True once a details request has been merged in. */
  detailed?: boolean
}

/** One answered card, kept so an answer can be undone. */
export interface AnswerRecord {
  gameId: string
  status: GameStatus
  previousStatus: GameStatus
  sentiment?: Sentiment
  previousSentiment?: Sentiment
  at: number
}

/**
 * Who is doing the recognising.
 *
 * Fitted from answers rather than asked outright, because people answer "have
 * you played this?" far more reliably than "what are you into?". Every
 * viewer-derived term in ranking is multiplied by `confidence`, so a skipped or
 * uninformative calibration degrades smoothly back to global-fame ordering
 * instead of guessing hard and getting it wrong loudly.
 */
export interface Viewer {
  /** Fitted, not asked. Drives the formative-years curve. 0 = unknown. */
  birthYear: number
  /** Platform families the player was exposed to, strongest first. */
  platforms: PlatformFamily[]
  /**
   * 0-1. How far past the mainstream this player's recognition reaches.
   *
   * A ceiling, not a gradient — see `depthAffinity`. 0 means they know the
   * canon and nothing else; 1 means the tail holds no surprises.
   */
  depth: number
  /** 0-1. How much ranking should trust the fit. */
  confidence: number
  /** True once calibration has been completed or explicitly skipped. */
  calibrated: boolean
}

export const NEUTRAL_VIEWER: Viewer = {
  birthYear: 0,
  platforms: [],
  depth: 0.25,
  confidence: 0,
  calibrated: false,
}

/** One answered probe from the calibration round. */
export interface CalibrationAnswer {
  game: Game
  /** Unsure probes carry no signal either way — not the same as a "no". */
  played: boolean | null
}

export type PopularityFloor = 'famous' | 'balanced' | 'everything'

export interface Filters {
  yearFrom: number
  yearTo: number
  genres: string[]
  platforms: PlatformFamily[]
  popularity: PopularityFloor
}

export const DEFAULT_FILTERS: Filters = {
  yearFrom: 1980,
  yearTo: new Date().getFullYear(),
  genres: [],
  platforms: [],
  popularity: 'balanced',
}

export type SortKey = 'recent' | 'year' | 'name' | 'rating'

export interface DisplayPrefs {
  libraryView: 'grid' | 'list'
  librarySort: SortKey
  showNotPlayed: boolean
  reduceMotion: boolean
}

export const DEFAULT_PREFS: DisplayPrefs = {
  libraryView: 'grid',
  librarySort: 'recent',
  showNotPlayed: false,
  reduceMotion: false,
}

/**
 * What the player's answers add up to. Lifecycle states and explicit sentiment
 * determine how strongly each game contributes to the taste vectors.
 */
export interface TasteProfile {
  /** All decisive played lifecycle states, including completed and dropped. */
  playedCount: number
  playingCount: number
  pausedCount: number
  droppedCount: number
  completedCount: number
  wantToPlayCount: number
  genres: { name: string; count: number }[]
  themes: { name: string; count: number }[]
  decades: { decade: string; count: number }[]
  developers: { name: string; count: number }[]
  negativeGenres: { name: string; count: number }[]
  negativeThemes: { name: string; count: number }[]
  negativeDevelopers: { name: string; count: number }[]
  platforms: { family: PlatformFamily; count: number }[]
  averageRating: number
  /** Positive engaged games, strongest signal then newest — seeds recommendations. */
  playedIds: string[]
}

export interface Recommendation {
  game: Game
  score: number
  /** Human-readable, max 2. A score with no explanation is not a recommendation. */
  reasons: string[]
}
