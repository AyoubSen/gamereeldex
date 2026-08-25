import type { Game } from '../types'
import type { Rail } from './recommend'

export interface RecommendationOutcome {
  causedBy: string
  kind: 'action' | 'franchise'
  label: string
}

export type RecommendationOutcomes = Record<string, RecommendationOutcome>

/** Freeze presentation data so background scoring cannot rewrite the visible page. */
export function snapshotRails(rails: Rail[]): Rail[] {
  return rails.map((rail) => ({
    ...rail,
    items: rail.items.map((item) => ({
      ...item,
      game: {
        ...item.game,
        genres: [...item.game.genres],
        themes: [...item.game.themes],
        platforms: [...item.game.platforms],
        platformLabels: [...item.game.platformLabels],
        ...(item.game.similarIds ? { similarIds: [...item.game.similarIds] } : {}),
      },
      reasons: [...item.reasons],
    })),
  }))
}

/** Adopt background results only when no recommendation order has been shown. */
export function adoptFirstRails(current: Rail[], live: Rail[], hasPresented: boolean): Rail[] {
  if (hasPresented || !live.some((rail) => rail.items.length > 0)) return current
  return snapshotRails(live)
}

/** Only visible differences make a fresh result worth offering to the player. */
export function railManifestKey(rails: Rail[]): string {
  return rails
    .map(
      (rail) =>
        `${rail.id}:${rail.items
          .map((item) => `${item.game.id}[${item.reasons.join('|')}]`)
          .join(',')}`,
    )
    .join(';')
}

export function recommendationIds(rails: Rail[]): Set<string> {
  return new Set(rails.flatMap((rail) => rail.items.map((item) => item.game.id)))
}

export function markRecommendationOutcome(
  current: RecommendationOutcomes,
  rails: Rail[],
  game: Game,
  label: string,
  excludeFranchise: boolean,
): RecommendationOutcomes {
  const next = clearRecommendationOutcome(current, game.id)
  next[game.id] = { causedBy: game.id, kind: 'action', label }

  if (!excludeFranchise || !game.franchise) return next
  for (const rail of rails) {
    for (const item of rail.items) {
      if (item.game.id === game.id || item.game.franchise !== game.franchise) continue
      next[item.game.id] = {
        causedBy: game.id,
        kind: 'franchise',
        label: `Covered by ${game.franchise}`,
      }
    }
  }
  return next
}

export function clearRecommendationOutcome(
  current: RecommendationOutcomes,
  causedBy: string,
): RecommendationOutcomes {
  return Object.fromEntries(
    Object.entries(current).filter(([, outcome]) => outcome.causedBy !== causedBy),
  )
}
