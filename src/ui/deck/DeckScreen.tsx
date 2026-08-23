import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameStatus } from '../../types'
import { useStore } from '../../store/store'
import { Banner, Button, EmptyState, Spinner, cx } from '../primitives'
import { STATUS_META } from '../theme'
import { DeckCard } from './DeckCard'
import { GameDetails } from '../GameDetails'

/**
 * The deck.
 *
 * Only three cards are ever in the DOM. The stack reads as depth from the two
 * behind the live one, and rendering the rest costs layout and image decoding
 * for something nobody can see.
 */

const VISIBLE = 3

/** Answers in the order a thumb reaches them, left to right. */
const ACTIONS: Exclude<GameStatus, 'unresolved'>[] = ['not_played', 'unsure', 'backlog', 'played']

export function DeckScreen() {
  const { deck, pool, answer, undo, history, loadingDeck, error, dismissError, prefs } = useStore()
  const [narration, setNarration] = useState('')
  const [detailsOpen, setDetailsOpen] = useState(false)

  const current = deck[0]

  /**
   * Guards against a card being answered twice.
   *
   * Both the gesture and the keyboard can fire before React has re-rendered
   * with the card removed, which double-answers and corrupts the undo history.
   * Cleared on id change specifically so undo can re-answer the same card.
   */
  const committed = useRef(new Set<string>())

  const resolve = useCallback(
    (gameId: string, status: GameStatus) => {
      if (!current || gameId !== current.id || committed.current.has(gameId)) return
      committed.current.add(gameId)
      const label = status === 'unresolved' ? 'Returned to deck' : STATUS_META[status].label
      setNarration(`${current.name}: ${label}`)
      answer(gameId, status)
    },
    [current, answer],
  )

  const undoLast = useCallback(() => {
    const restored = history[history.length - 1]
    if (restored) committed.current.delete(restored.gameId)
    undo()
    if (restored) setNarration(`Restored ${pool[restored.gameId]?.name ?? 'previous game'}`)
  }, [history, pool, undo])

  /* Keyboard parity with every gesture, plus the one there is no gesture for. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === 'z') {
          e.preventDefault()
          undoLast()
        }
        return
      }
      const target = e.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (target instanceof Element && target.closest('[role="dialog"]')) return

      switch (e.key) {
        case 'ArrowRight':
          e.preventDefault()
          if (current) resolve(current.id, 'played')
          break
        case 'ArrowLeft':
          e.preventDefault()
          if (current) resolve(current.id, 'not_played')
          break
        case 'ArrowUp':
          e.preventDefault()
          if (current) resolve(current.id, 'backlog')
          break
        case 'ArrowDown':
        case 's':
        case 'S':
          e.preventDefault()
          if (current) resolve(current.id, 'unsure')
          break
        case 'z':
        case 'Z':
          e.preventDefault()
          undoLast()
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [resolve, undoLast, current])

  const visible = deck.slice(0, VISIBLE)

  return (
    <div className="deck-shell mx-auto flex w-full max-w-md flex-col px-4 pt-3 pb-nav">
      <h1 className="sr-only">Game deck</h1>
      {error && (
        <div className="mb-3">
          <Banner tone="error" onDismiss={dismissError}>
            {error}
          </Banner>
        </div>
      )}

      <div className="deck-stack relative">
        {visible.length > 0 ? (
          visible.map((game, i) => (
            <DeckCard
              key={game.id}
              game={game}
              index={i}
              onAnswer={resolve}
              reduceMotion={prefs.reduceMotion}
            />
          ))
        ) : loadingDeck ? (
          <div className="flex h-full items-center justify-center">
            <Spinner label="Finding more games" />
          </div>
        ) : (
          <div className="flex h-full items-center">
            <EmptyState
              title="That is everything for now"
              body="You have answered everything currently available. Check your library, or come back when the catalogue has more to explore."
            />
          </div>
        )}
      </div>

      {/* Narration for the deck, which is otherwise a purely visual surface. */}
      <p aria-live="polite" className="sr-only">
        {narration}
      </p>

      <div className="mt-5 flex items-center justify-center gap-3">
        {ACTIONS.map((status) => {
          const meta = STATUS_META[status]
          return (
            <button
              key={status}
              type="button"
              disabled={!current}
              onClick={() => current && resolve(current.id, status)}
              aria-label={meta.verb}
              title={`${meta.verb} (${status === 'unsure' ? 'Down / S' : meta.key})`}
              className={cx(
                'clip-btn flex h-14 flex-1 flex-col items-center justify-center gap-0.5 border text-xs font-bold transition-colors',
                'disabled:pointer-events-none disabled:opacity-30',
              )}
              style={{
                color: meta.color,
                borderColor: `color-mix(in srgb, ${meta.color} 40%, transparent)`,
                background: `color-mix(in srgb, ${meta.color} 8%, transparent)`,
              }}
            >
              <span aria-hidden="true" className="text-base leading-none">
                {meta.key}
              </span>
              {meta.short}
            </button>
          )
        })}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-ink-400">
        <span className="font-mono">{deck.length} in the queue</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="md" onClick={() => setDetailsOpen(true)} disabled={!current}>
            Details
          </Button>
          <Button
            variant="ghost"
            size="md"
            onClick={undoLast}
            disabled={!history.length}
          >
            Undo
          </Button>
        </div>
      </div>

      <GameDetails
        game={current ?? null}
        status={current ? 'unresolved' : undefined}
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        onAnswer={resolve}
      />
    </div>
  )
}
