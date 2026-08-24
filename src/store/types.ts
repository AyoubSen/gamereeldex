import type {
  AnswerRecord,
  DisplayPrefs,
  Filters,
  Game,
  GameStatus,
  Sentiment,
  Viewer,
} from '../types'

/** Bumped whenever `PersistedState` changes shape. See `migrate.ts`. */
export const SCHEMA_VERSION = 4

/**
 * What is written to IndexedDB.
 *
 * Deliberately not the same as the in-memory state. Anything derived — the
 * taste profile, the ranked deck, the blended viewer — is recomputed on load,
 * because persisting a derivation means persisting a *stale* derivation the
 * first time its formula changes.
 */
export interface PersistedState {
  version: number
  onboarded: boolean
  statuses: Record<string, GameStatus>
  sentiments: Record<string, Sentiment>
  history: AnswerRecord[]
  filters: Filters
  prefs: DisplayPrefs
  /** The calibration fit, kept separate from the blended result. */
  calibratedViewer: Viewer
  /** Recommendations the player explicitly removed from For You. */
  dismissedRecommendationIds: string[]
  /** Cursor per tier, so a returning player resumes where they stopped. */
  cursors: Record<number, number>
  /** Which tier the discovery walk is currently on. */
  tier: number
  /** Provider whose offsets the cursor fields belong to. */
  catalogue: string
}

export interface StoreState {
  ready: boolean
  onboarded: boolean
  /** Everything known about any game, keyed by id. */
  pool: Record<string, Game>
  statuses: Record<string, GameStatus>
  sentiments: Record<string, Sentiment>
  history: AnswerRecord[]
  filters: Filters
  prefs: DisplayPrefs
  calibratedViewer: Viewer
  dismissedRecommendationIds: string[]
  /** Calibration blended with the swipe fit. What ranking actually uses. */
  viewer: Viewer
  /** The ordered queue of unanswered games. */
  deck: Game[]
  loadingDeck: boolean
  /** Surfaced to the player rather than swallowed. */
  error: string | null
  /** True once a write has failed for lack of space. */
  storageWarning: boolean
  /** Live provider health, distinct from whether a gateway URL exists. */
  catalogueStatus: 'built-in' | 'connecting' | 'online' | 'unavailable'
  /** An unreadable/newer state was preserved and can be downloaded. */
  recoveryAvailable: boolean
}
