import { describe, expect, it } from 'vitest'
import type { Game, Recommendation } from '../types'
import type { Rail } from './recommend'
import {
  adoptFirstRails,
  clearRecommendationOutcome,
  markRecommendationOutcome,
  railManifestKey,
  recommendationIds,
  snapshotRails,
} from './recommend-session'

function game(id: string, franchise?: string): Game {
  return {
    id,
    source: 'local',
    name: id,
    year: 2020,
    genres: ['Adventure'],
    themes: ['Exploration'],
    platforms: ['pc'],
    platformLabels: ['PC'],
    summary: '',
    rating: 80,
    ratingCount: 100,
    follows: 100,
    popularity: 50,
    franchise,
  }
}

function recommendation(item: Game, reason = 'Test reason'): Recommendation {
  return { game: item, score: 10, reasons: [reason] }
}

function rails(...games: Game[]): Rail[] {
  return [
    {
      id: 'strongest',
      title: 'For you',
      subtitle: 'Closest',
      items: games.map((item) => recommendation(item)),
    },
  ]
}

describe('recommendation session', () => {
  it('takes an immutable presentation snapshot', () => {
    const source = rails(game('one'))
    const snapshot = snapshotRails(source)
    source[0].items[0].game.name = 'Changed'
    source[0].items[0].game.themes.push('New theme')
    source[0].items[0].reasons[0] = 'Changed reason'

    expect(snapshot[0].items[0].game.name).toBe('one')
    expect(snapshot[0].items[0].game.themes).toEqual(['Exploration'])
    expect(snapshot[0].items[0].reasons).toEqual(['Test reason'])
  })

  it('detects visible order, rail, and reason changes', () => {
    const one = game('one')
    const two = game('two')
    const original = rails(one, two)
    const reordered = rails(two, one)
    const newReason = rails(one, two)
    newReason[0].items[0].reasons = ['A newer reason']

    expect(railManifestKey(snapshotRails(original))).toBe(railManifestKey(original))
    expect(railManifestKey(reordered)).not.toBe(railManifestKey(original))
    expect(railManifestKey(newReason)).not.toBe(railManifestKey(original))
  })

  it('adopts the first result but freezes an order that has already been presented', () => {
    const first = rails(game('first'))
    const enriched = rails(game('new-top'), game('first'))

    expect(adoptFirstRails([], first, false)).toEqual(snapshotRails(first))
    expect(adoptFirstRails(first, enriched, true)).toBe(first)
  })

  it('marks the target and franchise siblings without moving their slots', () => {
    const target = game('target', 'Series')
    const sibling = game('sibling', 'Series')
    const unrelated = game('unrelated', 'Other')
    const manifest = rails(target, sibling, unrelated)
    const outcomes = markRecommendationOutcome({}, manifest, target, 'Added to Want to play', true)

    expect(Object.keys(outcomes)).toEqual(['target', 'sibling'])
    expect(outcomes.target).toMatchObject({ kind: 'action', label: 'Added to Want to play' })
    expect(outcomes.sibling).toMatchObject({ kind: 'franchise', causedBy: 'target' })
    expect(recommendationIds(manifest)).toEqual(new Set(['target', 'sibling', 'unrelated']))
    expect(clearRecommendationOutcome(outcomes, 'target')).toEqual({})
  })

  it('does not suppress a franchise for dismissal-only feedback', () => {
    const target = game('target', 'Series')
    const sibling = game('sibling', 'Series')
    const outcomes = markRecommendationOutcome({}, rails(target, sibling), target, 'Dismissed', false)

    expect(Object.keys(outcomes)).toEqual(['target'])
  })
})
