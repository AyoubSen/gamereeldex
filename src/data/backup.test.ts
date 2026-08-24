import { describe, expect, it } from 'vitest'
import { NEUTRAL_VIEWER, type Game, type Viewer } from '../types'
import { emptyState, migrate } from '../store/migrate'
import { SCHEMA_VERSION } from '../store/types'
import { BACKUP_VERSION, applyBackup, buildBackup, validateBackup, type Backup } from './backup'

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
    sentiments: { 'igdb:1': 'loved' as const },
    history: [
      {
        gameId: 'igdb:1',
        status: 'played' as const,
        previousStatus: 'unresolved' as const,
        sentiment: 'loved' as const,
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
    const backup = validBackup()
    expect(BACKUP_VERSION).toBe(3)
    expect(backup.sentiments).toEqual({ 'igdb:1': 'loved' })
    expect(validateBackup(backup).ok).toBe(true)
  })

  it.each([
    ['an empty status id', (backup: Backup) => (backup.statuses = { '': 'played' })],
    ['an invalid status', (backup: Backup) => (backup.statuses = { 'igdb:1': 'finished' as never })],
    ['an invalid sentiment', (backup: Backup) => (backup.sentiments = { 'igdb:1': 'fine' as never })],
    [
      'a sentiment attached to an unplayed game',
      (backup: Backup) => (backup.statuses['igdb:1'] = 'not_played'),
    ],
    [
      'an invalid previous status',
      (backup: Backup) => (backup.history[0].previousStatus = 'finished' as never),
    ],
    [
      'an invalid history sentiment',
      (backup: Backup) => (backup.history[0].previousSentiment = 'fine' as never),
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

  it.each([1, 2])('loads a version %i backup and translates backlog deeply', (version) => {
    const {
      sentiments: _sentiments,
      dismissedRecommendationIds,
      ...legacy
    } = validBackup()
    const result = validateBackup({
      ...legacy,
      version,
      statuses: { 'igdb:1': 'backlog' },
      history: [{
        gameId: 'igdb:1',
        status: 'backlog',
        previousStatus: 'backlog',
        at: 1,
      }],
      ...(version === 2 ? { dismissedRecommendationIds } : {}),
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.backup.statuses).toEqual({ 'igdb:1': 'want_to_play' })
    expect(result.backup.sentiments).toEqual({})
    expect(result.backup.history[0]).toMatchObject({
      status: 'want_to_play',
      previousStatus: 'want_to_play',
    })
    if (version === 1) expect(result.backup.dismissedRecommendationIds).toEqual([])
  })

  it('requires sentiments in backup v3', () => {
    const { sentiments: _sentiments, ...withoutSentiments } = validBackup()
    expect(validateBackup(withoutSentiments).ok).toBe(false)
  })
})

describe('applyBackup', () => {
  it('merges with current answers winning, dismissal union, and current calibration', () => {
    const currentViewer = { ...calibratedViewer, birthYear: 1980 }
    const outcome = applyBackup(
      validBackup(),
      {
        statuses: { 'igdb:1': 'not_played', 'igdb:2': 'played' },
        sentiments: { 'igdb:2': 'liked' },
        history: [],
        dismissedRecommendationIds: ['igdb:8'],
        calibratedViewer: currentViewer,
      },
      'merge',
    )

    expect(outcome.statuses).toEqual({ 'igdb:1': 'not_played', 'igdb:2': 'played' })
    expect(outcome.sentiments).toEqual({ 'igdb:2': 'liked' })
    expect(outcome.history).toEqual([])
    expect(outcome.dismissedRecommendationIds).toEqual(['igdb:8', 'igdb:9'])
    expect(outcome.calibratedViewer).toEqual(currentViewer)
  })

  it('adopts imported calibration on merge when the current viewer is uncalibrated', () => {
    const outcome = applyBackup(
      validBackup(),
      {
        statuses: {},
        sentiments: {},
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
        sentiments: {},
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
  it('defaults old schemas and coerces dismissal ids', async () => {
    const old = emptyState()
    const { dismissedRecommendationIds: _dismissed, ...withoutDismissals } = old
    const defaulted = await migrate({ ...withoutDismissals, version: 2 })
    expect(defaulted.ok && defaulted.state.dismissedRecommendationIds).toEqual([])

    const coerced = await migrate({
      ...old,
      version: 2,
      dismissedRecommendationIds: ['igdb:9', '', 'igdb:9', 42],
    })
    expect(SCHEMA_VERSION).toBe(4)
    expect(coerced.ok && coerced.state.dismissedRecommendationIds).toEqual(['igdb:9'])
  })

  it('migrates schema v3 backlog in statuses and both history fields', async () => {
    const result = await migrate({
      ...emptyState(),
      version: 3,
      statuses: { a: 'backlog', b: 'played', bad: 'finished' },
      sentiments: undefined,
      history: [
        { gameId: 'a', status: 'backlog', previousStatus: 'backlog', at: 1 },
        { gameId: 'bad', status: 'finished', previousStatus: 'played', at: 2 },
      ],
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.version).toBe(4)
    expect(result.state.statuses).toEqual({ a: 'want_to_play', b: 'played' })
    expect(result.state.sentiments).toEqual({})
    expect(result.state.history).toEqual([
      { gameId: 'a', status: 'want_to_play', previousStatus: 'want_to_play', at: 1 },
    ])
  })

  it('coerces invalid schema v4 sentiment data without losing valid answers', async () => {
    const result = await migrate({
      ...emptyState(),
      statuses: { a: 'completed' },
      sentiments: { a: 'liked', b: 'fine', c: null },
      history: [{
        gameId: 'a',
        status: 'completed',
        previousStatus: 'playing',
        sentiment: 'loved',
        previousSentiment: 'fine',
        at: 1,
      }],
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.state.sentiments).toEqual({ a: 'liked' })
    expect(result.state.history).toEqual([{
      gameId: 'a',
      status: 'completed',
      previousStatus: 'playing',
      sentiment: 'loved',
      at: 1,
    }])
  })
})
