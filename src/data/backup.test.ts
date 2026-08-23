import { describe, expect, it } from 'vitest'
import { NEUTRAL_VIEWER, type Game, type Viewer } from '../types'
import { emptyState, migrate } from '../store/migrate'
import { SCHEMA_VERSION } from '../store/types'
import { applyBackup, buildBackup, validateBackup, type Backup } from './backup'

function game(over: Partial<Game> = {}): Game {
  return {
    id: 'igdb:1',
    source: 'igdb',
    externalId: 1,
    name: 'Valid Game',
    year: 2005,
    genres: ['Adventure'],
    themes: ['Fantasy'],
    platforms: ['playstation'],
    platformLabels: ['PS2'],
    summary: '',
    coverImageId: 'co1',
    rating: 85,
    ratingCount: 100,
    follows: 100,
    popularity: 70,
    ...over,
  }
}

const calibratedViewer: Viewer = {
  birthYear: 1990,
  platforms: ['playstation'],
  depth: 0.4,
  confidence: 0.8,
  calibrated: true,
}

function validBackup(): Backup {
  const state = {
    ...emptyState(),
    statuses: { 'igdb:1': 'played' as const },
    history: [
      {
        gameId: 'igdb:1',
        status: 'played' as const,
        previousStatus: 'unresolved' as const,
        at: 1,
      },
    ],
    calibratedViewer,
    dismissedRecommendationIds: ['igdb:9'],
  }
  return buildBackup(state, { 'igdb:1': game() })
}

describe('validateBackup', () => {
  it('accepts a complete exported backup', () => {
    expect(validateBackup(validBackup()).ok).toBe(true)
  })

  it.each([
    ['an empty status id', (backup: Backup) => (backup.statuses = { '': 'played' })],
    ['an invalid status', (backup: Backup) => (backup.statuses = { 'igdb:1': 'finished' as never })],
    [
      'an invalid previous status',
      (backup: Backup) => (backup.history[0].previousStatus = 'finished' as never),
    ],
    [
      'an unknown viewer platform',
      (backup: Backup) => (backup.calibratedViewer.platforms = ['dreamcast' as never]),
    ],
    ['an out-of-range viewer depth', (backup: Backup) => (backup.calibratedViewer.depth = 1.1)],
    ['a malformed game record', (backup: Backup) => (backup.games[0].genres = [3 as never])],
  ])('rejects %s', (_label, mutate) => {
    const backup = structuredClone(validBackup())
    mutate(backup)
    expect(validateBackup(backup).ok).toBe(false)
  })

  it('loads a version 1 backup with no dismissal field', () => {
    const { dismissedRecommendationIds: _dismissed, ...legacy } = validBackup()
    const result = validateBackup({ ...legacy, version: 1 })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.backup.dismissedRecommendationIds).toEqual([])
  })
})

describe('applyBackup', () => {
  it('merges with current answers winning, dismissal union, and current calibration', () => {
    const currentViewer = { ...calibratedViewer, birthYear: 1980 }
    const outcome = applyBackup(
      validBackup(),
      {
        statuses: { 'igdb:1': 'not_played', 'igdb:2': 'played' },
        history: [],
        dismissedRecommendationIds: ['igdb:8'],
        calibratedViewer: currentViewer,
      },
      'merge',
    )

    expect(outcome.statuses).toEqual({ 'igdb:1': 'not_played', 'igdb:2': 'played' })
    expect(outcome.dismissedRecommendationIds).toEqual(['igdb:8', 'igdb:9'])
    expect(outcome.calibratedViewer).toEqual(currentViewer)
  })

  it('adopts imported calibration on merge when the current viewer is uncalibrated', () => {
    const outcome = applyBackup(
      validBackup(),
      {
        statuses: {},
        history: [],
        dismissedRecommendationIds: [],
        calibratedViewer: { ...NEUTRAL_VIEWER },
      },
      'merge',
    )
    expect(outcome.calibratedViewer).toEqual(calibratedViewer)
  })

  it('adopts imported calibration after onboarding was skipped', () => {
    const outcome = applyBackup(
      validBackup(),
      {
        statuses: {},
        history: [],
        dismissedRecommendationIds: [],
        calibratedViewer: { ...NEUTRAL_VIEWER, calibrated: true },
      },
      'merge',
    )
    expect(outcome.calibratedViewer).toEqual(calibratedViewer)
  })
})

describe('persisted state migration', () => {
  it('defaults old schemas and coerces dismissal ids in schema 3', async () => {
    const old = emptyState()
    const { dismissedRecommendationIds: _dismissed, ...withoutDismissals } = old
    const defaulted = await migrate({ ...withoutDismissals, version: 2 })
    expect(defaulted.ok && defaulted.state.dismissedRecommendationIds).toEqual([])

    const coerced = await migrate({
      ...old,
      version: 2,
      dismissedRecommendationIds: ['igdb:9', '', 'igdb:9', 42],
    })
    expect(SCHEMA_VERSION).toBe(3)
    expect(coerced.ok && coerced.state.dismissedRecommendationIds).toEqual(['igdb:9'])
  })
})
