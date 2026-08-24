import {
  DEFAULT_FILTERS,
  DEFAULT_PREFS,
  NEUTRAL_VIEWER,
  type GameStatus,
  type PlatformFamily,
  type Sentiment,
} from '../types'
import { KEYS, writeKey } from '../data/cache'
import { SCHEMA_VERSION, type PersistedState } from './types'

/**
 * Reading persisted state.
 *
 * Forward-only, and it **refuses rather than discards**. A record this build
 * cannot understand is copied to `state.backup` and the session starts empty,
 * so the player can still export their answers from a working build. Silently
 * dropping the unreadable parts and carrying on would be the same failure with
 * the evidence destroyed.
 *
 * The answers are the only irreplaceable thing in the app. Everything in this
 * file follows from that.
 */

const VALID_STATUSES = new Set<GameStatus>([
  'unresolved',
  'played',
  'not_played',
  'want_to_play',
  'playing',
  'paused',
  'dropped',
  'completed',
  'not_interested',
  'unsure',
])
const VALID_SENTIMENTS = new Set<Sentiment>(['loved', 'liked', 'mixed', 'disliked'])
const VALID_PLATFORMS = new Set<PlatformFamily>([
  'nintendo-home',
  'nintendo-handheld',
  'playstation',
  'xbox',
  'sega',
  'pc',
  'mobile',
  'arcade',
  'other',
])

export type MigrationResult =
  | { ok: true; state: PersistedState }
  | { ok: false; reason: string; preserved: boolean }

export async function migrate(raw: unknown): Promise<MigrationResult> {
  if (raw == null) return { ok: true, state: emptyState() }

  if (typeof raw !== 'object') {
    return preserve(raw, 'The saved data is not in a readable format.')
  }

  const rec = raw as Partial<PersistedState>
  const version = typeof rec.version === 'number' &&
    Number.isInteger(rec.version) &&
    rec.version >= 0
    ? rec.version
    : 0

  // A record from a *newer* build is the dangerous case: its fields may mean
  // something different, and writing over it would destroy answers made in a
  // build the player may still be using elsewhere.
  if (version > SCHEMA_VERSION) {
    return preserve(
      raw,
      'This data was saved by a newer version of Checkpoint. Update, or export it from there.',
    )
  }

  // Version 0 predates the schema. There is no such build in the wild, but the
  // branch is here so the *next* migration has an obvious shape to follow.
  const state = coerce(rec, version)
  return { ok: true, state }
}

/**
 * Field-by-field validation rather than a cast.
 *
 * A cast would let a corrupted status string — from a hand-edited backup, or a
 * half-written record — reach the model, where it silently scores as nothing
 * and quietly biases the fit. Every field is either recognised or replaced.
 */
function coerce(rec: Partial<PersistedState>, version: number): PersistedState {
  const statuses: Record<string, GameStatus> = {}
  if (isRecord(rec.statuses)) {
    for (const [id, status] of Object.entries(rec.statuses)) {
      const coerced = coerceStatus(status, version)
      if (isId(id) && coerced && coerced !== 'unresolved') statuses[id] = coerced
    }
  }

  const sentiments: Record<string, Sentiment> = {}
  if (isRecord(rec.sentiments)) {
    for (const [id, sentiment] of Object.entries(rec.sentiments)) {
      if (
        isId(id) &&
        supportsSentiment(statuses[id]) &&
        VALID_SENTIMENTS.has(sentiment as Sentiment)
      ) sentiments[id] = sentiment as Sentiment
    }
  }

  const history = Array.isArray(rec.history)
    ? rec.history.flatMap((value) => {
        if (!value || typeof value !== 'object') return []
        const r = value as unknown as Record<string, unknown>
        const status = coerceStatus(r.status, version)
        const previousStatus = coerceStatus(r.previousStatus, version)
        if (
          typeof r.gameId !== 'string' ||
          !r.gameId ||
          !status ||
          !previousStatus ||
          typeof r.at !== 'number' ||
          !Number.isFinite(r.at) ||
          r.at < 0
        ) return []
        return [{
          gameId: r.gameId,
          status,
          previousStatus,
          ...(supportsSentiment(status) && VALID_SENTIMENTS.has(r.sentiment as Sentiment)
            ? { sentiment: r.sentiment as Sentiment }
            : {}),
          ...(supportsSentiment(previousStatus) && VALID_SENTIMENTS.has(r.previousSentiment as Sentiment)
            ? { previousSentiment: r.previousSentiment as Sentiment }
            : {}),
          at: r.at,
        }]
      })
    : []

  return {
    version: SCHEMA_VERSION,
    onboarded: rec.onboarded === true,
    statuses,
    sentiments,
    history,
    filters: { ...DEFAULT_FILTERS, ...rec.filters },
    prefs: { ...DEFAULT_PREFS, ...rec.prefs },
    calibratedViewer: coerceViewer(rec.calibratedViewer),
    dismissedRecommendationIds: coerceIds(rec.dismissedRecommendationIds),
    cursors: isRecordOfNumbers(rec.cursors) ? rec.cursors : {},
    tier: typeof rec.tier === 'number' && rec.tier >= 0 ? rec.tier : 0,
    catalogue: typeof rec.catalogue === 'string' ? rec.catalogue : '',
  }
}

function coerceStatus(value: unknown, version: number): GameStatus | undefined {
  if (version <= 3 && value === 'backlog') return 'want_to_play'
  return VALID_STATUSES.has(value as GameStatus) ? value as GameStatus : undefined
}

function supportsSentiment(status: GameStatus | undefined): boolean {
  return (
    status === 'played' ||
    status === 'playing' ||
    status === 'paused' ||
    status === 'dropped' ||
    status === 'completed'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isId(value: string): boolean {
  return value.length > 0 && value === value.trim()
}

function coerceIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))]
}

function coerceViewer(v: unknown): PersistedState['calibratedViewer'] {
  if (!v || typeof v !== 'object') return { ...NEUTRAL_VIEWER }
  const r = v as Partial<PersistedState['calibratedViewer']>
  const n = (x: unknown, fallback: number) =>
    typeof x === 'number' && Number.isFinite(x) ? x : fallback
  return {
    birthYear: n(r.birthYear, 0),
    platforms: Array.isArray(r.platforms)
      ? [...new Set(r.platforms.filter((platform) => VALID_PLATFORMS.has(platform)))]
      : [],
    depth: Math.max(0, Math.min(1, n(r.depth, 0.25))),
    confidence: Math.max(0, Math.min(1, n(r.confidence, 0))),
    calibrated: r.calibrated === true,
  }
}

function isRecordOfNumbers(v: unknown): v is Record<number, number> {
  return Boolean(v) &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.values(v as object).every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0)
}

export function emptyState(): PersistedState {
  return {
    version: SCHEMA_VERSION,
    onboarded: false,
    statuses: {},
    sentiments: {},
    history: [],
    filters: { ...DEFAULT_FILTERS },
    prefs: { ...DEFAULT_PREFS },
    calibratedViewer: { ...NEUTRAL_VIEWER },
    dismissedRecommendationIds: [],
    cursors: {},
    tier: 0,
    catalogue: '',
  }
}

async function preserve(raw: unknown, reason: string): Promise<MigrationResult> {
  const outcome = await writeKey(KEYS.stateBackup, raw)
  return { ok: false, reason, preserved: outcome === 'ok' }
}
