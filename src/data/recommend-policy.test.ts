import { describe, expect, it } from 'vitest'
import type { GameStatus } from '../types'
import {
  isRecommendationEligibleStatus,
  suppressesRecommendationSiblings,
} from './recommend-policy'

describe('recommendation status policy', () => {
  it('treats unresolved and Not played yet as eligible', () => {
    expect(isRecommendationEligibleStatus(undefined)).toBe(true)
    expect(isRecommendationEligibleStatus('unresolved')).toBe(true)
    expect(isRecommendationEligibleStatus('not_played')).toBe(true)
  })

  it('keeps every intentional or possibly-played status out of recommendations', () => {
    const excluded: GameStatus[] = [
      'played',
      'want_to_play',
      'playing',
      'paused',
      'dropped',
      'completed',
      'not_interested',
      'unsure',
    ]

    for (const status of excluded) {
      expect(isRecommendationEligibleStatus(status)).toBe(false)
      expect(suppressesRecommendationSiblings(status)).toBe(true)
    }
  })

  it('does not let neutral statuses suppress franchise siblings', () => {
    expect(suppressesRecommendationSiblings(undefined)).toBe(false)
    expect(suppressesRecommendationSiblings('unresolved')).toBe(false)
    expect(suppressesRecommendationSiblings('not_played')).toBe(false)
  })
})
