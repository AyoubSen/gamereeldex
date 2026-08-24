import type { Game, GameStatus, PlatformFamily, Sentiment, Viewer } from '../types'
import { igdbImageUrl } from './igdb/images'
import type { PersistedState } from '../store/types'

/**
 * Export and import.
 *
 * There is no account and no server, so this file is the only way a player's
 * answers survive a lost phone, a cleared browser, or Safari deciding seven
 * days is long enough. It is not a power-user feature; it is the backup story.
 *
 * The export carries enough game metadata to rebuild a readable library
 * offline. Without it a restored backup is a list of ids and a library of blank
 * rows until every one of them has been refetched.
 */

export const BACKUP_VERSION = 3

export interface Backup {
  format: 'checkpoint-backup'
  version: number
  exportedAt: string
  statuses: Record<string, GameStatus>
  sentiments: Record<string, Sentiment>
  history: PersistedState['history']
  calibratedViewer: PersistedState['calibratedViewer']
  dismissedRecommendationIds: string[]
  /** Trimmed records for answered games only — enough to render the library. */
  games: (Pick<Game, 'id' | 'name' | 'year' | 'coverImageId' | 'genres' | 'platformLabels'> & {
    source?: Game['source']
    coverUrl?: string
  })[]
}

export function buildBackup(state: PersistedState, pool: Record<string, Game>): Backup {
  const answered = Object.keys(state.statuses)
  return {
    format: 'checkpoint-backup',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    statuses: { ...state.statuses },
    sentiments: { ...state.sentiments },
    history: state.history.map((record) => ({ ...record })),
    calibratedViewer: { ...state.calibratedViewer, platforms: [...state.calibratedViewer.platforms] },
    dismissedRecommendationIds: [...state.dismissedRecommendationIds],
    games: answered
      .map((id) => pool[id])
      .filter(Boolean)
      .map((g) => ({
        id: g.id,
        source: g.source,
        name: g.name,
        year: g.year,
        coverImageId: g.coverImageId,
        coverUrl: g.coverUrl,
        genres: g.genres,
        platformLabels: g.platformLabels,
      })),
  }
}

export function downloadBackup(backup: Backup): void {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `checkpoint-${backup.exportedAt.slice(0, 10)}.json`
  a.click()
  // Without this the blob is held for the lifetime of the document, which for
  // an installed PWA can be days.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type ValidationResult = { ok: true; backup: Backup } | { ok: false; reason: string }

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
const ANSWER_STATUSES = new Set<GameStatus>([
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
const VALID_SOURCES = new Set<Game['source']>(['igdb', 'rawg', 'local'])

/**
 * Validate before touching anything.
 *
 * Import is the one operation in the app that can destroy answers, so a
 * malformed file has to be rejected *whole* rather than applied partially. A
 * half-applied import is worse than a refused one because there is nothing left
 * to retry from.
 */
export function validateBackup(raw: unknown): ValidationResult {
  if (!isRecord(raw)) return { ok: false, reason: 'That file is not valid JSON.' }
  const b = raw as Partial<Backup>

  if (b.format !== 'checkpoint-backup') {
    return { ok: false, reason: 'That does not look like a Checkpoint backup.' }
  }
  if (!Number.isInteger(b.version) || b.version! < 1 || b.version! > BACKUP_VERSION) {
    return { ok: false, reason: 'That backup was made by a newer version of Checkpoint.' }
  }
  const version = b.version!
  if (!isRecord(b.statuses)) {
    return { ok: false, reason: 'That backup has no answers in it.' }
  }

  const statusEntries = Object.entries(b.statuses)
  if (!statusEntries.length) return { ok: false, reason: 'That backup has no answers in it.' }
  if (statusEntries.some(([id, status]) => !isId(id) || !isAnswerStatus(status, version))) {
    return { ok: false, reason: 'That backup contains an invalid answer.' }
  }
  if (!Array.isArray(b.history) || !b.history.every((record) => isHistoryRecord(record, version))) {
    return { ok: false, reason: 'That backup contains invalid answer history.' }
  }
  if (version >= 3 && !isRecord(b.sentiments)) {
    return { ok: false, reason: 'That backup contains invalid sentiments.' }
  }
  if (b.sentiments !== undefined && !isSentimentRecord(b.sentiments)) {
    return { ok: false, reason: 'That backup contains invalid sentiments.' }
  }
  if (
    b.sentiments !== undefined &&
    Object.keys(b.sentiments).some((id) => {
      const rawStatus = (b.statuses as Record<string, unknown>)[id]
      return !supportsSentiment(normalizeStatus(rawStatus, version))
    })
  ) {
    return { ok: false, reason: 'That backup attaches a feeling to an unplayed game.' }
  }
  if (!isViewer(b.calibratedViewer)) {
    return { ok: false, reason: 'That backup contains an invalid calibration profile.' }
  }
  if (!Array.isArray(b.games) || !b.games.every(isBackupGame)) {
    return { ok: false, reason: 'That backup contains invalid game records.' }
  }
  if (!isExportedAt(b.exportedAt)) {
    return { ok: false, reason: 'That backup has an invalid export date.' }
  }

  const dismissed = b.dismissedRecommendationIds
  if (b.version! >= 2 && !Array.isArray(dismissed)) {
    return { ok: false, reason: 'That backup contains invalid dismissed recommendations.' }
  }
  if (dismissed !== undefined && (!Array.isArray(dismissed) || !dismissed.every(isId))) {
    return { ok: false, reason: 'That backup contains invalid dismissed recommendations.' }
  }

  return {
    ok: true,
    backup: {
      format: 'checkpoint-backup',
      version,
      exportedAt: b.exportedAt!,
      statuses: Object.fromEntries(
        statusEntries.map(([id, status]) => [id, normalizeStatus(status, version)]),
      ),
      sentiments: { ...b.sentiments } as Record<string, Sentiment>,
      history: b.history.map((record) => ({
        ...record,
        status: normalizeStatus(record.status, version),
        previousStatus: normalizeStatus(record.previousStatus, version),
      })),
      calibratedViewer: {
        ...b.calibratedViewer,
        platforms: [...b.calibratedViewer.platforms],
      },
      dismissedRecommendationIds: [...new Set(dismissed ?? [])],
      games: b.games.map((game) => ({
        id: game.id,
        source: game.source,
        name: game.name,
        year: game.year,
        coverImageId: game.coverImageId,
        coverUrl: game.coverUrl,
        genres: [...game.genres],
        platformLabels: [...game.platformLabels],
      })),
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value === value.trim()
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isAnswerStatus(value: unknown, version: number): boolean {
  return (version <= 2 && value === 'backlog') || ANSWER_STATUSES.has(value as GameStatus)
}

function isStatus(value: unknown, version: number): boolean {
  return (version <= 2 && value === 'backlog') || VALID_STATUSES.has(value as GameStatus)
}

function normalizeStatus(value: unknown, version: number): GameStatus {
  return version <= 2 && value === 'backlog' ? 'want_to_play' : value as GameStatus
}

function isSentimentRecord(value: unknown): value is Record<string, Sentiment> {
  return isRecord(value) && Object.entries(value).every(
    ([id, sentiment]) => isId(id) && VALID_SENTIMENTS.has(sentiment as Sentiment),
  )
}

function isHistoryRecord(value: unknown, version: number): value is PersistedState['history'][number] {
  if (!isRecord(value)) return false
  return (
    isId(value.gameId) &&
    isStatus(value.status, version) &&
    isStatus(value.previousStatus, version) &&
    (value.sentiment === undefined ||
      (supportsSentiment(normalizeStatus(value.status, version)) &&
        VALID_SENTIMENTS.has(value.sentiment as Sentiment))) &&
    (value.previousSentiment === undefined ||
      (supportsSentiment(normalizeStatus(value.previousStatus, version)) &&
        VALID_SENTIMENTS.has(value.previousSentiment as Sentiment))) &&
    typeof value.at === 'number' &&
    Number.isFinite(value.at) &&
    value.at >= 0
  )
}

function supportsSentiment(status: GameStatus): boolean {
  return (
    status === 'played' ||
    status === 'playing' ||
    status === 'paused' ||
    status === 'dropped' ||
    status === 'completed'
  )
}

function isViewer(value: unknown): value is Viewer {
  if (!isRecord(value)) return false
  const platforms = value.platforms
  const currentYear = new Date().getFullYear()
  const birthYear = value.birthYear
  return (
    typeof birthYear === 'number' &&
    Number.isInteger(birthYear) &&
    (birthYear === 0 || (birthYear >= 1900 && birthYear <= currentYear)) &&
    Array.isArray(platforms) &&
    platforms.every((platform) => VALID_PLATFORMS.has(platform as PlatformFamily)) &&
    new Set(platforms).size === platforms.length &&
    isUnitNumber(value.depth) &&
    isUnitNumber(value.confidence) &&
    typeof value.calibrated === 'boolean'
  )
}

function isUnitNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

function isBackupGame(value: unknown): value is Backup['games'][number] {
  if (!isRecord(value)) return false
  return (
    isId(value.id) &&
    typeof value.name === 'string' &&
    value.name.trim().length > 0 &&
    typeof value.year === 'number' &&
    Number.isInteger(value.year) &&
    value.year >= 0 &&
    value.year <= new Date().getFullYear() + 10 &&
    (value.source === undefined || VALID_SOURCES.has(value.source as Game['source'])) &&
    (value.coverImageId === undefined || typeof value.coverImageId === 'string') &&
    (value.coverUrl === undefined || typeof value.coverUrl === 'string') &&
    isStringArray(value.genres) &&
    isStringArray(value.platformLabels)
  )
}

function isExportedAt(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && Number.isFinite(Date.parse(value))
}

export type ImportMode = 'replace' | 'merge'

export interface ImportOutcome {
  statuses: Record<string, GameStatus>
  sentiments: Record<string, Sentiment>
  history: PersistedState['history']
  games: Game[]
  dismissedRecommendationIds: string[]
  calibratedViewer: Viewer
  added: number
}

export interface ImportCurrentState {
  statuses: Record<string, GameStatus>
  sentiments: Record<string, Sentiment>
  history: PersistedState['history']
  dismissedRecommendationIds: readonly string[]
  calibratedViewer: Viewer
}

/**
 * Apply a validated backup.
 *
 * `merge` keeps the current answer wherever both sides have one. The backup is
 * by definition older than the live session, and quietly overwriting a fresh
 * answer with a stale one is the kind of loss nobody notices until much later.
 */
export function applyBackup(
  backup: Backup,
  current: ImportCurrentState,
  mode: ImportMode,
): ImportOutcome {
  const statuses = mode === 'replace' ? { ...backup.statuses } : { ...backup.statuses, ...current.statuses }
  const sentiments = mode === 'replace'
    ? { ...backup.sentiments }
    : {
        ...Object.fromEntries(
          Object.entries(backup.sentiments).filter(([id]) => !(id in current.statuses)),
        ),
        ...current.sentiments,
      }

  const history =
    mode === 'replace'
      ? backup.history
      : [
          ...backup.history.filter((record) => !(record.gameId in current.statuses)),
          ...current.history,
        ].sort((a, b) => a.at - b.at)

  const dismissedRecommendationIds =
    mode === 'replace'
      ? [...backup.dismissedRecommendationIds]
      : [...new Set([...current.dismissedRecommendationIds, ...backup.dismissedRecommendationIds])]
  const currentHasCalibrationSignal =
    current.calibratedViewer.confidence > 0 ||
    current.calibratedViewer.birthYear > 0 ||
    current.calibratedViewer.platforms.length > 0
  const calibratedViewer =
    mode === 'replace' || !currentHasCalibrationSignal
      ? { ...backup.calibratedViewer, platforms: [...backup.calibratedViewer.platforms] }
      : { ...current.calibratedViewer, platforms: [...current.calibratedViewer.platforms] }

  // Rehydrated as partial `Game` records: enough for the library to render, and
  // flagged `detailed: false` so a later fetch is free to fill in the rest.
  const games: Game[] = backup.games.map((g) => {
    const source = sourceOf(g.id, g.source)
    return {
      id: g.id,
      source,
      externalId:
        source === 'local' ? undefined : Number(g.id.slice(g.id.indexOf(':') + 1)) || undefined,
      name: g.name,
      year: g.year ?? 0,
      genres: g.genres ?? [],
      themes: [],
      platforms: [],
      platformLabels: g.platformLabels ?? [],
      summary: '',
      coverImageId: g.coverImageId,
      coverUrl: g.coverUrl ?? imageUrl(source, g.coverImageId),
      rating: 0,
      ratingCount: 0,
      follows: 0,
      popularity: 0,
      // Marked undetailed on purpose: the scores are all zero, so a rehydrated
      // record must be refetched before the model is allowed to believe it.
      detailed: false,
    }
  })

  const added = Object.keys(statuses).length - Object.keys(current.statuses).length

  return {
    statuses,
    sentiments,
    history,
    games,
    dismissedRecommendationIds,
    calibratedViewer,
    added: Math.max(0, added),
  }
}

function sourceOf(id: string, explicit: Game['source'] | undefined): Game['source'] {
  if (explicit === 'igdb' || explicit === 'rawg' || explicit === 'local') return explicit
  if (id.startsWith('igdb:')) return 'igdb'
  if (id.startsWith('local:')) return 'local'
  return 'rawg'
}

function imageUrl(source: Game['source'], imageRef: string | undefined): string | undefined {
  if (source === 'igdb') return igdbImageUrl(imageRef)
  if (source === 'rawg') return legacyRawgImage(imageRef)
  return undefined
}

function legacyRawgImage(url: string | undefined): string | undefined {
  return url?.replace('/media/games/', '/media/resize/420/-/games/')
}
