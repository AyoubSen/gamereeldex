import { useMemo, useState } from 'react'
import type { AnswerRecord, Game, GameStatus, Recommendation, Sentiment } from '../types'
import {
  buildPickerQueues,
  type PickerCandidate,
  type PickerFilter,
  type PickerQueues,
  type PickerSource,
} from '../data/pick-next'
import { Button, Chip, Dialog, Panel, SentimentChip, StatusChip } from './primitives'
import { Cover } from './Cover'
import { yearLabel } from './theme'

const FILTERS: { key: PickerFilter; label: string }[] = [
  { key: 'anything', label: 'Anything' },
  { key: 'playing', label: 'Playing' },
  { key: 'paused', label: 'Paused' },
  { key: 'want_to_play', label: 'Want to play' },
  { key: 'recommended', label: 'Recommended' },
]

export function NextGamePicker({
  pool,
  statuses,
  sentiments,
  history,
  recommendations,
  onPlay,
  onOpenDetails,
}: {
  pool: Record<string, Game>
  statuses: Record<string, GameStatus>
  sentiments: Record<string, Sentiment>
  history: AnswerRecord[]
  recommendations: Recommendation[]
  onPlay: (game: Game) => void
  onOpenDetails: (game: Game) => void
}) {
  const queues = useMemo(
    () => buildPickerQueues({ pool, statuses, sentiments, history, recommendations }),
    [pool, statuses, sentiments, history, recommendations],
  )
  const [snapshot, setSnapshot] = useState<PickerQueues | null>(null)
  const [filter, setFilter] = useState<PickerFilter>('anything')
  const [index, setIndex] = useState(0)
  const open = snapshot !== null
  const activeQueues = snapshot ?? queues
  const candidates = activeQueues[filter]
  const candidate = candidates[index]

  const close = () => setSnapshot(null)
  const launch = () => {
    setFilter('anything')
    setIndex(0)
    setSnapshot(queues)
  }
  const chooseFilter = (next: PickerFilter) => {
    setFilter(next)
    setIndex(0)
  }

  const sourceCounts = FILTERS.filter(
    ({ key }) => key !== 'anything' && queues[key].length > 0,
  )

  return (
    <>
      <Panel className="relative mb-8 overflow-hidden border-accent-700/70 bg-ink-900">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 right-0 h-48 w-48 rotate-45 border border-accent-700/30 bg-accent-700/5"
        />
        <div className="relative max-w-2xl">
          <p className="mb-2 font-mono text-[11px] tracking-[0.18em] text-accent-500 uppercase">
            Decision stack
          </p>
          <h2 className="text-xl font-black tracking-tight sm:text-2xl">Pick my next game</h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-300">
            One choice from what you are playing, paused, saved, and what fits your taste.
          </p>

          <div
            className="no-scrollbar mt-4 flex h-9 gap-2 overflow-x-auto"
            aria-label="Available picker sources"
          >
            {sourceCounts.map(({ key, label }) => (
              <Chip key={key} tone="muted">
                {queues[key].length} {label.toLowerCase()}
              </Chip>
            ))}
          </div>

          <div className="mt-5">
            <Button variant="primary" onClick={launch} disabled={queues.anything.length === 0}>
              Choose for me
            </Button>
          </div>

          <p
            className={`mt-3 min-h-10 text-xs leading-relaxed text-ink-400 ${
              queues.anything.length > 0 ? 'invisible' : ''
            }`}
          >
            Mark games as Want to play, Playing, or Paused to build your choices.
            Recommendations join once Checkpoint knows enough about your taste.
          </p>
        </div>
      </Panel>

      <Dialog
        open={open}
        onClose={close}
        title="Pick my next game"
        footer={
          candidate ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="secondary"
                onClick={() => setIndex((current) => current + 1)}
                disabled={index >= candidates.length - 1}
              >
                Another pick
              </Button>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    close()
                    onOpenDetails(candidate.game)
                  }}
                >
                  Details
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    onPlay(candidate.game)
                    close()
                  }}
                >
                  {playLabel(candidate.source)}
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        <div className="-mx-1 mb-5 flex gap-2 overflow-x-auto px-1 pb-1">
          {FILTERS.filter(({ key }) => key === 'anything' || activeQueues[key].length > 0).map(
            ({ key, label }) => (
              <Chip key={key} selected={filter === key} onClick={() => chooseFilter(key)}>
                {label}
              </Chip>
            ),
          )}
        </div>

        {candidate && (
          <div
            key={candidate.game.id}
            aria-live="polite"
            className="picker-candidate grid gap-5 sm:grid-cols-[11rem_1fr] sm:items-center"
          >
            <div className="clip-card-sm relative mx-auto aspect-[3/4] w-full max-w-48 overflow-hidden border border-ink-700 bg-ink-950">
              <Cover game={candidate.game} priority className="absolute inset-0 h-full w-full" sizes="192px" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <SourceChip candidate={candidate} />
                {candidate.source === 'recommended' &&
                  statuses[candidate.game.id] === 'not_played' && (
                    <StatusChip status="not_played" />
                  )}
                <SentimentChip sentiment={sentiments[candidate.game.id]} />
              </div>
              <h3 className="mt-3 text-2xl leading-tight font-black tracking-tight">
                {candidate.game.name}
              </h3>
              <p className="mt-1 font-mono text-xs text-ink-400">{yearLabel(candidate.game)}</p>
              <p className="mt-4 border-l-2 border-accent-700 pl-3 text-sm leading-relaxed text-ink-200">
                {candidate.reason}
              </p>
              <p className="mt-4 font-mono text-[11px] text-ink-500">
                Pick {index + 1} of {candidates.length}
              </p>
            </div>
          </div>
        )}
      </Dialog>
    </>
  )
}

function SourceChip({ candidate }: { candidate: PickerCandidate }) {
  if (candidate.source !== 'recommended') return <StatusChip status={candidate.source} />
  return (
    <span className="clip-btn inline-flex h-6 items-center border border-accent-700 bg-accent-700/15 px-2.5 text-xs font-semibold text-accent-400">
      Recommended
    </span>
  )
}

function playLabel(source: PickerSource): string {
  if (source === 'playing') return 'Keep playing'
  if (source === 'paused') return 'Resume this'
  return 'Start this'
}
