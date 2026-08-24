import { createStore, del, get, set } from 'idb-keyval'
import type { Game } from '../types'

/**
 * Local persistence.
 *
 * IndexedDB rather than localStorage, and not marginally: a real pool runs to
 * thousands of games carrying themes, platform lists and similar-game ids,
 * which comfortably exceeds localStorage's ~5MB budget. Hitting that ceiling
 * mid-session is the specific failure this choice avoids, because it is silent
 * — the app keeps working and then everything since the last good write is gone
 * on reload.
 *
 * The player's answers are the only irreplaceable thing here. The pool can
 * always be refetched; a year of "yes I played that" cannot.
 */

const store = createStore('checkpoint', 'kv')

export const KEYS = {
  games: 'games.v1',
  state: 'state.v1',
  probes: 'probes.v1',
  /**
   * A copy of a state record this build could not read, kept so a player whose
   * data we refuse to load can still export it. Never read by the app.
   */
  stateBackup: 'state.backup',
} as const

export async function readKey<T>(key: string): Promise<T | undefined> {
  try {
    return await get<T>(key, store)
  } catch {
    // A blocked or unavailable IndexedDB — private browsing, a locked profile —
    // must degrade to a working in-memory session, never to a crash on boot.
    return undefined
  }
}

export type ReadResult<T> = { ok: true; value: T | undefined } | { ok: false }

export async function readKeyResult<T>(key: string): Promise<ReadResult<T>> {
  try {
    return { ok: true, value: await get<T>(key, store) }
  } catch {
    return { ok: false }
  }
}

/**
 * Why a write failed, when it did.
 *
 * `quota` is the one the caller has to act on. Everything looks fine — the
 * player keeps swiping, nothing on screen changes — and then the session is
 * gone. It has to be surfaced, and the pool has to be shed to make room for the
 * answers.
 */
export type WriteOutcome = 'ok' | 'quota' | 'failed'

export function isQuotaError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    // Firefox reports NS_ERROR_DOM_QUOTA_REACHED under the legacy code 22.
    (err.name === 'QuotaExceededError' || err.code === 22)
  )
}

export async function writeKey<T>(key: string, value: T): Promise<WriteOutcome> {
  try {
    await set(key, value, store)
    return 'ok'
  } catch (err) {
    return isQuotaError(err) ? 'quota' : 'failed'
  }
}

export async function deleteKey(key: string): Promise<void> {
  try {
    await del(key, store)
  } catch {
    /* nothing downstream depends on a delete succeeding */
  }
}

export async function clearAll(): Promise<void> {
  await Promise.all(Object.values(KEYS).map(deleteKey))
}

/**
 * Ask the browser not to evict this origin under storage pressure.
 *
 * Without it Chrome may discard the database without asking, and Safari's ITP
 * drops it after seven days of not visiting. Worth asking once, and worth not
 * caring much when the answer is no.
 */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

/* -------------------------------------------------------------- game pool */

export type GamePool = Record<string, Game>

export const loadGames = () => readKey<GamePool>(KEYS.games)
export const saveGames = (pool: GamePool) => writeKey(KEYS.games, pool)

/* ----------------------------------------------------------------- probes */

interface ProbeCache {
  at: number
  provider: string
  version: number
  probes: Game[]
}

const PROBE_VERSION = 3

/** Probes describe the shape of the medium's history; they need not be fresh. */
export const PROBE_TTL_MS = 1000 * 60 * 60 * 24 * 30

export async function loadProbes(provider: string): Promise<Game[] | null> {
  const raw = await readKey<ProbeCache>(KEYS.probes)
  if (!raw?.probes?.length) return null
  if (raw.provider !== provider || raw.version !== PROBE_VERSION) return null
  if (Date.now() - raw.at > PROBE_TTL_MS) return null
  return raw.probes
}

export const saveProbes = (provider: string, probes: Game[]) =>
  writeKey<ProbeCache>(KEYS.probes, { at: Date.now(), provider, version: PROBE_VERSION, probes })

export const clearProbes = () => deleteKey(KEYS.probes)

/* ------------------------------------------------------- debounced writer */

/**
 * Writes are debounced because a session fires one state change per card and an
 * IndexedDB transaction per swipe is real overhead on a phone. `flush` exists
 * so a page-hide can force the pending write out before the tab goes away —
 * without it, the last few answers of every session are lost.
 */
export function debouncedWriter<T>(
  key: string,
  delay = 400,
  onOutcome?: (outcome: WriteOutcome) => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: T | undefined
  let hasPending = false

  const flush = async () => {
    if (timer) {
      clearTimeout(timer)
      timer = undefined
    }
    if (!hasPending) return
    const value = pending as T
    hasPending = false
    pending = undefined
    onOutcome?.(await writeKey(key, value))
  }

  const schedule = (value: T) => {
    pending = value
    hasPending = true
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void flush(), delay)
  }

  const cancel = () => {
    if (timer) clearTimeout(timer)
    timer = undefined
    pending = undefined
    hasPending = false
  }

  return { schedule, flush, cancel }
}
