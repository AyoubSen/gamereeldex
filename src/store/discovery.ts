import type { Filters, Game, GameStatus } from '../types'
import { provider } from '../data/providers'
import { describeGatewayError } from '../data/igdb/client'

/**
 * Filling the deck.
 *
 * The hard part is knowing when to stop. This module exists to make "the
 * catalogue is empty" a conclusion that requires evidence.
 *
 * Three things are explicitly *not* exhaustion:
 *   - a page that returned rows, all of which were already answered
 *   - a page that returned rows, all of which were already in the pool
 *   - a single tier running out, where the provider has more than one
 *
 * All three look identical from the caller's side — no new cards — and treating
 * any of them as the end of the catalogue is how a deck stops working at
 * roughly card 200 with thousands of games left unasked.
 */

/** Below this, top up. Chosen so the prefetch never becomes visible. */
export const DECK_LOW_WATER = 12

/** Bounded work per fill, so one call cannot spend the whole rate budget. */
const MAX_PAGES_PER_FILL = 6

/**
 * How many consecutive pages may yield nothing new before this fill gives up.
 *
 * Not 1: a run of already-answered pages is entirely normal deep into a
 * session, and a returning player resumes mid-catalogue where the next few
 * pages are all things they have already seen.
 *
 * Critically this ends the *fill*, not the catalogue. The cursor has advanced
 * past those pages, so the next fill starts further along and may well find
 * plenty. Conflating "this batch of work found nothing" with "there is nothing
 * left" is the single easiest way to break the deck permanently.
 */
const NO_PROGRESS_LIMIT = 4

export interface FillRequest {
  filters: Filters
  statuses: Record<string, GameStatus>
  pool: Record<string, Game>
  tier: number
  cursors: Record<number, number>
  signal?: AbortSignal
}

export interface FillResult {
  /** Games not previously in the pool. */
  fresh: Game[]
  tier: number
  cursors: Record<number, number>
  /** Every rung walked to its end. The only honest "there is nothing left". */
  exhausted: boolean
  error: string | null
}

export async function fillDeck(req: FillRequest): Promise<FillResult> {
  const cursors = { ...req.cursors }
  let tier = req.tier
  const fresh: Game[] = []
  const seen = new Set<string>()

  let pages = 0
  let noProgress = 0
  let error: string | null = null

  while (pages < MAX_PAGES_PER_FILL && tier < provider.tierCount) {
    if (req.signal?.aborted) break

    const offset = cursors[tier] ?? 0

    let page
    try {
      page = await provider.getDiscoveryPage({ filters: req.filters, tier, offset, signal: req.signal })
    } catch (err) {
      if (req.signal?.aborted) break
      // One failed page is not an empty catalogue. The error is reported, the
      // cursor is left where it was, and the next fill retries the same page.
      error = describeGatewayError(err)
      break
    }

    pages++
    cursors[tier] = page.nextOffset

    let added = 0
    for (const g of page.items) {
      if (seen.has(g.id)) continue
      seen.add(g.id)
      // Already in the pool is not the same as useless — it may still be
      // unanswered and rankable — but it is not *new*, and progress has to be
      // measured in new material or the loop cannot terminate.
      if (req.pool[g.id]) continue
      if ((req.statuses[g.id] ?? 'unresolved') !== 'unresolved') continue
      fresh.push(g)
      added++
    }

    if (added === 0) noProgress++
    else noProgress = 0

    // Drop to the next rung only when this one is *genuinely* finished — the
    // provider said so. Nothing else advances the tier.
    if (page.tierExhausted) {
      tier++
      cursors[tier] ??= 0
      noProgress = 0
      continue
    }

    // Stop working, but leave the tier where it is: the cursor has moved, so
    // the next fill picks up further along rather than declaring an end.
    if (noProgress >= NO_PROGRESS_LIMIT) break

    if (fresh.length >= DECK_LOW_WATER * 3) break
  }

  return {
    fresh,
    tier,
    cursors,
    // Only true when the ladder itself is finished — never because one page
    // came back empty, and never because a request failed.
    exhausted: tier >= provider.tierCount && !error,
    error,
  }
}
