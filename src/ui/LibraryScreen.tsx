import { useEffect, useMemo, useState } from 'react'
import type { Game, GameStatus, SortKey } from '../types'
import { useStore } from '../store/store'
import {
  Banner,
  Button,
  Chip,
  Dialog,
  EmptyState,
  SectionTitle,
  SentimentChip,
  Spinner,
  StatusChip,
} from './primitives'
import { Cover } from './Cover'
import { STATUS_META, yearLabel } from './theme'
import { provider } from '../data/providers'
import { GameDetails } from './GameDetails'

type FilterKey = 'all' | 'active' | 'completed' | 'want' | 'stopped' | 'played' | 'unplayed' | 'uncertain'

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Everything' },
  { key: 'active', label: 'In progress' },
  { key: 'completed', label: 'Completed' },
  { key: 'want', label: 'Want to play' },
  { key: 'stopped', label: 'Stopped' },
  { key: 'played', label: 'Played some' },
  { key: 'unplayed', label: 'Unplayed' },
  { key: 'uncertain', label: 'Not sure' },
]

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'recent', label: 'Recent' },
  { key: 'year', label: 'Year' },
  { key: 'name', label: 'Name' },
  { key: 'rating', label: 'Rating' },
]

export function LibraryScreen() {
  const { pool, statuses, sentiments, history, prefs, setPrefs, answer, addGames } = useStore()
  const [filter, setFilter] = useState<FilterKey>('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Game | null>(null)
  const [finding, setFinding] = useState(false)

  /** Answer order, for the "recent" sort. */
  const answeredAt = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of history) m.set(r.gameId, r.at)
    return m
  }, [history])

  const items = useMemo(() => {
    const term = query.trim().toLowerCase()
    const out: Game[] = []

    for (const [id, status] of Object.entries(statuses)) {
      if (status === 'unresolved') continue
      if (!matchesFilter(status, filter)) continue
      // "Never played" is the largest group by far and the least interesting to
      // look at, so it is opt-in rather than mixed into "Everything".
      if (filter === 'all' && status === 'not_played' && !prefs.showNotPlayed) continue
      const g = pool[id]
      if (!g) continue
      if (term && !g.name.toLowerCase().includes(term)) continue
      out.push(g)
    }

    const sort = prefs.librarySort
    return out.sort((a, b) => {
      switch (sort) {
        case 'year':
          return (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name)
        case 'name':
          return a.name.localeCompare(b.name)
        case 'rating':
          return b.rating - a.rating || a.name.localeCompare(b.name)
        default:
          return (answeredAt.get(b.id) ?? 0) - (answeredAt.get(a.id) ?? 0)
      }
    })
  }, [pool, statuses, filter, query, prefs.showNotPlayed, prefs.librarySort, answeredAt])

  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = {
      all: 0,
      active: 0,
      completed: 0,
      want: 0,
      stopped: 0,
      played: 0,
      unplayed: 0,
      uncertain: 0,
    }
    for (const status of Object.values(statuses)) {
      if (status === 'unresolved') continue
      c.all++
      for (const { key } of FILTERS) {
        if (key !== 'all' && matchesFilter(status, key)) c[key]++
      }
    }
    return c
  }, [statuses])

  const orphaned = useMemo(
    () => Object.entries(statuses).filter(([id, status]) => status !== 'unresolved' && !pool[id]),
    [statuses, pool],
  )

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-5 pb-nav">
      <SectionTitle hint={`${counts.all ?? 0} answered`}>Library</SectionTitle>

      <div className="mb-4 flex gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your library"
          aria-label="Search your library"
          className="clip-btn h-11 min-w-0 flex-1 border border-ink-700 bg-ink-850 px-4 text-sm placeholder:text-ink-500 focus:border-ink-600"
        />
        <Button onClick={() => setFinding(true)}>Find a game</Button>
      </div>

      <div className="no-scrollbar mb-3 flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <Chip key={f.key} selected={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
            {f.key !== 'all' && counts[f.key] ? ` ${counts[f.key]}` : ''}
          </Chip>
        ))}
      </div>

      <div className="no-scrollbar mb-5 flex items-center gap-2 overflow-x-auto pb-1">
        <span className="shrink-0 text-xs text-ink-500">Sort</span>
        {SORTS.map((s) => (
          <Chip
            key={s.key}
            selected={prefs.librarySort === s.key}
            onClick={() => setPrefs({ librarySort: s.key })}
          >
            {s.label}
          </Chip>
        ))}
        <span className="ml-auto flex shrink-0 gap-2" aria-label="Library view">
          <Chip
            selected={prefs.libraryView === 'grid'}
            onClick={() => setPrefs({ libraryView: 'grid' })}
          >
            Grid
          </Chip>
          <Chip
            selected={prefs.libraryView === 'list'}
            onClick={() => setPrefs({ libraryView: 'list' })}
          >
            List
          </Chip>
        </span>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="Nothing here yet"
          body={
            counts.all
              ? 'No games match this filter. Try another one.'
              : 'Answer a few cards in the deck and they will show up here.'
          }
        />
      ) : prefs.libraryView === 'grid' ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {items.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => setSelected(g)}
                aria-label={`View and edit ${g.name}`}
                className="clip-card-sm relative block aspect-[3/4] w-full overflow-hidden border border-ink-800 bg-ink-900 text-left"
              >
                <Cover game={g} className="absolute inset-0 h-full w-full" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-950 to-transparent p-2.5 pt-8">
                  <p className="line-clamp-2 text-xs leading-tight font-semibold">{g.name}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-ink-400">{yearLabel(g)}</p>
                </div>
                <div className="absolute top-2 right-2">
                  <div className="flex flex-col items-end gap-1">
                    <StatusChip status={statuses[g.id]} />
                    <SentimentChip sentiment={sentiments[g.id]} />
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="divide-y divide-ink-800 border-y border-ink-800">
          {items.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => setSelected(g)}
                className="flex min-h-20 w-full items-center gap-3 py-2.5 text-left"
                aria-label={`View and edit ${g.name}`}
              >
              <div className="clip-card-sm h-16 w-12 shrink-0 overflow-hidden bg-ink-850">
                <Cover game={g} className="h-full w-full" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{g.name}</p>
                <p className="truncate text-xs text-ink-400">
                  {yearLabel(g)}
                  {g.developer ? ` · ${g.developer}` : ''}
                </p>
              </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <StatusChip status={statuses[g.id]} />
                  <SentimentChip sentiment={sentiments[g.id]} />
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {filter === 'all' && (
        <label className="mt-5 flex items-center gap-2 text-sm text-ink-400">
          <input
            type="checkbox"
            checked={prefs.showNotPlayed}
            onChange={(e) => setPrefs({ showNotPlayed: e.target.checked })}
            className="accent-accent-500"
          />
          Include {STATUS_META.not_played.label.toLowerCase()}
        </label>
      )}

      {orphaned.length > 0 && (
        <div className="mt-6 border-t border-ink-800 pt-5">
          <h2 className="text-sm font-bold">Answers waiting for game data</h2>
          <p className="mt-1 text-xs text-ink-400">
            These answers are safe. You can remove one if its game can no longer be restored.
          </p>
          <ul className="mt-3 space-y-2">
            {orphaned.map(([id, status]) => (
              <li key={id} className="flex items-center justify-between gap-3 border-b border-ink-800 py-2">
                <span className="min-w-0 truncate font-mono text-xs text-ink-300">{id}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusChip status={status} />
                  <Button variant="ghost" onClick={() => answer(id, 'unresolved')}>
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <CatalogSearchDialog
        open={finding}
        onClose={() => setFinding(false)}
        onChoose={(game) => {
          addGames([game])
          setFinding(false)
          setSelected(game)
        }}
      />

      <GameDetails
        game={selected}
        status={selected ? (statuses[selected.id] ?? 'unresolved') : undefined}
        sentiment={selected ? sentiments[selected.id] : undefined}
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        onAnswer={answer}
      />
    </div>
  )
}

function matchesFilter(status: GameStatus, filter: FilterKey): boolean {
  if (filter === 'all') return true
  if (filter === 'active') return status === 'playing' || status === 'paused'
  if (filter === 'completed') return status === 'completed'
  if (filter === 'want') return status === 'want_to_play'
  if (filter === 'stopped') return status === 'dropped'
  if (filter === 'played') return status === 'played'
  if (filter === 'uncertain') return status === 'unsure'
  return status === 'not_played' || status === 'not_interested'
}

function CatalogSearchDialog({
  open,
  onClose,
  onChoose,
}: {
  open: boolean
  onClose: () => void
  onChoose: (game: Game) => void
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Game[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setResults([])
      setLoading(false)
      setError(false)
      return
    }

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError(false)
      void provider
        .search(query, controller.signal)
        .then((games) => setResults(games))
        .catch(() => {
          if (!controller.signal.aborted) setError(true)
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, 250)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, query])

  return (
    <Dialog open={open} onClose={onClose} title="Find a game">
      <div className="space-y-4">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search the full catalogue"
          aria-label="Search the full catalogue"
          autoFocus
          className="clip-btn h-11 w-full border border-ink-700 bg-ink-950 px-4 text-sm placeholder:text-ink-500"
        />
        {error && <Banner tone="error">The games catalogue could not be searched.</Banner>}
        {loading && <Spinner label="Searching games" />}
        {!loading && query.trim().length >= 2 && !results.length && !error && (
          <p className="py-8 text-center text-sm text-ink-400">No matching games found.</p>
        )}
        <ul className="divide-y divide-ink-800">
          {results.map((game) => (
            <li key={game.id}>
              <button
                type="button"
                onClick={() => onChoose(game)}
                className="flex min-h-20 w-full items-center gap-3 py-2 text-left"
              >
                <div className="clip-card-sm h-16 w-12 shrink-0 overflow-hidden bg-ink-850">
                  <Cover game={game} className="h-full w-full" sizes="48px" />
                </div>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{game.name}</span>
                  <span className="font-mono text-xs text-ink-400">{yearLabel(game)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  )
}
