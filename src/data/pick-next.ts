import type { AnswerRecord, Game, GameStatus, Recommendation, Sentiment } from '../types'
import { isRecommendationEligibleStatus } from './recommend-policy'

export type PickerSource = 'playing' | 'paused' | 'want_to_play' | 'recommended'
export type PickerFilter = 'anything' | PickerSource

export interface PickerCandidate {
  game: Game
  source: PickerSource
  reason: string
}

export type PickerQueues = Record<PickerFilter, PickerCandidate[]>

interface PickNextOptions {
  pool: Record<string, Game>
  statuses: Record<string, GameStatus>
  sentiments: Record<string, Sentiment>
  history: AnswerRecord[]
  recommendations: Recommendation[]
}

const SOURCE_ORDER: PickerSource[] = ['playing', 'paused', 'want_to_play', 'recommended']

const SENTIMENT_PRIORITY: Record<Sentiment, number> = {
  loved: 5,
  liked: 4,
  mixed: 2,
  disliked: 1,
}

/**
 * Builds the next-game queues from data already on the device.
 *
 * Sources are ranked independently because recommendation scores and lifecycle
 * intent are not comparable. The combined queue interleaves those ranked lists
 * so a long Playing list cannot hide every saved or recommended game.
 */
export function buildPickerQueues({
  pool,
  statuses,
  sentiments,
  history,
  recommendations,
}: PickNextOptions): PickerQueues {
  const recent = new Map<string, number>()
  for (let index = 0; index < history.length; index++) {
    recent.set(history[index].gameId, index)
  }

  const lifecycle = (source: Exclude<PickerSource, 'recommended'>): PickerCandidate[] =>
    Object.entries(statuses)
      .filter(([, status]) => status === source)
      .map(([id]) => pool[id])
      .filter((game): game is Game => Boolean(game))
      .sort((a, b) => {
        if (source !== 'want_to_play') {
          const sentiment =
            (sentiments[b.id] ? SENTIMENT_PRIORITY[sentiments[b.id]] : 3) -
            (sentiments[a.id] ? SENTIMENT_PRIORITY[sentiments[a.id]] : 3)
          if (sentiment) return sentiment
        }
        return (
          (recent.get(b.id) ?? -1) - (recent.get(a.id) ?? -1) ||
          b.rating - a.rating ||
          a.id.localeCompare(b.id)
        )
      })
      .map((game) => ({
        game,
        source,
        reason: lifecycleReason(source, sentiments[game.id]),
      }))

  const playing = lifecycle('playing')
  const paused = lifecycle('paused')
  const wantToPlay = lifecycle('want_to_play')
  const recommended = recommendations
    .filter((rec) => isRecommendationEligibleStatus(statuses[rec.game.id]))
    .map((rec) => ({
      game: pool[rec.game.id] ?? rec.game,
      source: 'recommended' as const,
      reason: rec.reasons[0] ?? 'Recommended from what you have played.',
    }))

  const bySource: Record<PickerSource, PickerCandidate[]> = {
    playing,
    paused,
    want_to_play: wantToPlay,
    recommended,
  }
  const anything: PickerCandidate[] = []
  const longest = Math.max(...SOURCE_ORDER.map((source) => bySource[source].length), 0)

  for (let index = 0; index < longest; index++) {
    for (const source of SOURCE_ORDER) {
      const candidate = bySource[source][index]
      if (candidate) anything.push(candidate)
    }
  }

  return { anything, ...bySource }
}

function lifecycleReason(
  source: Exclude<PickerSource, 'recommended'>,
  sentiment?: Sentiment,
): string {
  const feeling =
    sentiment === 'loved'
      ? 'You loved it.'
      : sentiment === 'liked'
        ? 'You liked it.'
        : sentiment === 'mixed'
          ? 'You felt mixed about it.'
          : sentiment === 'disliked'
            ? 'It is still in your active list.'
            : ''

  if (source === 'playing') return feeling || 'Keep your momentum going.'
  if (source === 'paused') return feeling || 'You planned to return to this.'
  return 'You saved this to play later.'
}
