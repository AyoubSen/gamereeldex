import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type {
  AnswerRecord,
  CalibrationAnswer,
  DisplayPrefs,
  Filters,
  Game,
  GameStatus,
  Sentiment,
  TasteProfile,
  Viewer,
} from '../types'
import { NEUTRAL_VIEWER } from '../types'
import {
  KEYS,
  clearAll,
  debouncedWriter,
  loadGames,
  readKeyResult,
  readKey,
  requestPersistence,
  type GamePool,
  type WriteOutcome,
} from '../data/cache'
import { addToPool, capHistory, shedPool, trimPool } from '../data/pool'
import { mergeGame } from '../data/game'
import { inferFranchises, withFranchiseOrder } from '../data/franchise'
import { buildProfile } from '../data/profile'
import { REFIT_EVERY, blendViewers, fitFromHistory, fitViewer } from '../data/viewer'
import { withExploration } from '../data/ranking'
import { LOCAL_CATALOGUE, isOffline, provider } from '../data/providers'
import { DECK_LOW_WATER, fillDeck } from './discovery'
import { emptyState, migrate } from './migrate'
import { SCHEMA_VERSION, type PersistedState, type StoreState } from './types'

/**
 * The store.
 *
 * Hand-rolled context rather than a state library, matching the two apps this
 * one descends from — the state is one object, the transitions are few, and a
 * library would add a dependency to solve a problem that does not exist here.
 *
 * The one rule worth stating: *derived state is never persisted*. The profile,
 * the blended viewer and the deck order are all recomputed on load, because
 * persisting a derivation means shipping a stale one the first time its formula
 * changes — and the formulas in `data/` are the part of this app most likely to
 * change.
 */

interface StoreValue extends StoreState {
  profile: TasteProfile
  offline: boolean
  answer: (gameId: string, status: GameStatus, sentiment?: Sentiment) => void
  undo: () => void
  setFilters: (f: Filters) => void
  setPrefs: (p: Partial<DisplayPrefs>) => void
  completeCalibration: (answers: CalibrationAnswer[]) => void
  skipOnboarding: () => void
  addGames: (games: Game[]) => void
  dismissRecommendation: (gameId: string) => void
  importState: (
    statuses: Record<string, GameStatus>,
    sentiments: Record<string, Sentiment>,
    history: AnswerRecord[],
    games: Game[],
    dismissedRecommendationIds: string[],
    calibratedViewer: Viewer,
  ) => void
  downloadRecovery: () => Promise<boolean>
  reset: () => Promise<void>
  dismissError: () => void
  persisted: PersistedState
}

const StoreContext = createContext<StoreValue | null>(null)

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>')
  return ctx
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StoreState>(() => ({
    ready: false,
    onboarded: false,
    pool: {},
    statuses: {},
    sentiments: {},
    history: [],
    dismissedRecommendationIds: [],
    filters: emptyState().filters,
    prefs: emptyState().prefs,
    calibratedViewer: { ...NEUTRAL_VIEWER },
    viewer: { ...NEUTRAL_VIEWER },
    deck: [],
    loadingDeck: false,
    error: null,
    storageWarning: false,
    catalogueStatus: provider.online ? 'connecting' : 'built-in',
    recoveryAvailable: false,
  }))

  const [cursors, setCursors] = useState<Record<number, number>>({})
  const [tier, setTier] = useState(0)
  const [exhausted, setExhausted] = useState(false)

  /* ------------------------------------------------------------- writers */

  const onWrite = useCallback((outcome: WriteOutcome) => {
    if (outcome !== 'ok') setState((s) => ({ ...s, storageWarning: true }))
  }, [])

  const stateWriter = useRef(debouncedWriter<PersistedState>(KEYS.state, 400, onWrite))
  const canPersist = useRef(false)
  const poolWriter = useRef(
    debouncedWriter<GamePool>(KEYS.games, 1500, (outcome) => {
      if (outcome === 'ok') return
      // Shed the pool rather than the answers. This is the whole reason write
      // outcomes are reported instead of swallowed: the failure is invisible
      // otherwise, and the session is lost on reload.
      setState((s) => {
        const { pool } = shedPool(s.pool, s.statuses)
        return { ...s, pool, storageWarning: true }
      })
    }),
  )

  useEffect(
    () => () => {
      stateWriter.current.cancel()
      poolWriter.current.cancel()
    },
    [],
  )

  /* ----------------------------------------------------------------- load */

  useEffect(() => {
    let cancelled = false

    void (async () => {
      const [stateRead, storedPool] = await Promise.all([
        readKeyResult<unknown>(KEYS.state),
        loadGames(),
      ])
      if (cancelled) return

      if (!stateRead.ok) {
        setState((s) => ({
          ...s,
          ready: true,
          error: 'Could not read your saved answers. This session will not overwrite them.',
        }))
        return
      }

      const result = await migrate(stateRead.value)
      if (cancelled) return

      if (!result.ok) {
        setState((s) => ({
          ...s,
          ready: true,
          error: result.preserved
            ? `${result.reason} Your previous data has been kept and can be exported.`
            : result.reason,
          recoveryAvailable: result.preserved,
        }))
        return
      }

      const persisted = result.state
      canPersist.current = true
      // Keep active-provider records and all answered legacy records. Unresolved
      // rows from an old provider must not shadow richer IGDB copies.
      const retained = Object.fromEntries(
        Object.entries(storedPool ?? {}).filter(
          ([id, game]) => game.source === provider.id || persisted.statuses[id] !== undefined,
        ),
      )
      const seeded = isOffline ? addToPool(retained, LOCAL_CATALOGUE, mergeGame) : retained

      setCursors(persisted.catalogue === provider.id ? persisted.cursors : {})
      setTier(persisted.catalogue === provider.id ? persisted.tier : 0)
      setState((s) => ({
        ...s,
        ready: true,
        onboarded: persisted.onboarded,
        pool: seeded,
        statuses: persisted.statuses,
        sentiments: persisted.sentiments,
        history: persisted.history,
        dismissedRecommendationIds: persisted.dismissedRecommendationIds,
        filters: persisted.filters,
        prefs: persisted.prefs,
        calibratedViewer: persisted.calibratedViewer,
      }))

      void requestPersistence()
    })()

    return () => {
      cancelled = true
    }
  }, [])

  // State and the refetchable game pool are stored separately. Restore any
  // answered IGDB metadata that was evicted or failed to write so library rows
  // and profile fitting never become permanent orphans.
  useEffect(() => {
    if (!state.ready || !provider.online) return
    const missing = Object.keys(state.statuses).filter(
      (id) => id.startsWith('igdb:') && (!state.pool[id] || !state.pool[id].detailed),
    )
    if (!missing.length) return

    const controller = new AbortController()
    void (async () => {
      for (let offset = 0; offset < missing.length; offset += 50) {
        try {
          const games = await provider.getByIds(missing.slice(offset, offset + 50), controller.signal)
          if (controller.signal.aborted) return
          setState((current) => ({
            ...current,
            pool: addToPool(current.pool, games, mergeGame),
          }))
        } catch {
          if (controller.signal.aborted) return
          break
        }
      }
    })()

    return () => controller.abort()
  }, [state.ready, state.statuses, state.pool])

  /* ------------------------------------------------------ derived: viewer */

  const answeredCount = useMemo(
    () => Object.values(state.statuses).filter((s) => s !== 'unresolved').length,
    [state.statuses],
  )

  /**
   * Refit on a coarse tick rather than per swipe.
   *
   * Keyed on the answer count divided by REFIT_EVERY, so the fit recomputes
   * once per ten answers instead of once per card. Refitting every swipe would
   * reorder the queue underneath the player continuously — the next card would
   * change while they were looking at the current one.
   */
  const refitTick = Math.floor(answeredCount / REFIT_EVERY)
  const correctionTick = useMemo(
    () =>
      state.history.filter(
        (record) => record.status !== record.previousStatus && record.previousStatus !== 'unresolved',
      ).length,
    [state.history],
  )

  const viewer = useMemo<Viewer>(() => {
    const games = Object.values(state.pool)
    const { viewer: fit, sample } = fitFromHistory(games, state.statuses)
    return blendViewers(state.calibratedViewer, fit, sample)
    // `refitTick` is the intended trigger; statuses and pool are read at that
    // moment but must not each trigger their own recompute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refitTick, correctionTick, state.calibratedViewer])

  useEffect(() => {
    setState((s) => (s.viewer === viewer ? s : { ...s, viewer }))
  }, [viewer])

  /* ----------------------------------------------------- derived: profile */

  const profile = useMemo(
    () => buildProfile(state.pool, state.statuses, state.history, state.sentiments),
    [state.pool, state.statuses, state.history, state.sentiments],
  )

  /* -------------------------------------------------------- derived: deck */

  const rebuildDeck = useCallback(
    (pool: Record<string, Game>, statuses: Record<string, GameStatus>, v: Viewer) => {
      // Keep title inference as a fallback for sparse and legacy records.
      const enriched = withFranchiseOrder(inferFranchises(Object.values(pool)))
      const answeredTitles = new Set(
        enriched
          .filter((game) => (statuses[game.id] ?? 'unresolved') !== 'unresolved')
          .map((game) => `${game.name.toLowerCase()}:${game.year}`),
      )
      // Provider IDs are intentionally not translated. Suppress an equivalent
      // IGDB question while retaining the answered legacy record in the library.
      const games = enriched.filter(
        (game) =>
          (statuses[game.id] ?? 'unresolved') !== 'unresolved' ||
          !answeredTitles.has(`${game.name.toLowerCase()}:${game.year}`),
      )
      return withExploration(games, { viewer: v, statuses, pool: games })
    },
    [],
  )

  useEffect(() => {
    if (!state.ready) return
    setState((s) => {
      const ranked = rebuildDeck(s.pool, s.statuses, viewer)
      const rankedById = new Map(ranked.map((game) => [game.id, game]))
      const preserved = s.deck
        .slice(0, 3)
        .map((game) => rankedById.get(game.id))
        .filter((game): game is Game => Boolean(game))
      const preservedIds = new Set(preserved.map((game) => game.id))

      // Refit and catalogue updates may reorder the queue, but the card already
      // revealed underneath an answer must not disappear before it is seen.
      // Keep the visible stack, not just its head: swipes expose the second card
      // for 170ms before the departing card is actually removed.
      const deck = [...preserved, ...ranked.filter((game) => !preservedIds.has(game.id))]
      return { ...s, deck }
    })
    // Rebuilt when the pool grows or the fit moves — not on every answer. An
    // answer removes one card from the front, which `answer` does directly.
  }, [state.ready, state.pool, viewer, rebuildDeck])

  /* -------------------------------------------------------------- filling */

  const filling = useRef(false)
  const attemptedOnline = useRef(!provider.online)
  const fillGeneration = useRef(0)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const retryDelay = useRef(5_000)
  const [retryTick, setRetryTick] = useState(0)

  useEffect(
    () => () => {
      if (retryTimer.current) clearTimeout(retryTimer.current)
    },
    [],
  )

  useEffect(() => {
    if (!state.ready || !state.onboarded) return
    if (provider.online && attemptedOnline.current && retryTimer.current) return
    if (state.deck.length >= DECK_LOW_WATER && attemptedOnline.current) return
    if (filling.current || exhausted) return

    filling.current = true
    const generation = ++fillGeneration.current
    setState((s) => ({ ...s, loadingDeck: true }))
    const controller = new AbortController()

    void (async () => {
      const result = await fillDeck({
        filters: state.filters,
        statuses: state.statuses,
        pool: state.pool,
        tier,
        cursors,
        signal: controller.signal,
      })

      if (controller.signal.aborted || generation !== fillGeneration.current) return

      attemptedOnline.current = true

      if (result.error && provider.online) {
        if (retryTimer.current) clearTimeout(retryTimer.current)
        retryTimer.current = setTimeout(() => {
          retryTimer.current = undefined
          attemptedOnline.current = false
          setRetryTick((tick) => tick + 1)
        }, retryDelay.current)
        retryDelay.current = Math.min(retryDelay.current * 2, 60_000)
      } else {
        retryDelay.current = 5_000
      }

      setCursors(result.cursors)
      setTier(result.tier)
      setExhausted(result.exhausted)

      setState((s) => {
        let merged = addToPool(s.pool, result.fresh, mergeGame)
        // The local catalogue is a real fallback, not the first 130 cards an
        // online user must exhaust before seeing cover art.
        if (result.error && provider.online) {
          merged = addToPool(merged, LOCAL_CATALOGUE, mergeGame)
        }
        const { pool } = trimPool(merged, s.statuses)
        return {
          ...s,
          pool,
          loadingDeck: false,
          error: result.error,
          catalogueStatus: provider.online
            ? result.error
              ? 'unavailable'
              : 'online'
            : 'built-in',
        }
      })

      filling.current = false
    })()

    return () => {
      controller.abort()
      if (generation === fillGeneration.current) filling.current = false
    }
  }, [state.ready, state.onboarded, state.deck.length, state.filters, exhausted, tier, cursors, state.pool, state.statuses, retryTick])

  /* ------------------------------------------------------------ persisting */

  const persisted = useMemo<PersistedState>(
    () => ({
      version: SCHEMA_VERSION,
      onboarded: state.onboarded,
      statuses: state.statuses,
      sentiments: state.sentiments,
      history: state.history,
      dismissedRecommendationIds: state.dismissedRecommendationIds,
      filters: state.filters,
      prefs: state.prefs,
      calibratedViewer: state.calibratedViewer,
      cursors,
      tier,
      catalogue: provider.id,
    }),
    [state.onboarded, state.statuses, state.sentiments, state.history, state.dismissedRecommendationIds, state.filters, state.prefs, state.calibratedViewer, cursors, tier],
  )

  useEffect(() => {
    if (!state.ready || !canPersist.current) return
    stateWriter.current.schedule(persisted)
  }, [persisted, state.ready])

  useEffect(() => {
    if (!state.ready || !canPersist.current) return
    poolWriter.current.schedule(state.pool)
  }, [state.pool, state.ready])

  /**
   * Force pending writes out before the tab goes away.
   *
   * `visibilitychange` rather than `beforeunload`: on mobile a tab is very
   * often discarded without ever firing an unload event, and the last few
   * answers of every session would be the ones lost.
   */
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') {
        void stateWriter.current.flush()
        void poolWriter.current.flush()
      }
    }
    document.addEventListener('visibilitychange', flush)
    return () => document.removeEventListener('visibilitychange', flush)
  }, [])

  /* -------------------------------------------------------------- actions */

  const answer = useCallback((gameId: string, status: GameStatus, sentiment?: Sentiment) => {
    setState((s) => {
      const previousStatus = s.statuses[gameId] ?? 'unresolved'
      const previousSentiment = s.sentiments[gameId]
      const nextSentiment = supportsSentiment(status) ? sentiment : undefined
      if (previousStatus === status && previousSentiment === nextSentiment) return s

      const record: AnswerRecord = {
        gameId,
        status,
        previousStatus,
        ...(nextSentiment ? { sentiment: nextSentiment } : {}),
        ...(previousSentiment ? { previousSentiment } : {}),
        at: Date.now(),
      }
      const statuses = { ...s.statuses }
      const sentiments = { ...s.sentiments }
      if (status === 'unresolved') delete statuses[gameId]
      else statuses[gameId] = status
      if (nextSentiment) sentiments[gameId] = nextSentiment
      else delete sentiments[gameId]

      return {
        ...s,
        statuses,
        sentiments,
        history: capHistory([...s.history, record]),
        dismissedRecommendationIds: s.dismissedRecommendationIds.filter((id) => id !== gameId),
        // A correction back to unresolved should be immediately askable again.
        // Other answers leave the deck without paying for a full rerank.
        deck:
          status === 'unresolved' && s.pool[gameId]
            ? [s.pool[gameId], ...s.deck.filter((game) => game.id !== gameId)]
            : s.deck.filter((game) => game.id !== gameId),
      }
    })
  }, [])

  const undo = useCallback(() => {
    setState((s) => {
      const last = s.history[s.history.length - 1]
      if (!last) return s

      const statuses = { ...s.statuses }
      const sentiments = { ...s.sentiments }
      if (last.previousStatus === 'unresolved') delete statuses[last.gameId]
      else statuses[last.gameId] = last.previousStatus
      if (last.previousSentiment) sentiments[last.gameId] = last.previousSentiment
      else delete sentiments[last.gameId]

      const game = s.pool[last.gameId]
      const deck = last.previousStatus === 'unresolved'
        ? game && !s.deck.some((g) => g.id === game.id) ? [game, ...s.deck] : s.deck
        : s.deck.filter((g) => g.id !== last.gameId)
      return {
        ...s,
        statuses,
        sentiments,
        history: s.history.slice(0, -1),
        // Only unresolved games belong in the deck. Corrections between
        // answered states must not make the restored game askable again.
        deck,
      }
    })
  }, [])

  const setFilters = useCallback((filters: Filters) => {
    // Filters change what the catalogue query means, so the cursors no longer
    // point anywhere meaningful and the ladder restarts.
    setCursors({})
    setTier(0)
    setExhausted(false)
    setState((s) => ({ ...s, filters }))
  }, [])

  const setPrefs = useCallback((patch: Partial<DisplayPrefs>) => {
    setState((s) => ({ ...s, prefs: { ...s.prefs, ...patch } }))
  }, [])

  const completeCalibration = useCallback((answers: CalibrationAnswer[]) => {
    const fitted = fitViewer(answers)
    setState((s) => {
      // The probes themselves are real answers and belong in the library — the
      // player did just tell us whether they played them.
      const statuses = { ...s.statuses }
      const history = [...s.history]
      for (const a of answers) {
        if (a.played === null) continue
        const status: GameStatus = a.played ? 'played' : 'not_played'
        statuses[a.game.id] = status
        history.push({ gameId: a.game.id, status, previousStatus: 'unresolved', at: Date.now() })
      }
      return {
        ...s,
        onboarded: true,
        calibratedViewer: fitted,
        viewer: fitted,
        statuses,
        history: capHistory(history),
        pool: addToPool(s.pool, answers.map((a) => a.game), mergeGame),
      }
    })
  }, [])

  const skipOnboarding = useCallback(() => {
    setState((s) => ({ ...s, onboarded: true, calibratedViewer: { ...NEUTRAL_VIEWER, calibrated: true } }))
  }, [])

  const addGames = useCallback((games: Game[]) => {
    if (!games.length) return
    setState((s) => ({ ...s, pool: addToPool(s.pool, games, mergeGame) }))
  }, [])

  const dismissRecommendation = useCallback((gameId: string) => {
    setState((s) =>
      s.dismissedRecommendationIds.includes(gameId)
        ? s
        : { ...s, dismissedRecommendationIds: [...s.dismissedRecommendationIds, gameId] },
    )
  }, [])

  const importState = useCallback(
    (
      statuses: Record<string, GameStatus>,
      sentiments: Record<string, Sentiment>,
      history: AnswerRecord[],
      games: Game[],
      dismissedRecommendationIds: string[],
      calibratedViewer: Viewer,
    ) => {
      setState((s) => ({
        ...s,
        statuses,
        history: capHistory(history),
        sentiments,
        dismissedRecommendationIds,
        calibratedViewer,
        pool: addToPool(s.pool, games, mergeGame),
      }))
    },
    [],
  )

  const downloadRecovery = useCallback(async () => {
    const raw = await readKey<unknown>(KEYS.stateBackup)
    if (raw === undefined) return false
    const blob = new Blob([JSON.stringify(raw, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `checkpoint-recovery-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  }, [])

  const reset = useCallback(async () => {
    await clearAll()
    // Reload rather than resetting state in place: half a dozen effects are
    // keyed off cursors and the pool, and unwinding them by hand is a much
    // better source of bugs than starting the app again.
    window.location.reload()
  }, [])

  const dismissError = useCallback(() => setState((s) => ({ ...s, error: null })), [])

  const value: StoreValue = {
    ...state,
    viewer,
    profile,
    offline: isOffline,
    persisted,
    answer,
    undo,
    setFilters,
    setPrefs,
    completeCalibration,
    skipOnboarding,
    addGames,
    dismissRecommendation,
    importState,
    downloadRecovery,
    reset,
    dismissError,
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

function supportsSentiment(status: GameStatus): boolean {
  return (
    status === 'played' ||
    status === 'playing' ||
    status === 'paused' ||
    status === 'dropped' ||
    status === 'completed'
  )
}
