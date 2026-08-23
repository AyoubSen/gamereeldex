import type { Game } from '../types'

/** Map a long-tailed rating count onto the model's stable 0-100 reach scale. */
export function reachFromRatingCount(ratingCount: number): number {
  const count = Number.isFinite(ratingCount) ? Math.max(0, ratingCount) : 0
  return Math.min(1, Math.log10(count + 1) / Math.log10(6001)) * 100
}

/** Merge records from discovery, lookup and recommendation paths without losing detail. */
export function mergeGame(existing: Game, incoming: Game): Game {
  return {
    ...existing,
    ...incoming,
    genres: incoming.genres.length ? incoming.genres : existing.genres,
    themes: incoming.themes.length ? incoming.themes : existing.themes,
    platforms: incoming.platforms.length ? incoming.platforms : existing.platforms,
    platformLabels: incoming.platformLabels.length
      ? incoming.platformLabels
      : existing.platformLabels,
    summary: incoming.summary || existing.summary,
    coverUrl: incoming.coverUrl ?? existing.coverUrl,
    coverImageId: incoming.coverImageId ?? existing.coverImageId,
    developer: incoming.developer ?? existing.developer,
    publisher: incoming.publisher ?? existing.publisher,
    franchise: incoming.franchise ?? existing.franchise,
    franchiseOrder: incoming.franchiseOrder ?? existing.franchiseOrder,
    similarIds: incoming.similarIds?.length ? incoming.similarIds : existing.similarIds,
    year: incoming.year || existing.year,
    rating: incoming.rating || existing.rating,
    ratingCount: Math.max(incoming.ratingCount, existing.ratingCount),
    follows: Math.max(incoming.follows, existing.follows),
    popularity: Math.max(incoming.popularity, existing.popularity),
    detailed: existing.detailed || incoming.detailed,
  }
}
