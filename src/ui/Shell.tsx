import { useEffect, useState } from 'react'
import { useStore } from '../store/store'
import { DeckScreen } from './deck/DeckScreen'
import { LibraryScreen } from './LibraryScreen'
import { ForYouScreen } from './ForYouScreen'
import { ProfileScreen } from './ProfileScreen'
import { Onboarding } from './onboarding/Onboarding'
import { Spinner, cx } from './primitives'

/**
 * The app shell.
 *
 * Tab state rather than a router. There are four destinations, none of them
 * deep-linked, and the deck's position is session state that a URL would
 * misrepresent — reloading a route back to card one is worse than having no
 * routes at all.
 */

type Tab = 'deck' | 'library' | 'foryou' | 'you'

const TABS: { key: Tab; label: string; glyph: string }[] = [
  { key: 'deck', label: 'Deck', glyph: '▤' },
  { key: 'library', label: 'Library', glyph: '▦' },
  { key: 'foryou', label: 'For you', glyph: '✦' },
  { key: 'you', label: 'You', glyph: '◉' },
]

export function Shell() {
  const { ready, onboarded, prefs } = useStore()
  const [tab, setTab] = useState<Tab>('deck')

  // The in-app reduce-motion toggle has to reach the CSS, which keys off the
  // root attribute. Someone may want the deck calm without changing their
  // whole system.
  useEffect(() => {
    document.documentElement.dataset.reduceMotion = String(prefs.reduceMotion)
  }, [prefs.reduceMotion])

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Loading" />
      </div>
    )
  }

  if (!onboarded) {
    return (
      <main className="h-full overflow-y-auto">
        <Onboarding />
      </main>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <header className="hidden shrink-0 border-b border-ink-800 px-4 sm:block">
        <div className="mx-auto flex h-14 w-full max-w-4xl items-center gap-6">
          <span className="text-sm font-black tracking-[0.18em] text-accent-500 uppercase">
            Checkpoint
          </span>
          <nav className="flex gap-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                aria-current={tab === t.key ? 'page' : undefined}
                className={cx(
                  'clip-btn px-3.5 py-2 text-sm font-semibold transition-colors',
                  tab === t.key
                    ? 'bg-ink-800 text-ink-100'
                    : 'text-ink-400 hover:bg-ink-850 hover:text-ink-100',
                )}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-safe">
        {tab === 'deck' && <DeckScreen />}
        {tab === 'library' && <LibraryScreen />}
        {tab === 'foryou' && <ForYouScreen />}
        {tab === 'you' && <ProfileScreen />}
      </main>

      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-ink-800 bg-ink-950/95 backdrop-blur sm:hidden">
        <div className="flex">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              aria-current={tab === t.key ? 'page' : undefined}
              className={cx(
                'flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold transition-colors',
                tab === t.key ? 'text-accent-500' : 'text-ink-400',
              )}
            >
              <span aria-hidden="true" className="text-base leading-none">
                {t.glyph}
              </span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  )
}
