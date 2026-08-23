import {
  DEFAULT_FILTERS,
  DEFAULT_PREFS,
  NEUTRAL_VIEWER,
  type GameStatus,
  type PlatformFamily,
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
  'backlog',
  'unsure',
])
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
  const version = typeof rec.version === 'number' ? rec.version : 0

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
  const state = coerce(rec)
  return { ok: true, state }
}

/**
 * Field-by-field validation rather than a cast.
 *
 * A cast would let a corrupted status string — from a hand-edited backup, or a
 * half-written record — reach the model, where it silently scores as nothing
 * and quietly biases the fit. Every field is either recognised or replaced.
 */
function coerce(rec: Partial<PersistedState>): PersistedState {
  const statuses: Record<string, GameStatus> = {}
  if (rec.statuses && typeof rec.statuses === 'object') {
    for (const [id, status] of Object.entries(rec.statuses)) {
      if (typeof id === 'string' && VALID_STATUSES.has(status as GameStatus)) {
        if (status !== 'unresolved') statuses[id] = status as GameStatus
      }
    }
  }

  const history = Array.isArray(rec.history)
    ? rec.history.filter(
        (r) =>
          r &&
          typeof r.gameId === 'string' &&
          VALID_STATUSES.has(r.status) &&
          VALID_STATUSES.has(r.previousStatus) &&
          typeof r.at === 'number' &&
          Number.isFinite(r.at),
      )
    : []

  return {
    version: SCHEMA_VERSION,
    onboarded: rec.onboarded === true,
    statuses,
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
  return Boolean(v) && typeof v === 'object' && Object.values(v as object).every((x) => typeof x === 'number')
}

export function emptyState(): PersistedState {
  return {
    version: SCHEMA_VERSION,
    onboarded: false,
    statuses: {},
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
