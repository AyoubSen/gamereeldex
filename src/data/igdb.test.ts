import { describe, expect, it } from 'vitest'
import { mergeGame, reachFromRatingCount } from './game'
import { igdbCoverSrcSet, igdbImageUrl } from './igdb/images'
import { normalizeGame, parseIgdbId, type IgdbGameRow } from './igdb/normalize'

const row = (patch: Partial<IgdbGameRow> = {}): IgdbGameRow => ({
  id: 1942,
  name: 'The Witcher 3: Wild Hunt',
  slug: 'the-witcher-3-wild-hunt',
  first_release_date: 1_432_080_000,
  total_rating: 92.5,
  total_rating_count: 3_000,
  cover: { image_id: 'co1wyy' },
  genres: [{ id: 12, name: 'Role-playing (RPG)' }],
  themes: [{ id: 17, name: 'Fantasy' }],
  platforms: [{ id: 48, name: 'PlayStation 4', abbreviation: 'PS4' }],
  franchises: [{ id: 24, name: 'The Witcher' }],
  involved_companies: [
    { developer: true, company: { id: 908, name: 'CD Projekt RED' } },
  ],
  similar_games: [72, 72, 17000],
  ...patch,
})

describe('IGDB normalization', () => {
  it('normalizes cover, metadata, companies and similar games', () => {
    const game = normalizeGame(row())

    expect(game).toMatchObject({
      id: 'igdb:1942',
      source: 'igdb',
      year: 2015,
      coverImageId: 'co1wyy',
      coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1wyy.jpg',
      developer: 'CD Projekt RED',
      franchise: 'The Witcher',
      platforms: ['playstation'],
      similarIds: [72, 17000],
    })
  })

  it('sanitizes sparse and non-finite numeric fields', () => {
    const game = normalizeGame(row({ total_rating: Number.NaN, total_rating_count: Number.NaN }))
    expect(game?.rating).toBe(0)
    expect(game?.ratingCount).toBe(0)
    expect(game?.popularity).toBe(0)
  })

  it('strictly parses only IGDB compound ids', () => {
    expect(parseIgdbId('igdb:1942')).toBe(1942)
    expect(parseIgdbId('rawg:1942')).toBeUndefined()
    expect(parseIgdbId('igdb:nope')).toBeUndefined()
  })

  it('builds responsive public CDN image URLs', () => {
    expect(igdbImageUrl('co1wyy', 'cover_big_2x')).toContain('/t_cover_big_2x/co1wyy.jpg')
    expect(igdbCoverSrcSet('co1wyy')).toContain('528w')
  })

  it('keeps richer fields when partial records are merged', () => {
    const full = normalizeGame(row())!
    const partial = { ...full, summary: '', themes: [], popularity: 0, detailed: false }
    expect(mergeGame(full, partial)).toMatchObject({
      themes: ['Fantasy'],
      popularity: reachFromRatingCount(3_000),
      detailed: true,
    })
  })
})
