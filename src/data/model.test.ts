import { describe, expect, it } from 'vitest'
import type {
  CalibrationAnswer,
  Game,
  GameStatus,
  PlatformFamily,
  Recommendation,
  Sentiment,
  Viewer,
} from '../types'
import {
  CURRENT_YEAR,
  PEAK_AGE,
  blendViewers,
  depthAffinity,
  depthCeiling,
  eraAffinity,
  fameOf,
  fitFromHistory,
  fitViewer,
  platformAffinity,
} from './viewer'
import { EXPLORE_EVERY, diversityPenalty, rankDeck, recognitionScore, withExploration } from './ranking'
import { withFranchiseOrder } from './franchise'
import { MIN_PLAYED_FOR_RECS, buildRails, recommend } from './recommend'
import { buildProfile } from './profile'

/**
 * The model is the product. It is pure, deterministic and network-free, so
 * there is no excuse for not testing it — and every claim the comments make
 * about *why* a constant is what it is should be a claim something checks.
 */

let seq = 0
function game(over: Partial<Game> = {}): Game {
  seq++
  const ratingCount = over.ratingCount ?? 500
  return {
    id: over.id ?? `rawg:${seq}`,
    source: 'rawg',
    externalId: seq,
    name: over.name ?? `Game ${seq}`,
    year: over.year ?? 2005,
    genres: over.genres ?? ['Shooter'],
    themes: over.themes ?? ['Action'],
    platforms: over.platforms ?? ['playstation'],
    platformLabels: ['PS2'],
    summary: '',
    coverUrl: over.coverUrl === undefined ? 'https://x/y.jpg' : over.coverUrl,
    rating: over.rating ?? 80,
    ratingCount,
    follows: over.follows ?? 100,
    popularity: over.popularity ?? 60,
    developer: over.developer,
    publisher: over.publisher,
    franchise: over.franchise,
    franchiseOrder: over.franchiseOrder,
    similarIds: over.similarIds,
    ...over,
  }
}

const viewer = (over: Partial<Viewer> = {}): Viewer => ({
  birthYear: 1992,
  platforms: ['playstation'],
  depth: 0.4,
  confidence: 1,
  calibrated: true,
  ...over,
})

/* ====================================================================== era */

describe('eraAffinity', () => {
  it('peaks at PEAK_AGE (13) — games skew younger than film or anime', () => {
    const birth = 1990
    const scores = new Map<number, number>()
    for (let age = 8; age <= 30; age++) {
      scores.set(age, eraAffinity(birth + age, birth, 0.5))
    }
    const best = [...scores.entries()].sort((a, b) => b[1] - a[1])[0][0]
    expect(best).toBe(PEAK_AGE)
  })

  it('falls off symmetrically either side of the peak', () => {
    const birth = 1990
    expect(eraAffinity(birth + PEAK_AGE - 5, birth, 0.5)).toBeCloseTo(
      eraAffinity(birth + PEAK_AGE + 5, birth, 0.5),
      6,
    )
  })

  it('penalises pre-birth releases, but fame cancels it', () => {
    const birth = 1995
    const obscure = eraAffinity(1985, birth, 0.0)
    const canon = eraAffinity(1985, birth, 1.0)
    expect(obscure).toBeLessThan(0)
    // Tetris travels. An obscure 1985 game does not.
    expect(canon).toBeCloseTo(0, 10)
    expect(canon).toBeGreaterThan(obscure)
  })

  it('never goes negative after the window closes', () => {
    const birth = 1970
    for (let year = birth + 31; year <= CURRENT_YEAR; year++) {
      expect(eraAffinity(year, birth, 0.5)).toBeGreaterThanOrEqual(0)
    }
  })

  it('returns 0 when either year is unknown', () => {
    expect(eraAffinity(0, 1990, 0.5)).toBe(0)
    expect(eraAffinity(2000, 0, 0.5)).toBe(0)
  })
})

/* ================================================================ platform */

describe('platformAffinity', () => {
  const owned: PlatformFamily[] = ['playstation']

  it('rewards a platform the player owned', () => {
    expect(platformAffinity(['playstation'], owned)).toBe(12)
  })

  it('penalises a hard exclusive on a line they never owned', () => {
    expect(platformAffinity(['nintendo-home'], owned)).toBe(-10)
  })

  it('penalises multiplatform releases only mildly', () => {
    // On three consoles they did not own, but it was in every shop window.
    const multi = platformAffinity(['nintendo-home', 'xbox', 'sega'], owned)
    expect(multi).toBe(-4)
    expect(multi).toBeGreaterThan(platformAffinity(['nintendo-home'], owned))
  })

  it('scores PC and mobile neutral — their absence proves nothing', () => {
    expect(platformAffinity(['pc'], owned)).toBe(0)
    expect(platformAffinity(['mobile'], owned)).toBe(0)
    expect(platformAffinity(['pc', 'mobile'], owned)).toBe(0)
  })

  it('scores neutral when nothing is known about ownership', () => {
    expect(platformAffinity(['nintendo-home'], [])).toBe(0)
  })
})

/* =================================================================== depth */

describe('depthAffinity', () => {
  it('treats depth as a ceiling, not a gradient', () => {
    // A deep player is not served *more* obscure things without limit — past
    // the frontier the score collapses. This is the property that stops the
    // deck marching off the end of the catalogue.
    const deep = 0.9
    const ceiling = depthCeiling(deep)
    expect(depthAffinity(ceiling - 0.05, deep)).toBeGreaterThan(0)
    expect(depthAffinity(ceiling + 0.3, deep)).toBeLessThan(-5)
  })

  it('puts the sweet spot below the frontier, not at it', () => {
    const depth = 0.5
    const ceiling = depthCeiling(depth)
    const best = depthAffinity(ceiling * 0.72, depth)
    expect(best).toBeGreaterThan(depthAffinity(ceiling * 0.99, depth))
    expect(best).toBeGreaterThan(depthAffinity(0, depth))
  })

  it('gives a shallow player a lower ceiling than a deep one', () => {
    expect(depthCeiling(0)).toBeLessThan(depthCeiling(1))
    // A famously obscure game scores badly for someone who only knows the canon.
    expect(depthAffinity(0.8, 0.05)).toBeLessThan(depthAffinity(0.8, 0.95))
  })
})

/* ============================================================ recognition */

describe('recognitionScore', () => {
  it('does not reward a game for being new', () => {
    const fresh = game({ year: CURRENT_YEAR, popularity: 70 })
    const settled = game({ year: CURRENT_YEAR - 5, popularity: 70 })
    // A release from this year is close to a guaranteed "no", which is the one
    // answer knowable in advance and therefore the least worth asking.
    expect(recognitionScore(fresh)).toBeLessThan(recognitionScore(settled))
  })

  it('punishes a missing cover — an unrecognisable card is a wasted question', () => {
    const withArt = game({ coverUrl: 'https://x/y.jpg' })
    const without = game({ coverUrl: undefined })
    expect(recognitionScore(without)).toBeLessThan(recognitionScore(withArt))
  })

  it('rewards old-and-still-widely-rated as canon', () => {
    const canon = game({ year: CURRENT_YEAR - 30, popularity: 70 })
    const midAge = game({ year: CURRENT_YEAR - 10, popularity: 70 })
    expect(recognitionScore(canon)).toBeGreaterThan(recognitionScore(midAge))
  })

  it('is clamped to 0-100', () => {
    expect(recognitionScore(game({ popularity: 100, rating: 100, ratingCount: 99999 }))).toBeLessThanOrEqual(100)
    expect(recognitionScore(game({ popularity: 0, rating: 0, year: 0, coverUrl: undefined }))).toBeGreaterThanOrEqual(0)
  })

  it('never returns NaN for a sparsely-populated record', () => {
    // A single NaN makes the ranking comparator return NaN for every pair, at
    // which point the sort is undefined and the deck stops being reproducible.
    const sparse = game({ year: 0, rating: 0, ratingCount: 0, follows: 0, popularity: 0 })
    expect(Number.isNaN(recognitionScore(sparse))).toBe(false)
    expect(Number.isNaN(recognitionScore(sparse, viewer()))).toBe(false)
  })
})

/* =============================================================== diversity */

describe('diversityPenalty', () => {
  it('charges most for a repeated franchise', () => {
    const recent = [game({ franchise: 'Halo', developer: 'Bungie' })]
    const sameFranchise = diversityPenalty(game({ franchise: 'Halo' }), recent)
    const sameDeveloper = diversityPenalty(game({ developer: 'Bungie' }), recent)
    expect(sameFranchise).toBeGreaterThan(sameDeveloper)
    expect(sameDeveloper).toBeGreaterThan(0)
  })

  it('costs nothing on an empty run', () => {
    expect(diversityPenalty(game(), [])).toBe(0)
  })
})

/* ================================================================ ranking */

describe('rankDeck', () => {
  const pool = () =>
    Array.from({ length: 60 }, (_, i) =>
      game({
        id: `rawg:${i}`,
        name: `Game ${i}`,
        year: 1990 + (i % 30),
        popularity: 30 + (i % 60),
        genres: [['Shooter', 'RPG', 'Platform', 'Racing'][i % 4]],
        themes: [['Action', 'Fantasy', 'Horror', 'Comedy'][i % 4]],
        franchise: i % 5 === 0 ? `Series ${Math.floor(i / 5)}` : undefined,
        developer: `Dev ${i % 7}`,
      }),
    )

  it('is deterministic — same input, byte-identical output', () => {
    const v = viewer()
    const a = rankDeck(pool(), { viewer: v }).map((g) => g.id)
    const b = rankDeck(pool(), { viewer: v }).map((g) => g.id)
    expect(a).toEqual(b)
  })

  it('is stable regardless of input order', () => {
    const v = viewer()
    const forward = rankDeck(pool(), { viewer: v }).map((g) => g.id)
    const reversed = rankDeck(pool().reverse(), { viewer: v }).map((g) => g.id)
    expect(reversed).toEqual(forward)
  })

  it('returns every unanswered game exactly once', () => {
    const deck = rankDeck(pool())
    expect(deck.length).toBe(60)
    expect(new Set(deck.map((g) => g.id)).size).toBe(60)
  })

  it('never repeats a franchise inside six cards', () => {
    const deck = rankDeck(pool(), { viewer: viewer() })
    for (let i = 0; i < deck.length; i++) {
      const f = deck[i].franchise
      if (!f) continue
      const window = deck.slice(Math.max(0, i - 5), i)
      expect(window.some((g) => g.franchise === f)).toBe(false)
    }
  })

  it('drops games that are already answered', () => {
    const games = pool()
    const statuses: Record<string, GameStatus> = { 'rawg:0': 'played', 'rawg:1': 'not_played' }
    const deck = rankDeck(games, { statuses })
    expect(deck.find((g) => g.id === 'rawg:0')).toBeUndefined()
    expect(deck.find((g) => g.id === 'rawg:1')).toBeUndefined()
    expect(deck.length).toBe(58)
  })

  it('deduplicates records that share a name and year', () => {
    const dupes = [
      game({ id: 'rawg:a', name: 'Doom', year: 1993 }),
      game({ id: 'rawg:b', name: 'DOOM', year: 1993 }),
    ]
    expect(rankDeck(dupes).length).toBe(1)
  })

  it('does not deal a sequel before its predecessor is answered', () => {
    const series = [
      game({ id: 'rawg:me1', franchise: 'Mass Effect', franchiseOrder: 0, popularity: 50 }),
      game({ id: 'rawg:me2', franchise: 'Mass Effect', franchiseOrder: 1, popularity: 90 }),
    ]
    const statuses: Record<string, GameStatus> = {}
    const deck = rankDeck(series, { statuses, pool: series })
    expect(deck.map((g) => g.id)).toEqual(['rawg:me1'])
  })

  it('releases the sequel once the first is answered', () => {
    const series = [
      game({ id: 'rawg:me1', franchise: 'Mass Effect', franchiseOrder: 0 }),
      game({ id: 'rawg:me2', franchise: 'Mass Effect', franchiseOrder: 1 }),
    ]
    const statuses: Record<string, GameStatus> = { 'rawg:me1': 'played' }
    const deck = rankDeck(series, { statuses, pool: series })
    expect(deck.map((g) => g.id)).toEqual(['rawg:me2'])
  })
})

/* ============================================================ exploration */

describe('withExploration', () => {
  const pool = Array.from({ length: 40 }, (_, i) =>
    game({
      id: `rawg:${i}`,
      year: 1985 + i,
      popularity: 20 + ((i * 13) % 70),
      platforms: [(['playstation', 'nintendo-home', 'sega', 'xbox'] as PlatformFamily[])[i % 4]],
    }),
  )

  it('produces a different order than the tuned ranking alone', () => {
    const v = viewer()
    const tuned = rankDeck(pool, { viewer: v }).map((g) => g.id)
    const mixed = withExploration(pool, { viewer: v }).map((g) => g.id)
    expect(mixed).not.toEqual(tuned)
  })

  it('still returns every game exactly once', () => {
    const mixed = withExploration(pool, { viewer: viewer() })
    expect(mixed.length).toBe(pool.length)
    expect(new Set(mixed.map((g) => g.id)).size).toBe(pool.length)
  })

  it('is deterministic — the cadence is fixed, not random', () => {
    const v = viewer()
    expect(withExploration(pool, { viewer: v }).map((g) => g.id)).toEqual(
      withExploration(pool, { viewer: v }).map((g) => g.id),
    )
  })

  it('falls back to plain ranking when nothing is known', () => {
    const cold = viewer({ confidence: 0 })
    expect(withExploration(pool, { viewer: cold }).map((g) => g.id)).toEqual(
      rankDeck(pool, { viewer: undefined }).map((g) => g.id),
    )
  })

  it('surfaces platforms the fit would otherwise have closed off', () => {
    // The point of the slot: a fit that concludes "no Sega history" must not be
    // able to stop Sega games appearing, or the conclusion can never be revised.
    const v = viewer({ platforms: ['playstation'], confidence: 1 })
    const mixed = withExploration(pool, { viewer: v }).slice(0, EXPLORE_EVERY * 3)
    expect(mixed.some((g) => g.platforms.includes('sega'))).toBe(true)
  })
})

/* ================================================================ fitting */

describe('fitViewer', () => {
  const probe = (year: number, played: boolean | null, over: Partial<Game> = {}): CalibrationAnswer => ({
    game: game({ year, ...over }),
    played,
  })

  it('fits a birth year around PEAK_AGE below the recognised releases', () => {
    const answers = [
      probe(2003, true),
      probe(2005, true),
      probe(2007, true),
      probe(1988, false, { popularity: 90, rating: 90 }),
      probe(2019, false),
    ]
    const v = fitViewer(answers)
    expect(v.birthYear).toBeGreaterThan(1985)
    expect(v.birthYear).toBeLessThan(1998)
  })

  it('gives zero confidence to a fully skipped round', () => {
    const v = fitViewer([probe(2000, null), probe(2010, null)])
    expect(v.confidence).toBe(0)
    expect(v.birthYear).toBe(0)
  })

  it('gives an all-yes round low confidence — no contrast to fit against', () => {
    const compliant = fitViewer(Array.from({ length: 10 }, (_, i) => probe(2000 + i, true)))
    const mixed = fitViewer(
      Array.from({ length: 10 }, (_, i) => probe(2000 + i, i % 2 === 0)),
    )
    expect(compliant.confidence).toBeLessThan(mixed.confidence)
  })

  it('lets a "no" pull the depth ceiling in, where a skip leaves it wide', () => {
    // A skip is the absence of evidence, so the bracket stays unconstrained.
    // A "no" is evidence, and it has to be able to bound the estimate — a fit
    // that only ever moves one direction is not a fit.
    const answered = fitViewer([
      probe(2000, true, { popularity: 30 }),
      probe(2002, false, { popularity: 20 }),
    ])
    const skipped = fitViewer([
      probe(2000, true, { popularity: 30 }),
      probe(2002, null, { popularity: 20 }),
    ])
    expect(answered.depth).toBeLessThan(skipped.depth)
  })

  it('rejects an implausible fitted birth year rather than storing it', () => {
    const v = fitViewer([probe(1975, true)])
    // 1975 - 13 = 1962, plausible; but a single answer should not produce
    // confidence worth acting on.
    expect(v.confidence).toBeLessThan(0.6)
  })
})

describe('fitFromHistory', () => {
  let hid = 0

  /**
   * A history made of eras with fixed yes-*rates* but caller-chosen sizes, so a
   * test can vary exposure without varying what the exposure says.
   */
  function history(eras: { year: number; rate: number; total: number }[]) {
    const games: Game[] = []
    const statuses: Record<string, GameStatus> = {}
    for (const era of eras) {
      const yes = Math.round(era.total * era.rate)
      for (let i = 0; i < era.total; i++) {
        const g = game({ id: `h${hid++}`, year: era.year })
        games.push(g)
        statuses[g.id] = i < yes ? 'played' : 'not_played'
      }
    }
    return { games, statuses }
  }

  it('is rate-based, not count-based — unequal exposure must not bias the fit', () => {
    // The deck decides what gets shown and the deck is ordered by the fit, so a
    // count-based fit would measure its own bias and compound it every pass.
    // Here the same two eras carry the same rates under opposite exposure; the
    // fitted year has to come out the same both times.
    const heavyOnStrong = history([
      { year: 2004, rate: 0.8, total: 100 },
      { year: 1984, rate: 0.2, total: 10 },
    ])
    const heavyOnWeak = history([
      { year: 2004, rate: 0.8, total: 10 },
      { year: 1984, rate: 0.2, total: 100 },
    ])
    const a = fitFromHistory(heavyOnStrong.games, heavyOnStrong.statuses)
    const b = fitFromHistory(heavyOnWeak.games, heavyOnWeak.statuses)
    expect(a.viewer.birthYear).toBeDefined()
    expect(a.viewer.birthYear).toBe(b.viewer.birthYear)
  })

  it('does move when the rates themselves change', () => {
    // The companion to the test above: exposure-invariant must not mean inert.
    const younger = history([
      { year: 2004, rate: 0.9, total: 40 },
      { year: 1984, rate: 0.1, total: 40 },
    ])
    const older = history([
      { year: 2004, rate: 0.1, total: 40 },
      { year: 1984, rate: 0.9, total: 40 },
    ])
    const a = fitFromHistory(younger.games, younger.statuses).viewer.birthYear!
    const b = fitFromHistory(older.games, older.statuses).viewer.birthYear!
    expect(a).toBeGreaterThan(b)
  })

  it('locates the birth year from the era with the highest yes-rate', () => {
    const { games, statuses } = history([
      { year: 2004, rate: 0.9, total: 20 },
      { year: 1984, rate: 0.05, total: 20 },
      { year: 2018, rate: 0.05, total: 20 },
    ])
    const { viewer: fit } = fitFromHistory(games, statuses)
    expect(fit.birthYear).toBeDefined()
    expect(Math.abs(fit.birthYear! - (2004 - PEAK_AGE))).toBeLessThanOrEqual(6)
  })

  it('refuses to fit on too little evidence', () => {
    const g = [game({ year: 2000 })]
    const { viewer: fit, sample } = fitFromHistory(g, { [g[0].id]: 'played' })
    expect(sample).toBe(1)
    expect(fit.birthYear).toBeUndefined()
  })

  it('ignores games too new to have been played by anyone yet', () => {
    const games = Array.from({ length: 20 }, (_, i) => game({ id: `n${i}`, year: CURRENT_YEAR }))
    const statuses = Object.fromEntries(games.map((g) => [g.id, 'not_played' as GameStatus]))
    const { sample } = fitFromHistory(games, statuses)
    expect(sample).toBe(0)
  })

  it('maps lifecycle states to played/unplayed and ignores unsure', () => {
    const decisive: GameStatus[] = [
      'played',
      'playing',
      'paused',
      'dropped',
      'completed',
      'not_played',
      'want_to_play',
      'not_interested',
    ]
    const games = [...decisive, 'unsure' as const].map((status, i) =>
      game({ id: `state-${status}-${i}`, year: 2000 }),
    )
    const statuses = Object.fromEntries(
      games.map((g, i) => [g.id, decisive[i] ?? 'unsure']),
    )
    expect(fitFromHistory(games, statuses).sample).toBe(decisive.length)
  })

  it('fits lifecycle states exactly like their decisive played/unplayed answers', () => {
    const lifecycle: Exclude<GameStatus, 'unresolved' | 'unsure'>[] = [
      'played',
      'playing',
      'paused',
      'dropped',
      'completed',
      'not_played',
      'want_to_play',
      'not_interested',
      'played',
      'not_played',
    ]
    const games = lifecycle.map((status, i) => game({
      id: `fit-${status}-${i}`,
      year: i < 5 ? 2000 : 1990,
      popularity: 20 + i * 7,
      platforms: [i % 2 ? 'playstation' : 'sega'],
    }))
    const statuses = Object.fromEntries(games.map((g, i) => [g.id, lifecycle[i]]))
    const mapped = Object.fromEntries(games.map((g, i) => [
      g.id,
      i < 5 || i === 8 ? 'played' : 'not_played',
    ])) as Record<string, GameStatus>

    expect(fitFromHistory(games, statuses)).toEqual(fitFromHistory(games, mapped))
  })
})

describe('buildProfile', () => {
  it('counts lifecycle states and separates weighted positive and negative taste', () => {
    const library = [
      game({ id: 'loved', themes: ['Horror'], genres: ['Adventure'], developer: 'Love Dev' }),
      game({ id: 'liked', themes: ['Fantasy'], genres: ['RPG'] }),
      game({ id: 'completed', themes: ['Strategy'], genres: ['Strategy'] }),
      game({ id: 'generic', themes: ['Action'], genres: ['Action'] }),
      game({ id: 'paused', themes: ['Puzzle'], genres: ['Puzzle'] }),
      game({ id: 'dropped', themes: ['Roguelike'], genres: ['RPG'], developer: 'Drop Dev' }),
      game({ id: 'disliked', themes: ['Cozy'], genres: ['Simulation'], developer: 'Avoid Dev' }),
      game({ id: 'mixed', themes: ['Drama'], genres: ['Adventure'] }),
      game({ id: 'wanted', themes: ['Wishlist'], genres: ['RPG'] }),
      game({ id: 'not-played', themes: ['Neutral'], genres: ['RPG'] }),
      game({ id: 'no-interest', themes: ['Sport'], genres: ['Sport'], developer: 'No Dev' }),
    ]
    const statuses: Record<string, GameStatus> = {
      loved: 'played',
      liked: 'playing',
      completed: 'completed',
      generic: 'played',
      paused: 'paused',
      dropped: 'dropped',
      disliked: 'completed',
      mixed: 'played',
      wanted: 'want_to_play',
      'not-played': 'not_played',
      'no-interest': 'not_interested',
    }
    const sentiments: Record<string, Sentiment> = {
      loved: 'loved',
      liked: 'liked',
      disliked: 'disliked',
      mixed: 'mixed',
    }
    const profile = buildProfile(
      Object.fromEntries(library.map((g) => [g.id, g])),
      statuses,
      [],
      sentiments,
    )

    expect(profile).toMatchObject({
      playedCount: 8,
      playingCount: 1,
      pausedCount: 1,
      droppedCount: 1,
      completedCount: 2,
      wantToPlayCount: 1,
    })
    expect(Object.fromEntries(profile.themes.map((x) => [x.name, x.count]))).toEqual({
      Horror: 4,
      Fantasy: 3,
      Strategy: 2,
      Action: 1.25,
      Puzzle: 0.5,
      Drama: 0.35,
    })
    expect(Object.fromEntries(profile.negativeThemes.map((x) => [x.name, x.count]))).toEqual({
      Cozy: 4,
      Sport: 0.5,
    })
    expect(profile.negativeDevelopers).toEqual([
      { name: 'Avoid Dev', count: 4 },
      { name: 'No Dev', count: 0.5 },
    ])
    expect(profile.negativeThemes.some((x) => x.name === 'Roguelike')).toBe(false)
    expect(profile.themes.some((x) => x.name === 'Wishlist')).toBe(false)
    expect(profile.themes.some((x) => x.name === 'Neutral')).toBe(false)
    expect(profile.negativeThemes.some((x) => x.name === 'Neutral')).toBe(false)
    expect(profile.playedIds).toEqual([
      'loved',
      'liked',
      'completed',
      'generic',
      'paused',
      'mixed',
    ])
  })

  it('uses recency only to break equal-strength seed ties', () => {
    const older = game({ id: 'older' })
    const newer = game({ id: 'newer' })
    const statuses: Record<string, GameStatus> = { older: 'played', newer: 'played' }
    const profile = buildProfile(
      { older, newer },
      statuses,
      [
        { gameId: 'older', status: 'played', previousStatus: 'unresolved', at: 1 },
        { gameId: 'newer', status: 'played', previousStatus: 'unresolved', at: 2 },
      ],
      {},
    )
    expect(profile.playedIds).toEqual(['newer', 'older'])
  })
})

describe('blendViewers', () => {
  const calibrated = viewer({ birthYear: 1990, depth: 0.3, confidence: 0.6 })

  it('keeps the calibration untouched with no swipe evidence', () => {
    expect(blendViewers(calibrated, {}, 0)).toEqual(calibrated)
  })

  it('hands over gradually rather than switching', () => {
    const early = blendViewers(calibrated, { birthYear: 2000 }, 10)
    const later = blendViewers(calibrated, { birthYear: 2000 }, 90)
    expect(early.birthYear).toBeLessThan(later.birthYear)
    expect(later.birthYear).toBeLessThan(2000)
  })

  it('saturates — a thousand swipes is not ten times a hundred', () => {
    const a = blendViewers(calibrated, { birthYear: 2000 }, 100)
    const b = blendViewers(calibrated, { birthYear: 2000 }, 10000)
    expect(a.birthYear).toBe(b.birthYear)
    expect(a.confidence).toBe(b.confidence)
  })

  it('replaces platforms outright rather than averaging a set', () => {
    const strong = blendViewers(calibrated, { platforms: ['sega'] }, 100)
    expect(strong.platforms).toEqual(['sega'])
    const weak = blendViewers(calibrated, { platforms: ['sega'] }, 5)
    expect(weak.platforms).toEqual(calibrated.platforms)
  })
})

/* ============================================================== franchise */

describe('withFranchiseOrder', () => {
  it('orders a series by release year', () => {
    const series = [
      game({ id: 'b', name: 'ME2', franchise: 'Mass Effect', year: 2010 }),
      game({ id: 'a', name: 'ME1', franchise: 'Mass Effect', year: 2007 }),
    ]
    const out = withFranchiseOrder(series)
    expect(out.find((g) => g.id === 'a')?.franchiseOrder).toBe(0)
    expect(out.find((g) => g.id === 'b')?.franchiseOrder).toBe(1)
  })

  it('leaves an oversized group unordered — that is a catalogue, not a series', () => {
    const huge = Array.from({ length: 30 }, (_, i) =>
      game({ id: `s${i}`, franchise: 'Sonic', year: 1991 + i }),
    )
    expect(withFranchiseOrder(huge).every((g) => g.franchiseOrder === undefined)).toBe(true)
  })

  it('does not mutate its input', () => {
    const series = [
      game({ id: 'a', franchise: 'X', year: 2000 }),
      game({ id: 'b', franchise: 'X', year: 2001 }),
    ]
    withFranchiseOrder(series)
    expect(series[0].franchiseOrder).toBeUndefined()
  })
})

/* ============================================================ recommend */

describe('recommend', () => {
  function played(games: Game[]) {
    const statuses: Record<string, GameStatus> = {}
    for (const g of games) statuses[g.id] = 'played'
    return statuses
  }

  it('refuses to recommend from too thin a profile', () => {
    const liked = Array.from({ length: MIN_PLAYED_FOR_RECS - 1 }, (_, i) =>
      game({ id: `p${i}`, themes: ['Horror'] }),
    )
    const statuses = played(liked)
    const pool = [...liked, game({ id: 'c1', themes: ['Horror'] })]
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})
    expect(recommend({ profile, pool, statuses })).toEqual([])
  })

  it('excludes the whole franchise after a decisive answer', () => {
    // Recommending Portal 2 to someone who played Portal is a reminder.
    const liked = Array.from({ length: 6 }, (_, i) =>
      game({ id: `p${i}`, themes: ['Horror'], franchise: i === 0 ? 'Portal' : undefined }),
    )
    const statuses = played(liked)
    const pool = [
      ...liked,
      game({ id: 'sequel', themes: ['Horror'], franchise: 'Portal' }),
      game({ id: 'other', themes: ['Horror'] }),
    ]
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})
    const recs = recommend({ profile, pool, statuses })
    expect(recs.find((r) => r.game.id === 'sequel')).toBeUndefined()
    expect(recs.find((r) => r.game.id === 'other')).toBeDefined()
  })

  it('does not let Not played yet suppress its franchise', () => {
    const training = Array.from({ length: 5 }, (_, i) =>
      game({ id: `training-${i}`, themes: ['Horror'] }),
    )
    const seen = game({ id: 'seen', themes: ['Horror'], franchise: 'Portal' })
    const sequel = game({ id: 'sequel', themes: ['Horror'], franchise: 'Portal' })
    const pool = [...training, seen, sequel]
    const statuses: Record<string, GameStatus> = {
      ...played(training),
      seen: 'not_played',
    }
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})

    expect(recommend({ profile, pool, statuses }).map((rec) => rec.game.id)).toEqual([
      'seen',
      'sequel',
    ])
  })

  it('returns unresolved and Not played yet candidates', () => {
    const liked = Array.from({ length: 8 }, (_, i) => game({ id: `p${i}`, themes: ['Horror'] }))
    const seen = game({ id: 'seen', themes: ['Horror'] })
    const fresh = game({ id: 'new', themes: ['Horror'] })
    const statuses: Record<string, GameStatus> = { ...played(liked), seen: 'not_played' }
    const pool = [...liked, seen, fresh]
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})
    const recs = recommend({ profile, pool, statuses })
    expect(recs.map((rec) => rec.game.id)).toEqual(['new', 'seen'])
  })

  it('excludes every resolved lifecycle status except Not played yet', () => {
    const training = Array.from({ length: 5 }, (_, i) =>
      game({ id: `training-${i}`, themes: ['Horror'] }),
    )
    const resolved: Exclude<GameStatus, 'unresolved'>[] = [
      'played',
      'not_played',
      'want_to_play',
      'playing',
      'paused',
      'dropped',
      'completed',
      'not_interested',
      'unsure',
    ]
    const candidates = resolved.map((status) =>
      game({ id: `resolved-${status}`, themes: ['Horror'] }),
    )
    const unresolved = game({ id: 'still-unresolved', themes: ['Horror'] })
    const pool = [...training, ...candidates, unresolved]
    const statuses: Record<string, GameStatus> = {
      ...played(training),
      ...Object.fromEntries(candidates.map((candidate, i) => [candidate.id, resolved[i]])),
    }
    const profile = buildProfile(
      Object.fromEntries(pool.map((g) => [g.id, g])),
      statuses,
      [],
      {},
    )

    expect(recommend({ profile, pool, statuses }).map((rec) => rec.game.id)).toEqual([
      'resolved-not_played',
      'still-unresolved',
    ])
  })

  it('never returns a dismissed recommendation', () => {
    const liked = Array.from({ length: 8 }, (_, i) => game({ id: `p${i}`, themes: ['Horror'] }))
    const statuses: Record<string, GameStatus> = {
      ...played(liked),
      dismissed: 'not_played',
    }
    const pool = [
      ...liked,
      game({ id: 'dismissed', themes: ['Horror'] }),
      game({ id: 'kept', themes: ['Horror'] }),
    ]
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})
    const recs = recommend({
      profile,
      pool,
      statuses,
      dismissedRecommendationIds: ['dismissed'],
    })
    expect(recs.some((r) => r.game.id === 'dismissed')).toBe(false)
    expect(recs.some((r) => r.game.id === 'kept')).toBe(true)
  })

  it('gives every recommendation a reason, and at most two', () => {
    const liked = Array.from({ length: 8 }, (_, i) =>
      game({ id: `p${i}`, themes: ['Horror'], developer: 'FromSoft' }),
    )
    const statuses = played(liked)
    const pool = [...liked, game({ id: 'new', themes: ['Horror'], developer: 'FromSoft', rating: 92 })]
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})
    const recs = recommend({ profile, pool, statuses })
    expect(recs.length).toBeGreaterThan(0)
    for (const r of recs) {
      expect(r.reasons.length).toBeGreaterThan(0)
      expect(r.reasons.length).toBeLessThanOrEqual(2)
    }
  })

  it('explains reach-only recommendations and drops unexplained positives', () => {
    const liked = Array.from({ length: 8 }, (_, i) =>
      game({ id: `p${i}`, themes: ['Horror'], genres: ['Adventure'], rating: 90 }),
    )
    const statuses = played(liked)
    const pool = [
      ...liked,
      game({ id: 'reachable', themes: ['Sport'], genres: ['Sport'], rating: 0, popularity: 60 }),
      game({ id: 'weak', themes: ['Sport'], genres: ['Sport'], rating: 0, popularity: 20 }),
    ]
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})
    const recs = recommend({ profile, pool, statuses })
    expect(recs.find((r) => r.game.id === 'reachable')?.reasons).toEqual(['Widely played'])
    expect(recs.some((r) => r.game.id === 'weak')).toBe(false)
    expect(recs.every((r) => r.score <= 0 || r.reasons.length > 0)).toBe(true)
  })

  it('is deterministic', () => {
    const liked = Array.from({ length: 8 }, (_, i) => game({ id: `p${i}`, themes: ['Horror'] }))
    const statuses = played(liked)
    const pool = [...liked, ...Array.from({ length: 10 }, (_, i) => game({ id: `c${i}`, themes: ['Horror'] }))]
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})
    const a = recommend({ profile, pool, statuses }).map((r) => r.game.id)
    const b = recommend({ profile, pool, statuses }).map((r) => r.game.id)
    expect(a).toEqual(b)
  })

  it('does not simply rank by popularity — taste has to beat fame', () => {
    const liked = Array.from({ length: 8 }, (_, i) =>
      game({ id: `p${i}`, themes: ['Horror'], genres: ['Adventure'] }),
    )
    const statuses = played(liked)
    const onTaste = game({ id: 'taste', themes: ['Horror'], genres: ['Adventure'], popularity: 30, rating: 78 })
    const famous = game({ id: 'famous', themes: ['Sport'], genres: ['Sport'], popularity: 100, rating: 78 })
    const pool = [...liked, onTaste, famous]
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})
    const recs = recommend({ profile, pool, statuses })
    const rankOf = (id: string) => recs.findIndex((r) => r.game.id === id)
    expect(rankOf('taste')).toBeGreaterThanOrEqual(0)
    expect(rankOf('taste')).toBeLessThan(rankOf('famous') === -1 ? Infinity : rankOf('famous'))
  })

  it('orders positive matches by sentiment and lifecycle engagement', () => {
    const training = [
      game({ id: 'train-loved', themes: ['Loved'], genres: [] }),
      game({ id: 'train-liked', themes: ['Liked'], genres: [] }),
      game({ id: 'train-completed', themes: ['Completed'], genres: [] }),
      game({ id: 'train-generic', themes: ['Generic'], genres: [] }),
      game({ id: 'train-playing', themes: ['Playing'], genres: [] }),
      game({ id: 'train-paused', themes: ['Paused'], genres: [] }),
      game({ id: 'train-mixed', themes: ['Mixed'], genres: [] }),
    ]
    const statuses: Record<string, GameStatus> = {
      'train-loved': 'played',
      'train-liked': 'played',
      'train-completed': 'completed',
      'train-generic': 'played',
      'train-playing': 'playing',
      'train-paused': 'paused',
      'train-mixed': 'played',
    }
    const sentiments: Record<string, Sentiment> = {
      'train-loved': 'loved',
      'train-liked': 'liked',
      'train-mixed': 'mixed',
    }
    const candidates = ['Loved', 'Liked', 'Completed', 'Generic', 'Playing', 'Paused', 'Mixed']
      .map((theme) => game({ id: `candidate-${theme}`, themes: [theme], genres: [] }))
    const pool = [...training, ...candidates]
    const profile = buildProfile(
      Object.fromEntries(pool.map((g) => [g.id, g])),
      statuses,
      [],
      sentiments,
    )

    expect(recommend({ profile, pool, statuses }).map((r) => r.game.id)).toEqual(
      candidates.map((candidate) => candidate.id),
    )
  })

  it('penalises negative matches while preserving positive reasons', () => {
    const positive = Array.from({ length: 5 }, (_, i) =>
      game({
        id: `positive-${i}`,
        themes: ['Adventure', 'Heroic', 'Exploration'],
        genres: [],
        developer: undefined,
      }),
    )
    const disliked = game({ id: 'disliked', themes: ['Avoid'], genres: ['Avoid'], developer: 'Avoid Dev' })
    const notInterested = game({ id: 'not-interested', themes: ['Light Avoid'], genres: [] })
    const clean = game({ id: 'clean', themes: ['Adventure', 'Heroic', 'Exploration'], genres: [] })
    const light = game({
      id: 'light',
      themes: ['Adventure', 'Heroic', 'Exploration', 'Light Avoid'],
      genres: [],
    })
    const strong = game({
      id: 'strong',
      themes: ['Adventure', 'Heroic', 'Exploration', 'Avoid'],
      genres: ['Avoid'],
      developer: 'Avoid Dev',
    })
    const pool = [...positive, disliked, notInterested, clean, light, strong]
    const statuses: Record<string, GameStatus> = {
      ...played(positive),
      disliked: 'dropped',
      'not-interested': 'not_interested',
    }
    const profile = buildProfile(
      Object.fromEntries(pool.map((g) => [g.id, g])),
      statuses,
      [],
      { disliked: 'disliked' },
    )
    const recs = recommend({ profile, pool, statuses })
    const byId = Object.fromEntries(recs.map((rec) => [rec.game.id, rec]))

    expect(byId.clean.score).toBeGreaterThan(byId.light.score)
    expect(byId.light.score).toBeGreaterThan(byId.strong.score)
    expect(byId.light.reasons).toEqual(byId.clean.reasons)
    expect(byId.strong.reasons.length).toBeGreaterThan(0)
  })

  it('does not unlock recommendations from dropped games without taste signals', () => {
    const dropped = Array.from({ length: 5 }, (_, i) => game({ id: `dropped-${i}` }))
    const candidate = game({ id: 'candidate' })
    const pool = [...dropped, candidate]
    const statuses = Object.fromEntries(dropped.map((g) => [g.id, 'dropped' as const]))
    const profile = buildProfile(Object.fromEntries(pool.map((g) => [g.id, g])), statuses, [], {})

    expect(profile.playedCount).toBe(5)
    expect(profile.playedIds).toEqual([])
    expect(recommend({ profile, pool, statuses })).toEqual([])
  })
})

describe('buildRails', () => {
  const recommendation = (g: Game, score: number): Recommendation => ({
    game: g,
    score,
    reasons: ['Test signal'],
  })

  it('reserves the strongest era candidates before filling For You', () => {
    const playedGames = Array.from({ length: 5 }, (_, i) =>
      game({ id: `played-era-${i}`, year: CURRENT_YEAR - 2, popularity: 60 }),
    )
    const statuses = Object.fromEntries(playedGames.map((g) => [g.id, 'played' as GameStatus]))
    const profile = buildProfile(
      Object.fromEntries(playedGames.map((g) => [g.id, g])),
      statuses,
      [],
      {},
    )
    const era = Array.from({ length: 3 }, (_, i) =>
      recommendation(game({ id: `era-${i}`, year: CURRENT_YEAR - 10, popularity: 60 }), 100 - i),
    )
    const general = Array.from({ length: 12 }, (_, i) =>
      recommendation(game({ id: `general-${i}`, year: CURRENT_YEAR - 2, popularity: 60 }), 80 - i),
    )

    const rails = buildRails([...era, ...general], viewer({ birthYear: 0, depth: 0.6 }), profile)
    const eraRail = rails.find((rail) => rail.id === 'eras')
    const strongest = rails.find((rail) => rail.id === 'strongest')
    expect(eraRail?.items.map((item) => item.game.id)).toEqual(['era-0', 'era-1', 'era-2'])
    expect(strongest?.items).toHaveLength(12)
    expect(strongest?.items.some((item) => item.game.id.startsWith('era-'))).toBe(false)
  })

  it('uses viewer age rather than a fixed game-age cutoff for the era rail', () => {
    const beforeExposure = Array.from({ length: 3 }, (_, i) =>
      recommendation(game({ id: `young-era-${i}`, year: CURRENT_YEAR - 10 }), 50 - i),
    )
    const rails = buildRails(
      beforeExposure,
      viewer({ birthYear: CURRENT_YEAR - 16, depth: 0.6 }),
    )
    expect(rails.find((rail) => rail.id === 'eras')?.items).toHaveLength(3)
  })
})

/* ================================================================= fame */

describe('fameOf', () => {
  it('rescues a critically canonised game from being filed as obscure', () => {
    const acclaimed = game({ popularity: 40, rating: 96 })
    const forgotten = game({ popularity: 40, rating: 62 })
    expect(fameOf(acclaimed)).toBeGreaterThan(fameOf(forgotten))
  })

  it('stays within 0-1', () => {
    expect(fameOf(game({ popularity: 0, rating: 0 }))).toBeGreaterThanOrEqual(0)
    expect(fameOf(game({ popularity: 100, rating: 100 }))).toBeLessThanOrEqual(1)
  })
})
