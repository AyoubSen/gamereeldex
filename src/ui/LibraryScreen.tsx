import { useMemo, useState } from 'react'
import type { Game, GameStatus, SortKey } from '../types'
import { useStore } from '../store/store'
import { Chip, EmptyState, SectionTitle, StatusChip } from './primitives'
import { Cover } from './Cover'
import { STATUS_META, yearLabel } from './theme'

const FILTERS: { key: GameStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'Everything' },
  { key: 'played', label: 'Played' },
  { key: 'backlog', label: 'Backlog' },
  { key: 'unsure', label: 'Not sure' },
  { key: 'not_played', label: 'Never played' },
]

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'recent', label: 'Recent' },
  { key: 'year', label: 'Year' },
  { key: 'name', label: 'Name' },
  { key: 'rating', label: 'Rating' },
]

export function LibraryScreen() {
  const { pool, statuses, history, prefs, setPrefs } = useStore()
  const [filter, setFilter] = useState<GameStatus | 'all'>('played')
  const [query, setQuery] = useState('')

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
      if (filter !== 'all' && status !== filter) continue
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
    const c: Record<string, number> = { all: 0 }
    for (const status of Object.values(statuses)) {
      if (status === 'unresolved') continue
      c[status] = (c[status] ?? 0) + 1
      c.all++
    }
    return c
  }, [statuses])

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-5 pb-nav">
      <SectionTitle hint={`${counts.all ?? 0} answered`}>Library</SectionTitle>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search your library"
        aria-label="Search your library"
        className="clip-btn mb-4 h-11 w-full border border-ink-700 bg-ink-850 px-4 text-sm placeholder:text-ink-500 focus:border-ink-600"
      />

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
        <span className="ml-auto shrink-0">
          <Chip
            selected={prefs.libraryView === 'list'}
            onClick={() =>
              setPrefs({ libraryView: prefs.libraryView === 'grid' ? 'list' : 'grid' })
            }
          >
            {prefs.libraryView === 'grid' ? 'Grid' : 'List'}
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
              <div className="clip-card-sm relative aspect-[3/4] overflow-hidden border border-ink-800 bg-ink-900">
                <Cover game={g} className="absolute inset-0 h-full w-full" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-950 to-transparent p-2.5 pt-8">
                  <p className="line-clamp-2 text-xs leading-tight font-semibold">{g.name}</p>
                  <p className="mt-0.5 text-[11px] text-ink-400">{yearLabel(g)}</p>
                </div>
                <div className="absolute top-2 right-2">
                  <StatusChip status={statuses[g.id]} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="divide-y divide-ink-800 border-y border-ink-800">
          {items.map((g) => (
            <li key={g.id} className="flex items-center gap-3 py-2.5">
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
              <StatusChip status={statuses[g.id]} />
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
    </div>
  )
}
