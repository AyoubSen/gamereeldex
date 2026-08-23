import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameStatus } from '../../types'
import { useStore } from '../../store/store'
import { Banner, Button, EmptyState, Spinner, cx } from '../primitives'
import { STATUS_META } from '../theme'
import { DeckCard } from './DeckCard'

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
  const { deck, answer, undo, history, loadingDeck, error, dismissError, prefs, offline } = useStore()
  const [narration, setNarration] = useState('')

  const current = deck[0]

  /**
   * Guards against a card being answered twice.
   *
   * Both the gesture and the keyboard can fire before React has re-rendered
   * with the card removed, which double-answers and corrupts the undo history.
   * Cleared on id change specifically so undo can re-answer the same card.
   */
  const committed = useRef<string | null>(null)
  useEffect(() => {
    committed.current = null
  }, [current?.id])

  const resolve = useCallback(
    (status: GameStatus) => {
      if (!current || committed.current === current.id) return
      committed.current = current.id
      setNarration(`${current.name}: ${STATUS_META[status as Exclude<GameStatus, 'unresolved'>].label}`)
      answer(current.id, status)
    },
    [current, answer],
  )

  /* Keyboard parity with every gesture, plus the one there is no gesture for. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === 'z') {
          e.preventDefault()
          undo()
        }
        return
      }
      const target = e.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return

      switch (e.key) {
        case 'ArrowRight':
          e.preventDefault()
          resolve('played')
          break
        case 'ArrowLeft':
          e.preventDefault()
          resolve('not_played')
          break
        case 'ArrowUp':
          e.preventDefault()
          resolve('backlog')
          break
        case 'ArrowDown':
        case 's':
        case 'S':
          e.preventDefault()
          resolve('unsure')
          break
        case 'z':
        case 'Z':
          e.preventDefault()
          undo()
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [resolve, undo])

  const visible = deck.slice(0, VISIBLE)

  return (
    <div className="deck-shell mx-auto flex w-full max-w-md flex-col px-4 pt-3 pb-nav">
      {error && (
        <div className="mb-3">
          <Banner tone="error" onDismiss={dismissError}>
            {error}
          </Banner>
        </div>
      )}

      {offline && (
        <div className="mb-3">
          <Banner>
            Running on the built-in catalogue of 130 games. Configure the IGDB gateway for the full
            one - see the You tab.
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
              body="You have answered everything in the current pool. Widen the filters, or come back later for more."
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
              onClick={() => resolve(status)}
              aria-label={meta.verb}
              title={`${meta.verb} (${meta.key})`}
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

      <div className="mt-3 flex items-center justify-between text-xs text-ink-400">
        <span>{deck.length} in the queue</span>
        <Button variant="ghost" size="md" onClick={undo} disabled={!history.length}>
          Undo
        </Button>
      </div>
    </div>
  )
}
