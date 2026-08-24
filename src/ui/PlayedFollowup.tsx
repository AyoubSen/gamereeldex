import { useEffect, useRef, useState } from 'react'
import type { Game, GameStatus, Sentiment } from '../types'
import { Button, Dialog } from './primitives'
import { SENTIMENT_META, STATUS_META } from './theme'

const PROGRESS: GameStatus[] = ['playing', 'played', 'paused', 'dropped', 'completed']
const SENTIMENTS: Sentiment[] = ['loved', 'liked', 'mixed', 'disliked']

export function PlayedFollowup({
  game,
  open,
  onCancel,
  onComplete,
}: {
  game: Game | null
  open: boolean
  onCancel: () => void
  onComplete: (status: GameStatus, sentiment?: Sentiment) => void
}) {
  const [progress, setProgress] = useState<GameStatus | null>(null)
  const firstChoice = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (open) setProgress(null)
  }, [open, game?.id])

  useEffect(() => {
    if (open) firstChoice.current?.focus()
  }, [open, progress])

  if (!game) return null

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={progress ? 'How was it?' : 'How far did you get?'}
      footer={
        progress ? (
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" onClick={() => setProgress(null)}>
              Back
            </Button>
            <Button variant="ghost" onClick={() => onComplete(progress)}>
              Skip for now
            </Button>
          </div>
        ) : (
          <Button variant="ghost" onClick={onCancel} fullWidth>
            Cancel
          </Button>
        )
      }
    >
      <div className="space-y-5">
        <div>
          <p className="text-sm font-semibold text-ink-100">{game.name}</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-400">
            {progress
              ? 'Optional. This helps recommendations without changing your progress.'
              : 'Choose the state that best describes where the game stands now.'}
          </p>
        </div>

        {!progress ? (
          <div className="grid grid-cols-2 gap-2">
            {PROGRESS.map((status) => {
              const meta = STATUS_META[status as Exclude<GameStatus, 'unresolved'>]
              return (
                <button
                  key={status}
                  ref={status === PROGRESS[0] ? firstChoice : undefined}
                  type="button"
                  onClick={() => setProgress(status)}
                  className="clip-btn flex min-h-20 flex-col justify-center border px-3 py-3 text-left transition-colors last:col-span-2"
                  style={{
                    color: meta.color,
                    borderColor: `color-mix(in srgb, ${meta.color} 42%, transparent)`,
                    background: `color-mix(in srgb, ${meta.color} 8%, transparent)`,
                  }}
                >
                  <span className="text-sm font-bold">{meta.label}</span>
                  <span className="mt-1 text-[11px] leading-snug text-ink-300">{meta.description}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {SENTIMENTS.map((sentiment) => {
              const meta = SENTIMENT_META[sentiment]
              return (
                <button
                  key={sentiment}
                  ref={sentiment === SENTIMENTS[0] ? firstChoice : undefined}
                  type="button"
                  onClick={() => onComplete(progress, sentiment)}
                  className="clip-btn min-h-14 border px-3 text-sm font-bold transition-colors"
                  style={{
                    color: meta.color,
                    borderColor: `color-mix(in srgb, ${meta.color} 42%, transparent)`,
                    background: `color-mix(in srgb, ${meta.color} 8%, transparent)`,
                  }}
                >
                  {meta.label}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </Dialog>
  )
}
