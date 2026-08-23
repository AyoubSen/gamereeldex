import { useEffect, useMemo, useState } from 'react'
import type { Game, GameStatus, Recommendation } from '../types'
import { useStore } from '../store/store'
import { provider } from '../data/providers'
import { MIN_PLAYED_FOR_RECS, buildRails, recommend } from '../data/recommend'
import { Banner, Chip, EmptyState, SectionTitle, Spinner } from './primitives'
import { Cover } from './Cover'
import { STATUS_META, yearLabel } from './theme'
import { GameDetails } from './GameDetails'

/** How many played games seed the similar-games lookup. */
const SEED_COUNT = 6

export function ForYouScreen() {
  const {
    profile,
    pool,
    statuses,
    viewer,
    addGames,
    answer,
    dismissedRecommendationIds,
    dismissRecommendation,
  } = useStore()
  const [seeded, setSeeded] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [enrichmentFailed, setEnrichmentFailed] = useState(false)
  const [selected, setSelected] = useState<Game | null>(null)

  /**
   * Keyed on the played ids, not on the whole statuses map.
   *
   * Most answers are "never played" and cannot change a recommendation, so
   * keying on `statuses` refetched the seeds on every single swipe — and each
   * refetch aborted the one before it, so the page never finished loading
   * during an active session.
   */
  const seedKey = profile.playedIds.slice(0, SEED_COUNT * 3).join(',')

  useEffect(() => {
    if (profile.playedCount < MIN_PLAYED_FOR_RECS) return
    if (!provider.online) return

    const controller = new AbortController()
    setLoading(true)
    setSeeded(new Set())
    setEnrichmentFailed(false)

    void (async () => {
      // Half most-recent, half evenly spread across the history. Recent alone
      // lets a single mark hijack the page — answer one children's game and
      // every row becomes children's games.
      const ids = profile.playedIds
      const recent = ids.slice(0, Math.ceil(SEED_COUNT / 2))
      const rest = ids.slice(recent.length)
      const wanted = SEED_COUNT - recent.length
      const step = wanted > 0 && rest.length > 0 ? Math.max(1, Math.floor(rest.length / wanted)) : 1
      const spread: string[] = []
      for (let i = 0; i < rest.length && spread.length < wanted; i += step) spread.push(rest[i])

      try {
        const fetched = await provider.getSuggested([...recent, ...spread], controller.signal)

        if (controller.signal.aborted) return
        addGames(fetched)
        setSeeded(new Set(fetched.map((g) => g.id)))
      } catch {
        // Similar-game enrichment is optional. The local scoring pass below
        // still produces recommendations from everything already in the pool.
        if (!controller.signal.aborted) setEnrichmentFailed(true)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()

    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedKey, profile.playedCount])

  const rails = useMemo(() => {
    const recs = recommend({
      profile,
      pool: Object.values(pool),
      statuses,
      viewer,
      seeded,
      dismissedRecommendationIds,
    })
    return buildRails(recs, viewer, profile)
  }, [profile, pool, statuses, viewer, seeded, dismissedRecommendationIds])

  if (profile.playedCount < MIN_PLAYED_FOR_RECS) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-5 pb-nav">
        <SectionTitle>For you</SectionTitle>
        <EmptyState
          title="Not enough to go on yet"
          body={`Mark ${MIN_PLAYED_FOR_RECS - profile.playedCount} more game${
            MIN_PLAYED_FOR_RECS - profile.playedCount === 1 ? '' : 's'
          } as played and this page will fill up. Guessing from fewer would just be guessing.`}
        />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-5 pb-nav">
      <SectionTitle hint={`from ${profile.playedCount} played`}>For you</SectionTitle>

      {enrichmentFailed && (
        <div className="mb-5">
          <Banner>Showing recommendations from games already on this device.</Banner>
        </div>
      )}

      {loading && rails.length === 0 && <Spinner label="Working out what fits" />}

      {!loading && rails.length === 0 && (
        <EmptyState
          title="Nothing to suggest yet"
          body="Keep swiping — there is not enough in the pool that matches what you have played."
        />
      )}

      <div className="space-y-8">
        {rails.map((rail) => (
          <section key={rail.id}>
            <div className="mb-3">
              <h2 className="text-base font-bold">{rail.title}</h2>
              <p className="text-xs text-ink-400">{rail.subtitle}</p>
            </div>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {rail.items.map((rec) => (
                <RecCard
                  key={rec.game.id}
                  rec={rec}
                  onOpen={setSelected}
                  onAnswer={answer}
                  onDismiss={dismissRecommendation}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>

      <GameDetails
        game={selected}
        status={selected ? (statuses[selected.id] ?? 'unresolved') : undefined}
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        onAnswer={answer}
        onDismiss={dismissRecommendation}
      />
    </div>
  )
}

function RecCard({
  rec,
  onAnswer,
  onOpen,
  onDismiss,
}: {
  rec: Recommendation
  onAnswer: (id: string, status: GameStatus) => void
  onOpen: (game: Game) => void
  onDismiss: (id: string) => void
}) {
  const { game, reasons } = rec
  return (
    <li className="flex flex-col">
      <button
        type="button"
        onClick={() => onOpen(game)}
        className="clip-card-sm relative aspect-[3/4] overflow-hidden border border-ink-800 bg-ink-900 text-left"
        aria-label={`View details for ${game.name}`}
      >
        <Cover game={game} className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-950 to-transparent p-2.5 pt-8">
          <p className="line-clamp-2 text-xs leading-tight font-semibold">{game.name}</p>
          <p className="mt-0.5 font-mono text-[11px] text-ink-400">{yearLabel(game)}</p>
        </div>
      </button>

      {reasons[0] && <p className="mt-1.5 line-clamp-2 text-xs leading-snug text-ink-400">{reasons[0]}</p>}

      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <Chip onClick={() => onAnswer(game.id, 'played')}>
          <span style={{ color: STATUS_META.played.color }}>Played</span>
        </Chip>
        <Chip onClick={() => onAnswer(game.id, 'backlog')}>
          <span style={{ color: STATUS_META.backlog.color }}>+ Backlog</span>
        </Chip>
        <Chip onClick={() => onDismiss(game.id)}>Dismiss</Chip>
      </div>
    </li>
  )
}
