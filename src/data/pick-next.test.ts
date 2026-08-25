import { describe, expect, it } from 'vitest'
import type { AnswerRecord, Game, GameStatus, Recommendation, Sentiment } from '../types'
import { buildPickerQueues } from './pick-next'

function game(id: string, rating = 80): Game {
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
    rating,
    ratingCount: 100,
    follows: 100,
    popularity: 50,
  }
}

function record(gameId: string, status: GameStatus, at: number): AnswerRecord {
  return { gameId, status, previousStatus: 'unresolved', at }
}

function queues({
  games,
  statuses,
  sentiments = {},
  history = [],
  recommendations = [],
}: {
  games: Game[]
  statuses: Record<string, GameStatus>
  sentiments?: Record<string, Sentiment>
  history?: AnswerRecord[]
  recommendations?: Recommendation[]
}) {
  return buildPickerQueues({
    pool: Object.fromEntries(games.map((item) => [item.id, item])),
    statuses,
    sentiments,
    history,
    recommendations,
  })
}

describe('buildPickerQueues', () => {
  it('uses lifecycle sources plus unresolved and Not played yet recommendations', () => {
    const games = [
      game('playing'),
      game('paused'),
      game('wanted'),
      game('completed'),
      game('recommended'),
      game('not-played-rec'),
      game('resolved-rec'),
    ]
    const statuses: Record<string, GameStatus> = {
      playing: 'playing',
      paused: 'paused',
      wanted: 'want_to_play',
      completed: 'completed',
      'not-played-rec': 'not_played',
      'resolved-rec': 'not_interested',
      orphan: 'playing',
    }
    const recommendations: Recommendation[] = [
      { game: games[4], score: 10, reasons: ['Fits your taste'] },
      { game: games[5], score: 9, reasons: ['Worth another look'] },
      { game: games[6], score: 8, reasons: ['Should be excluded'] },
    ]

    const result = queues({ games, statuses, recommendations })

    expect(result.playing.map((item) => item.game.id)).toEqual(['playing'])
    expect(result.paused.map((item) => item.game.id)).toEqual(['paused'])
    expect(result.want_to_play.map((item) => item.game.id)).toEqual(['wanted'])
    expect(result.recommended.map((item) => item.game.id)).toEqual([
      'recommended',
      'not-played-rec',
    ])
    expect(result.anything.map((item) => item.game.id)).toEqual([
      'playing',
      'paused',
      'wanted',
      'recommended',
      'not-played-rec',
    ])
  })

  it('interleaves independently ranked source queues', () => {
    const games = [
      game('playing-1'),
      game('playing-2'),
      game('paused-1'),
      game('paused-2'),
      game('wanted-1'),
      game('wanted-2'),
      game('rec-1'),
      game('rec-2'),
    ]
    const statuses: Record<string, GameStatus> = {
      'playing-1': 'playing',
      'playing-2': 'playing',
      'paused-1': 'paused',
      'paused-2': 'paused',
      'wanted-1': 'want_to_play',
      'wanted-2': 'want_to_play',
    }
    const history = [
      record('playing-2', 'playing', 1),
      record('playing-1', 'playing', 2),
      record('paused-2', 'paused', 3),
      record('paused-1', 'paused', 4),
      record('wanted-2', 'want_to_play', 5),
      record('wanted-1', 'want_to_play', 6),
    ]
    const recommendations: Recommendation[] = [
      { game: games[6], score: 10, reasons: ['First'] },
      { game: games[7], score: 9, reasons: ['Second'] },
    ]

    const result = queues({ games, statuses, history, recommendations })

    expect(result.anything.map((item) => item.game.id)).toEqual([
      'playing-1',
      'paused-1',
      'wanted-1',
      'rec-1',
      'playing-2',
      'paused-2',
      'wanted-2',
      'rec-2',
    ])
  })

  it('ranks active games by sentiment before recency and quality', () => {
    const games = [game('liked-old', 60), game('neutral-new', 99), game('mixed', 100), game('disliked', 100)]
    const statuses = Object.fromEntries(games.map((item) => [item.id, 'playing' as const]))
    const sentiments: Record<string, Sentiment> = {
      'liked-old': 'liked',
      mixed: 'mixed',
      disliked: 'disliked',
    }
    const history = games.map((item, index) => record(item.id, 'playing', index))

    const result = queues({ games, statuses, sentiments, history })

    expect(result.playing.map((item) => item.game.id)).toEqual([
      'liked-old',
      'neutral-new',
      'mixed',
      'disliked',
    ])
  })

  it('ranks saved games by latest history, then rating and stable id', () => {
    const games = [game('older', 100), game('newer', 50), game('a', 90), game('b', 90)]
    const statuses = Object.fromEntries(games.map((item) => [item.id, 'want_to_play' as const]))
    const history = [record('older', 'want_to_play', 100), record('newer', 'want_to_play', 1)]

    const result = queues({ games, statuses, history })

    expect(result.want_to_play.map((item) => item.game.id)).toEqual(['newer', 'older', 'a', 'b'])
  })

  it('keeps recommendation order and explanation intact', () => {
    const games = [game('first'), game('second')]
    const recommendations: Recommendation[] = [
      { game: games[1], score: 99, reasons: ['Because you like horror'] },
      { game: games[0], score: 80, reasons: ['Very highly rated'] },
    ]

    const result = queues({ games, statuses: {}, recommendations })

    expect(result.recommended.map((item) => item.game.id)).toEqual(['second', 'first'])
    expect(result.recommended[0].reason).toBe('Because you like horror')
    expect(buildPickerQueues({
      pool: Object.fromEntries(games.map((item) => [item.id, item])),
      statuses: {},
      sentiments: {},
      history: [],
      recommendations,
    })).toEqual(result)
  })
})
