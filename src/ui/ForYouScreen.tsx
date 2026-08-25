import { useEffect, useMemo, useRef, useState } from 'react'
import type { Game, GameStatus, Recommendation, Sentiment } from '../types'
import { useStore } from '../store/store'
import { provider } from '../data/providers'
import { MIN_PLAYED_FOR_RECS, buildRails, recommend } from '../data/recommend'
import {
  isRecommendationEligibleStatus,
  suppressesRecommendationSiblings,
} from '../data/recommend-policy'
import {
  adoptFirstRails,
  clearRecommendationOutcome,
  markRecommendationOutcome,
  railManifestKey,
  recommendationIds,
  snapshotRails,
  type RecommendationOutcome,
  type RecommendationOutcomes,
} from '../data/recommend-session'
import { Button, Chip, EmptyState, SectionTitle, Spinner, StatusChip } from './primitives'
import { Cover } from './Cover'
import { STATUS_META, yearLabel } from './theme'
import { GameDetails } from './GameDetails'
import { PlayedFollowup } from './PlayedFollowup'
import { NextGamePicker } from './NextGamePicker'

/** How many played games seed the similar-games lookup. */
const SEED_COUNT = 6

export function ForYouScreen() {
  const {
    profile,
    pool,
    statuses,
    sentiments,
    history,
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
  const [pickerDetails, setPickerDetails] = useState<Game | null>(null)
  const [pendingPlayed, setPendingPlayed] = useState<Game | null>(null)

  /**
   * Keyed on the played ids, not on the whole statuses map.
   *
   * Most answers are "not played yet" and cannot change recommendation seeds,
   * so keying on `statuses` refetched them on every single swipe — and each
   * refetch aborted the one before it, so the page never finished loading
   * during an active session.
   */
  const seedKey = profile.playedIds.slice(0, SEED_COUNT * 3).join(',')
  const signalCount = profile.playedIds.length

  useEffect(() => {
    if (signalCount < MIN_PLAYED_FOR_RECS) return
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
  }, [seedKey, signalCount])

  const liveRecommendations = useMemo(
    () =>
      recommend({
        profile,
        pool: Object.values(pool),
        statuses,
        viewer,
        seeded,
        dismissedRecommendationIds,
      }),
    [profile, pool, statuses, viewer, seeded, dismissedRecommendationIds],
  )
  const liveRails = useMemo(
    () => buildRails(liveRecommendations, viewer, profile),
    [liveRecommendations, viewer, profile],
  )
  const [manifest, setManifest] = useState(() => snapshotRails(liveRails))
  const [outcomes, setOutcomes] = useState<RecommendationOutcomes>({})
  const hasPresented = useRef(manifest.some((rail) => rail.items.length > 0))
  const liveManifestKey = railManifestKey(liveRails)
  const visibleManifestKey = railManifestKey(manifest)

  // Empty sessions may adopt their first useful result automatically because
  // there is no existing order to disrupt. Once cards have been shown, only an
  // explicit refresh may replace their rail or position.
  useEffect(() => {
    const adopted = adoptFirstRails(manifest, liveRails, hasPresented.current)
    if (adopted === manifest) return
    hasPresented.current = true
    setManifest(adopted)
  }, [liveRails, manifest])

  const manifestIds = useMemo(() => recommendationIds(manifest), [manifest])
  const manifestGames = useMemo(
    () =>
      new Map(
        manifest.flatMap((rail) => rail.items.map((item) => [item.game.id, item.game] as const)),
      ),
    [manifest],
  )
  const pickerRecommendations = useMemo(
    () =>
      manifest
        .flatMap((rail) => rail.items)
        .filter((item) => outcomes[item.game.id] === undefined),
    [manifest, outcomes],
  )
  const hasNewSuggestions =
    hasPresented.current && liveManifestKey !== visibleManifestKey

  const markOutcome = (
    gameId: string,
    label: string,
    excludeFranchise: boolean,
  ) => {
    const game = manifestGames.get(gameId)
    if (!game) return
    setOutcomes((current) =>
      markRecommendationOutcome(current, manifest, game, label, excludeFranchise),
    )
  }

  const answerRecommendation = (
    gameId: string,
    status: GameStatus,
    sentiment?: Sentiment,
  ) => {
    answer(gameId, status, sentiment)
    if (!manifestIds.has(gameId)) return
    if (isRecommendationEligibleStatus(status)) {
      setOutcomes((current) => clearRecommendationOutcome(current, gameId))
      return
    }
    markOutcome(gameId, outcomeLabel(status), suppressesRecommendationSiblings(status))
  }

  const dismissVisibleRecommendation = (gameId: string) => {
    dismissRecommendation(gameId)
    markOutcome(gameId, 'Dismissed', false)
  }

  const refreshSuggestions = () => {
    setManifest(snapshotRails(liveRails))
    setOutcomes({})
    if (liveRails.some((rail) => rail.items.length > 0)) hasPresented.current = true
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-5 pb-nav">
      <SectionTitle hint={`from ${profile.playedCount} played`}>For you</SectionTitle>

      <NextGamePicker
        pool={pool}
        statuses={statuses}
        sentiments={sentiments}
        history={history}
        recommendations={pickerRecommendations}
        onPlay={(game) => answerRecommendation(game.id, 'playing', sentiments[game.id])}
        onOpenDetails={setPickerDetails}
      />

      {signalCount < MIN_PLAYED_FOR_RECS ? (
        <EmptyState
          title="Not enough to go on yet"
          body={`Add progress or a positive feeling to ${MIN_PLAYED_FOR_RECS - signalCount} more game${
            MIN_PLAYED_FOR_RECS - signalCount === 1 ? '' : 's'
          } and recommendations will fill up. Guessing from fewer would just be guessing.`}
        />
      ) : (
        <>
          <div className="mb-5 flex h-11 items-center justify-between gap-3" aria-live="polite">
            <p className="min-w-0 truncate font-mono text-[11px] text-ink-400">
              {loading
                ? 'Checking for newer suggestions'
                : hasNewSuggestions
                  ? 'New suggestions are ready'
                  : enrichmentFailed
                    ? 'Using games already on this device'
                    : 'Suggestions stay fixed until refreshed'}
            </p>
            <Button
              variant="ghost"
              onClick={refreshSuggestions}
              disabled={loading}
              className={hasNewSuggestions ? 'shrink-0' : 'invisible shrink-0'}
            >
              New suggestions
            </Button>
          </div>

          {(loading || liveRails.length > 0) && manifest.length === 0 && (
            <Spinner label="Working out what fits" />
          )}

          {!loading && liveRails.length === 0 && manifest.length === 0 && (
            <EmptyState
              title="Nothing to suggest yet"
              body="Keep swiping — there is not enough in the pool that matches what you have played."
            />
          )}

          <div className="space-y-8">
            {manifest.map((rail) => (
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
                      status={statuses[rec.game.id]}
                      outcome={outcomes[rec.game.id]}
                      onOpen={setSelected}
                      onAnswer={answerRecommendation}
                      onPlayed={setPendingPlayed}
                      onDismiss={dismissVisibleRecommendation}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}

      <GameDetails
        game={selected}
        status={selected ? (statuses[selected.id] ?? 'unresolved') : undefined}
        sentiment={selected ? sentiments[selected.id] : undefined}
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        onAnswer={answerRecommendation}
        onDismiss={dismissVisibleRecommendation}
      />

      <GameDetails
        game={pickerDetails}
        status={pickerDetails ? (statuses[pickerDetails.id] ?? 'unresolved') : undefined}
        sentiment={pickerDetails ? sentiments[pickerDetails.id] : undefined}
        open={Boolean(pickerDetails)}
        onClose={() => setPickerDetails(null)}
        onAnswer={answerRecommendation}
      />

      <PlayedFollowup
        game={pendingPlayed}
        open={Boolean(pendingPlayed)}
        onCancel={() => setPendingPlayed(null)}
        onComplete={(status, sentiment) => {
          if (pendingPlayed) answerRecommendation(pendingPlayed.id, status, sentiment)
          setPendingPlayed(null)
        }}
      />
    </div>
  )
}

function RecCard({
  rec,
  status,
  outcome,
  onAnswer,
  onOpen,
  onDismiss,
  onPlayed,
}: {
  rec: Recommendation
  status?: GameStatus
  outcome?: RecommendationOutcome
  onAnswer: (id: string, status: GameStatus, sentiment?: Sentiment) => void
  onOpen: (game: Game) => void
  onDismiss: (id: string) => void
  onPlayed: (game: Game) => void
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
        {status === 'not_played' && (
          <div className="absolute top-2 right-2">
            <StatusChip status={status} />
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-950 to-transparent p-2.5 pt-8">
          <p className="line-clamp-2 text-xs leading-tight font-semibold">{game.name}</p>
          <p className="mt-0.5 font-mono text-[11px] text-ink-400">{yearLabel(game)}</p>
        </div>
      </button>

      {reasons[0] && <p className="mt-1.5 line-clamp-2 text-xs leading-snug text-ink-400">{reasons[0]}</p>}

      <div className="mt-1.5 h-[5.25rem]">
        {outcome ? (
          <div
            role="status"
            className="clip-btn flex h-full items-center border border-ink-700 bg-ink-850 px-3 text-xs font-semibold text-ink-200"
          >
            {outcome.label}
          </div>
        ) : (
          <div className="grid h-full grid-cols-2 grid-rows-2 gap-x-1.5 gap-y-3">
            <Chip compact onClick={() => onPlayed(game)}>
              <span style={{ color: STATUS_META.played.color }}>Played</span>
            </Chip>
            <Chip compact onClick={() => onAnswer(game.id, 'want_to_play')}>
              <span style={{ color: STATUS_META.want_to_play.color }}>Want</span>
            </Chip>
            <Chip compact onClick={() => onAnswer(game.id, 'not_interested')}>
              No interest
            </Chip>
            <Chip compact onClick={() => onDismiss(game.id)}>Dismiss</Chip>
          </div>
        )}
      </div>
    </li>
  )
}

function outcomeLabel(status: Exclude<GameStatus, 'unresolved'>): string {
  if (status === 'playing') return 'Now playing'
  if (status === 'want_to_play') return 'Added to Want to play'
  if (status === 'not_interested') return 'Not interested'
  return STATUS_META[status].label
}
