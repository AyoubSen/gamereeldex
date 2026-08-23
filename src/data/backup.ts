import type { Game, GameStatus } from '../types'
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

export const BACKUP_VERSION = 1

export interface Backup {
  format: 'checkpoint-backup'
  version: number
  exportedAt: string
  statuses: Record<string, GameStatus>
  history: PersistedState['history']
  calibratedViewer: PersistedState['calibratedViewer']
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
    statuses: state.statuses,
    history: state.history,
    calibratedViewer: state.calibratedViewer,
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

/**
 * Validate before touching anything.
 *
 * Import is the one operation in the app that can destroy answers, so a
 * malformed file has to be rejected *whole* rather than applied partially. A
 * half-applied import is worse than a refused one because there is nothing left
 * to retry from.
 */
export function validateBackup(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'That file is not valid JSON.' }
  const b = raw as Partial<Backup>

  if (b.format !== 'checkpoint-backup') {
    return { ok: false, reason: 'That does not look like a Checkpoint backup.' }
  }
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) {
    return { ok: false, reason: 'That backup was made by a newer version of Checkpoint.' }
  }
  if (!b.statuses || typeof b.statuses !== 'object') {
    return { ok: false, reason: 'That backup has no answers in it.' }
  }

  const count = Object.keys(b.statuses).length
  if (count === 0) return { ok: false, reason: 'That backup has no answers in it.' }

  return {
    ok: true,
    backup: {
      format: 'checkpoint-backup',
      version: b.version,
      exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : new Date().toISOString(),
      statuses: b.statuses,
      history: Array.isArray(b.history) ? b.history : [],
      calibratedViewer: b.calibratedViewer as Backup['calibratedViewer'],
      games: Array.isArray(b.games) ? b.games : [],
    },
  }
}

export type ImportMode = 'replace' | 'merge'

export interface ImportOutcome {
  statuses: Record<string, GameStatus>
  history: PersistedState['history']
  games: Game[]
  added: number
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
  current: { statuses: Record<string, GameStatus>; history: PersistedState['history'] },
  mode: ImportMode,
): ImportOutcome {
  const statuses = mode === 'replace' ? { ...backup.statuses } : { ...backup.statuses, ...current.statuses }

  const history =
    mode === 'replace'
      ? backup.history
      : [...backup.history, ...current.history].sort((a, b) => a.at - b.at)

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

  return { statuses, history, games, added: Math.max(0, added) }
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
