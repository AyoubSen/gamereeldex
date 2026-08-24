import type { Game, GameStatus, Sentiment } from '../types'
import { Cover } from './Cover'
import { Button, Chip, Dialog, SentimentChip, StatusChip } from './primitives'
import { SENTIMENT_META, STATUS_META, platformSummary, yearLabel } from './theme'

const PLAYED_STATUSES: Exclude<GameStatus, 'unresolved'>[] = [
  'playing',
  'played',
  'paused',
  'dropped',
  'completed',
]
const UNPLAYED_STATUSES: Exclude<GameStatus, 'unresolved'>[] = [
  'not_played',
  'want_to_play',
  'not_interested',
  'unsure',
]
const SENTIMENTS: Sentiment[] = ['loved', 'liked', 'mixed', 'disliked']

export function GameDetails({
  game,
  status = 'unresolved',
  sentiment,
  open,
  onClose,
  onAnswer,
  onDismiss,
  closeOnAnswer = false,
}: {
  game: Game | null
  status?: GameStatus
  sentiment?: Sentiment
  open: boolean
  onClose: () => void
  onAnswer: (gameId: string, status: GameStatus, sentiment?: Sentiment) => void
  onDismiss?: (gameId: string) => void
  closeOnAnswer?: boolean
}) {
  if (!game) return null

  const choose = (next: GameStatus, nextSentiment?: Sentiment) => {
    onAnswer(game.id, next, nextSentiment)
    if (closeOnAnswer) onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={game.name}
      footer={
        <div className="flex flex-wrap justify-between gap-2">
            {status !== 'unresolved' ? (
              <Button
                variant="ghost"
                onClick={() => {
                  choose('unresolved')
                  onClose()
                }}
              >
                Return to deck
              </Button>
            ) : (
              <span />
            )}
            {onDismiss && (
              <Button
                variant="ghost"
                onClick={() => {
                  onDismiss(game.id)
                  onClose()
                }}
              >
                Dismiss suggestion
              </Button>
            )}
            <Button onClick={onClose}>Done</Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="clip-card-sm relative mx-auto aspect-[3/4] w-full max-w-64 overflow-hidden border border-ink-700 bg-ink-950">
          <Cover game={game} priority className="absolute inset-0 h-full w-full" sizes="256px" />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Chip>{yearLabel(game)}</Chip>
          {status !== 'unresolved' && <StatusChip status={status} />}
          <SentimentChip sentiment={sentiment} />
          {game.rating > 0 && <Chip tone="muted">{Math.round(game.rating)}/100</Chip>}
        </div>

        <StatusEditor
          status={status}
          sentiment={sentiment}
          onChoose={(next) =>
            choose(next, supportsSentiment(next) ? sentiment : undefined)
          }
          onSentiment={(next) => choose(status, sentiment === next ? undefined : next)}
        />

        {game.summary ? (
          <p className="text-sm leading-relaxed text-ink-200">{game.summary}</p>
        ) : (
          <p className="text-sm text-ink-400">No summary is available for this game.</p>
        )}

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {game.platformLabels.length > 0 && (
            <>
              <dt className="font-mono text-xs text-ink-400 uppercase">Platforms</dt>
              <dd>{platformSummary(game)}</dd>
            </>
          )}
          {game.developer && (
            <>
              <dt className="font-mono text-xs text-ink-400 uppercase">Developer</dt>
              <dd>{game.developer}</dd>
            </>
          )}
          {game.publisher && (
            <>
              <dt className="font-mono text-xs text-ink-400 uppercase">Publisher</dt>
              <dd>{game.publisher}</dd>
            </>
          )}
        </dl>

        {(game.themes.length > 0 || game.genres.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {[...game.themes, ...game.genres].slice(0, 8).map((tag) => (
              <Chip key={tag} tone="muted">
                {tag}
              </Chip>
            ))}
          </div>
        )}

        {game.slug && game.source === 'igdb' && (
          <a
            href={`https://www.igdb.com/games/${game.slug}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-500 underline underline-offset-4"
          >
            View on IGDB
          </a>
        )}
      </div>
    </Dialog>
  )
}

function StatusEditor({
  status,
  sentiment,
  onChoose,
  onSentiment,
}: {
  status: GameStatus
  sentiment?: Sentiment
  onChoose: (status: GameStatus) => void
  onSentiment: (sentiment: Sentiment) => void
}) {
  return (
    <div className="space-y-4 border-y border-ink-800 py-4">
      <StatusGroup label="Progress" statuses={PLAYED_STATUSES} selected={status} onChoose={onChoose} />
      <StatusGroup label="Not played / unsure" statuses={UNPLAYED_STATUSES} selected={status} onChoose={onChoose} />
      {supportsSentiment(status) && (
        <fieldset>
          <legend className="mb-2 font-mono text-[11px] tracking-wide text-ink-400 uppercase">Feeling</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {SENTIMENTS.map((next) => {
              const meta = SENTIMENT_META[next]
              return (
                <button
                  key={next}
                  type="button"
                  aria-pressed={sentiment === next}
                  onClick={() => onSentiment(next)}
                  className="clip-btn min-h-11 border px-2 text-xs font-bold transition-colors"
                  style={{
                    color: meta.color,
                    borderColor: `color-mix(in srgb, ${meta.color} ${sentiment === next ? 70 : 35}%, transparent)`,
                    background: `color-mix(in srgb, ${meta.color} ${sentiment === next ? 18 : 7}%, transparent)`,
                  }}
                >
                  {meta.label}
                </button>
              )
            })}
          </div>
        </fieldset>
      )}
    </div>
  )
}

function StatusGroup({
  label,
  statuses,
  selected,
  onChoose,
}: {
  label: string
  statuses: Exclude<GameStatus, 'unresolved'>[]
  selected: GameStatus
  onChoose: (status: GameStatus) => void
}) {
  return (
    <fieldset>
      <legend className="mb-2 font-mono text-[11px] tracking-wide text-ink-400 uppercase">{label}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {statuses.map((next) => {
          const meta = STATUS_META[next]
          return (
            <button
              key={next}
              type="button"
              aria-pressed={selected === next}
              onClick={() => onChoose(next)}
              className="clip-btn min-h-20 border px-3 py-2 text-left transition-colors"
              style={{
                color: meta.color,
                borderColor: `color-mix(in srgb, ${meta.color} ${selected === next ? 70 : 35}%, transparent)`,
                background: `color-mix(in srgb, ${meta.color} ${selected === next ? 18 : 7}%, transparent)`,
              }}
            >
              <span className="block text-xs font-bold">{meta.label}</span>
              <span className="mt-1 block text-[11px] leading-snug text-ink-300">{meta.description}</span>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

function supportsSentiment(status: GameStatus): boolean {
  return PLAYED_STATUSES.includes(status as Exclude<GameStatus, 'unresolved'>)
}
