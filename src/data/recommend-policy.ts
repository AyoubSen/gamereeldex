import type { GameStatus } from '../types'

/**
 * Not played is a factual history answer, not a rejection.
 *
 * It stays out of the discovery deck but may resurface wherever the app is
 * choosing something the player could try next.
 */
export function isRecommendationEligibleStatus(
  status?: GameStatus,
): status is undefined | 'unresolved' | 'not_played' {
  return status === undefined || status === 'unresolved' || status === 'not_played'
}

/** Only decisive intent or possible prior play should hide the rest of a series. */
export function suppressesRecommendationSiblings(status?: GameStatus): boolean {
  return !isRecommendationEligibleStatus(status)
}
