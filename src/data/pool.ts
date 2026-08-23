import type { AnswerRecord, Game, GameStatus } from '../types'
import type { GamePool } from './cache'

/**
 * Pool size management.
 *
 * The pool is refetchable and the answers are not, so when storage runs short
 * the pool is what gets shed. What must never be evicted is a game the player
 * has answered — dropping one turns a real answer into an orphaned status with
 * no title, which shows up in the library as a blank row and in the model as a
 * game that scores nothing.
 */

export const MAX_POOL = 4000

/** Shed down to this on a quota failure, so it does not immediately recur. */
const RELIEF_TARGET = 2200

export interface EvictionResult {
  pool: GamePool
  evicted: number
}

/**
 * Trim the pool, protecting anything the player has touched.
 *
 * Ordering is by *usefulness to the deck*, not by recency: the pool has no
 * per-entry timestamp, and adding one would cost more storage than it saves.
 * The least famous unanswered games go first, because they are both the least
 * likely to be dealt and the cheapest to fetch again.
 */
export function trimPool(
  pool: GamePool,
  statuses: Record<string, GameStatus>,
  limit = MAX_POOL,
): EvictionResult {
  const ids = Object.keys(pool)
  if (ids.length <= limit) return { pool, evicted: 0 }

  const protectedIds = new Set<string>()
  for (const [id, status] of Object.entries(statuses)) {
    if (status !== 'unresolved') protectedIds.add(id)
  }

  // A protected game's franchise siblings stay too. Evicting them would break
  // the ordering check in `blockedByFranchise` — a series whose first entry is
  // gone from the pool reads as unblocked, and the deck starts asking about
  // sequels out of order.
  const protectedFranchises = new Set<string>()
  for (const id of protectedIds) {
    const f = pool[id]?.franchise
    if (f) protectedFranchises.add(f)
  }

  const evictable = ids
    .filter((id) => {
      if (protectedIds.has(id)) return false
      const f = pool[id]?.franchise
      return !(f && protectedFranchises.has(f))
    })
    .sort((a, b) => (pool[a]?.popularity ?? 0) - (pool[b]?.popularity ?? 0) || a.localeCompare(b))

  const toRemove = Math.min(evictable.length, ids.length - limit)
  if (toRemove <= 0) return { pool, evicted: 0 }

  const next: GamePool = { ...pool }
  for (let i = 0; i < toRemove; i++) delete next[evictable[i]]

  return { pool: next, evicted: toRemove }
}

/**
 * Emergency shed after a quota failure.
 *
 * More aggressive than `trimPool` on purpose: coming back to the same ceiling
 * on the next swipe would produce a stream of failures rather than one, and the
 * player would see the warning banner flicker instead of clear.
 */
export function shedPool(pool: GamePool, statuses: Record<string, GameStatus>): EvictionResult {
  return trimPool(pool, statuses, RELIEF_TARGET)
}

/**
 * Merge fetched games into the pool without losing detail.
 *
 * Uses the field-wise merge rather than an overwrite because the same game
 * arrives from several paths — discovery, search, similar-games — carrying
 * different subsets of fields, and a thin record must not erase a fat one.
 */
export function addToPool(pool: GamePool, games: Game[], merge: (a: Game, b: Game) => Game): GamePool {
  if (!games.length) return pool
  const next = { ...pool }
  for (const g of games) {
    const existing = next[g.id]
    next[g.id] = existing ? merge(existing, g) : g
  }
  return next
}

/** History is capped; it exists for undo and for ordering, not as an archive. */
export const MAX_HISTORY = 300

export function capHistory(history: AnswerRecord[]): AnswerRecord[] {
  return history.length <= MAX_HISTORY ? history : history.slice(history.length - MAX_HISTORY)
}
