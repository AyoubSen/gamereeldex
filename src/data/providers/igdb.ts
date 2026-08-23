import type { Filters, Game } from '../../types'
import { gatewayGet } from '../igdb/client'
import { normalizeMany, parseIgdbId, type IgdbGameRow } from '../igdb/normalize'
import { platformIdsForFamilies } from '../igdb/platforms'
import type { CatalogProvider, DiscoveryRequest, Page, ProbeRequest } from './types'

const PLATFORM_FAMILIES = [
  'nintendo-home',
  'nintendo-handheld',
  'playstation',
  'xbox',
  'sega',
  'pc',
  'mobile',
  'arcade',
] as const

const PAGE_SIZE = 40
const MAX_OFFSET = 5_000

const GENRE_IDS: Record<string, number> = {
  fighting: 4,
  shooter: 5,
  music: 7,
  platform: 8,
  puzzle: 9,
  racing: 10,
  strategy: 15,
  rpg: 12,
  simulator: 13,
  sport: 14,
  tactical: 24,
  'hack and slash': 25,
  adventure: 31,
  indie: 32,
  arcade: 33,
  'card & board game': 35,
}

function filterParams(filters: Filters): Record<string, string | number | undefined> {
  const genreIds = filters.genres
    .map((genre) => GENRE_IDS[genre.toLowerCase()])
    .filter((id): id is number => id !== undefined)
  const platformIds = platformIdsForFamilies(filters.platforms)
  return {
    yearFrom: filters.yearFrom,
    yearTo: filters.yearTo,
    genreIds: genreIds.length ? genreIds.join(',') : undefined,
    platformIds: platformIds.length ? platformIds.join(',') : undefined,
  }
}

async function getByIds(ids: string[], signal?: AbortSignal): Promise<Game[]> {
  const externalIds = [...new Set(ids.map(parseIgdbId).filter((id): id is number => id !== undefined))]
    .slice(0, 50)
  if (!externalIds.length) return []
  const response = await gatewayGet<IgdbGameRow[]>(
    '/v1/games/by-ids',
    { ids: externalIds.join(',') },
    signal,
  )
  return normalizeMany(response.data)
}

export const igdbProvider: CatalogProvider = {
  id: 'igdb',
  tierCount: 1,
  online: true,

  async getDiscoveryPage(req: DiscoveryRequest): Promise<Page> {
    const response = await gatewayGet<IgdbGameRow[]>(
      '/v1/games/discover',
      {
        ...filterParams(req.filters),
        sort: 'popular',
        limit: PAGE_SIZE,
        offset: req.offset,
      },
      req.signal,
    )
    const items = normalizeMany(response.data)
    const nextOffset = req.offset + PAGE_SIZE
    return {
      items,
      tier: 0,
      nextOffset,
      tierExhausted: response.data.length < PAGE_SIZE || nextOffset >= MAX_OFFSET,
    }
  },

  async search(query: string, signal?: AbortSignal): Promise<Game[]> {
    const term = query.trim()
    if (term.length < 2) return []
    const response = await gatewayGet<IgdbGameRow[]>(
      '/v1/games/search',
      { q: term, limit: 20 },
      signal,
    )
    return normalizeMany(response.data)
  },

  getByIds,

  async getProbe(req: ProbeRequest): Promise<Game | undefined> {
    const platformIds = platformIdsForFamilies(req.platforms ?? [])
    const excludePlatformIds =
      req.platforms?.length === 1
        ? platformIdsForFamilies(PLATFORM_FAMILIES.filter((family) => family !== req.platforms![0]))
        : []
    const response = await gatewayGet<IgdbGameRow[]>(
      '/v1/games/probe',
      {
        yearFrom: req.yearFrom,
        yearTo: req.yearTo,
        platformIds: platformIds.length ? platformIds.join(',') : undefined,
        excludePlatformIds: excludePlatformIds.length ? excludePlatformIds.join(',') : undefined,
        minRatingCount: req.minRatingCount,
        offset: req.rank ?? 0,
        limit: 1,
      },
      req.signal,
    )
    return normalizeMany(response.data)[0]
  },

  async getSuggested(gameIds: string[], signal?: AbortSignal): Promise<Game[]> {
    const seeds = await getByIds(gameIds.slice(0, 6), signal)
    const similar = [...new Set(seeds.flatMap((game) => game.similarIds ?? []))]
      .filter((id) => !seeds.some((game) => game.externalId === id))
      .slice(0, 50)
      .map((id) => `igdb:${id}`)
    return getByIds(similar, signal)
  },
}
