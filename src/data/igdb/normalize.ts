import type { Game, PlatformFamily } from '../../types'
import { reachFromRatingCount } from '../game'
import { igdbImageUrl } from './images'
import { familyOfPlatform } from './platforms'

interface NamedRow {
  id?: number
  name?: string
}

export interface IgdbGameRow {
  id?: number
  name?: string
  slug?: string
  summary?: string
  storyline?: string
  first_release_date?: number
  total_rating?: number
  total_rating_count?: number
  rating?: number
  rating_count?: number
  cover?: { image_id?: string }
  genres?: NamedRow[]
  themes?: NamedRow[]
  platforms?: (NamedRow & { abbreviation?: string })[]
  franchises?: NamedRow[]
  collections?: NamedRow[]
  involved_companies?: {
    developer?: boolean
    publisher?: boolean
    company?: NamedRow
  }[]
  similar_games?: number[]
}

export const compoundId = (id: number) => `igdb:${id}`

export function parseIgdbId(id: string): number | undefined {
  if (!id.startsWith('igdb:')) return undefined
  const value = Number(id.slice(5))
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

export function normalizeGame(row: IgdbGameRow): Game | null {
  if (!row.id || !row.name?.trim()) return null

  const ratingCount = finite(row.total_rating_count) || finite(row.rating_count)
  const imageId = row.cover?.image_id
  const platforms = row.platforms ?? []
  const companies = row.involved_companies ?? []

  return {
    id: compoundId(row.id),
    source: 'igdb',
    externalId: row.id,
    slug: row.slug,
    name: row.name.trim(),
    year: row.first_release_date
      ? new Date(row.first_release_date * 1000).getUTCFullYear() || 0
      : 0,
    genres: names(row.genres),
    themes: names(row.themes),
    platforms: dedupe(platforms.map(familyOfPlatform)) as PlatformFamily[],
    platformLabels: dedupe(platforms.map((platform) => platform.name?.trim() ?? '').filter(Boolean)),
    summary: row.summary?.trim() || row.storyline?.trim() || '',
    coverUrl: igdbImageUrl(imageId),
    coverImageId: imageId,
    rating: finite(row.total_rating) || finite(row.rating),
    ratingCount,
    follows: ratingCount,
    popularity: reachFromRatingCount(ratingCount),
    developer: companyName(companies, 'developer'),
    publisher: companyName(companies, 'publisher'),
    franchise: row.franchises?.[0]?.name?.trim() || row.collections?.[0]?.name?.trim(),
    similarIds: dedupe((row.similar_games ?? []).filter((id) => Number.isSafeInteger(id) && id > 0)),
    detailed: true,
  }
}

export function normalizeMany(rows: IgdbGameRow[]): Game[] {
  return rows
    .map(normalizeGame)
    .filter((game): game is Game => Boolean(game?.coverUrl))
}

function companyName(
  companies: NonNullable<IgdbGameRow['involved_companies']>,
  role: 'developer' | 'publisher',
): string | undefined {
  return companies.find((entry) => entry[role])?.company?.name?.trim() || undefined
}

function names(rows: NamedRow[] | undefined): string[] {
  return dedupe((rows ?? []).map((row) => row.name?.trim() ?? '').filter(Boolean))
}

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0
}

function dedupe<T>(values: T[]): T[] {
  return [...new Set(values)]
}
