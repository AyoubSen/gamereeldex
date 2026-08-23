import { useCallback, useEffect, useState } from 'react'
import type { CalibrationAnswer, Game } from '../../types'
import { useStore } from '../../store/store'
import { provider } from '../../data/providers'
import { localProvider } from '../../data/providers/local'
import type { CatalogProvider } from '../../data/providers'
import { loadProbes, saveProbes } from '../../data/cache'
import {
  ERA_CELLS,
  ERA_MIN_RATINGS,
  PLATFORM_MIN_RATINGS,
  PLATFORM_PROBE_RANK,
  PROBE_PLATFORMS,
  orderProbes,
} from '../../data/calibration'
import { Banner, Button, Panel, Spinner } from '../primitives'
import { Cover } from '../Cover'

/**
 * Onboarding.
 *
 * Two screens: what the app is, then the calibration round. The round asks
 * about a dozen games and never asks a single question about taste or age —
 * those are what it is *measuring*, and asking directly gets worse answers than
 * inferring does.
 */
export function Onboarding() {
  const [stage, setStage] = useState<'welcome' | 'calibrating'>('welcome')

  if (stage === 'welcome') return <Welcome onStart={() => setStage('calibrating')} />
  return <Calibration />
}

function Welcome({ onStart }: { onStart: () => void }) {
  const { skipOnboarding, error, recoveryAvailable, downloadRecovery } = useStore()

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-8 px-5 py-10">
      <div className="space-y-3">
        <p className="text-sm font-bold tracking-[0.2em] text-accent-500 uppercase">Checkpoint</p>
        <h1 className="text-4xl leading-[1.05] font-bold tracking-tight text-balance">
          Rebuild what you have played.
        </h1>
        <p className="text-base leading-relaxed text-ink-300">
          A deck of games, one at a time. Swipe right for the ones you played, left for the ones you
          never did. It works out the rest.
        </p>
      </div>

      {error && (
        <Banner tone="error">
          <div className="space-y-3">
            <p>{error}</p>
            {recoveryAvailable && (
              <Button size="md" onClick={() => void downloadRecovery()}>
                Download recovery data
              </Button>
            )}
          </div>
        </Banner>
      )}

      <Panel className="space-y-3 text-sm text-ink-300">
        <p className="font-semibold text-ink-100">First, about a dozen questions.</p>
        <p className="leading-relaxed">
          They are not a quiz. Which games you played gives the deck an early sense of your era and
          platforms. You can correct every answer later.
        </p>
      </Panel>

      <div className="space-y-3">
        <Button variant="primary" size="lg" fullWidth onClick={onStart}>
          Start
        </Button>
        <Button variant="ghost" fullWidth onClick={skipOnboarding}>
          Skip — just show me the deck
        </Button>
      </div>
    </div>
  )
}

function Calibration() {
  const { completeCalibration, skipOnboarding } = useStore()
  const [probes, setProbes] = useState<Game[] | null>(null)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<CalibrationAnswer[]>([])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    void (async () => {
      const cached = await loadProbes(provider.id)
      if (cancelled) return
      if (cached?.length) {
        setProbes(cached)
        return
      }

      try {
        let ordered: Game[] = []
        if (provider.online) {
          const timeout = window.setTimeout(() => controller.abort(), 8_000)
          try {
            ordered = await loadProbeSet(provider, controller.signal)
          } finally {
            window.clearTimeout(timeout)
          }
        } else {
          ordered = await loadProbeSet(provider)
        }

        // Calibration should never hold the first session hostage to a remote
        // catalogue. The bundled probes are a complete, immediate fallback.
        if (ordered.length < 5) ordered = await loadProbeSet(localProvider)
        if (cancelled) return

        if (!ordered.length) {
          setFailed(true)
          return
        }

        setProbes(ordered)
        void saveProbes(provider.id, ordered)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [])

  const record = useCallback(
    (played: boolean | null) => {
      if (!probes) return
      const game = probes[index]
      const next = [...answers, { game, played }]
      setAnswers(next)

      if (index + 1 >= probes.length) completeCalibration(next)
      else setIndex(index + 1)
    },
    [probes, index, answers, completeCalibration],
  )

  if (failed) {
    return (
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-6 px-5">
        <Panel className="space-y-3">
          <h1 className="text-lg font-bold">Could not load the questions</h1>
          <p className="text-sm leading-relaxed text-ink-300">
            The games database did not respond. You can start swiping anyway — the deck learns from
            your answers either way, it just takes a little longer to find its feet.
          </p>
        </Panel>
        <Button variant="primary" fullWidth onClick={skipOnboarding}>
          Go to the deck
        </Button>
      </div>
    )
  }

  if (!probes) {
    return (
      <div className="flex min-h-full items-center justify-center">
        <Spinner label="Picking some questions" />
      </div>
    )
  }

  const game = probes[index]
  const progress = ((index + 1) / probes.length) * 100

  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col gap-5 px-5 py-6">
      <div>
        <div className="mb-2 flex items-baseline justify-between text-xs text-ink-400">
          <span>
            {index + 1} of {probes.length}
          </span>
          <button onClick={() => completeCalibration(answers)} className="hover:text-ink-100">
            Skip the rest
          </button>
        </div>
        <div
          className="h-1 w-full overflow-hidden bg-ink-800"
          role="progressbar"
          aria-label="Calibration progress"
          aria-valuemin={1}
          aria-valuemax={probes.length}
          aria-valuenow={index + 1}
        >
          <div
            className="h-full bg-accent-500 transition-[width] duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <h1 className="text-lg font-semibold">Have you played this?</h1>

      <div className="clip-card relative aspect-[3/4] w-full overflow-hidden border border-ink-700 bg-ink-900">
        <Cover game={game} priority className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/70 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-5">
          <p className="text-sm text-ink-300">{game.year || '—'}</p>
          <h2 aria-live="polite" className="text-2xl leading-tight font-bold text-balance text-white">
            {game.name}
          </h2>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" size="lg" onClick={() => record(false)}>
          No
        </Button>
        <Button variant="primary" size="lg" onClick={() => record(true)}>
          Yes
        </Button>
      </div>

      {/* Uncertainty carries no fitting signal. Never hearing of a game is still
          a truthful "No" to the question above. */}
      <button
        onClick={() => record(null)}
        className="tap-48 mx-auto text-sm text-ink-400 hover:text-ink-100"
      >
        Not sure
      </button>
    </div>
  )
}

async function loadProbe(
  source: CatalogProvider,
  request: Parameters<typeof provider.getProbe>[0],
): Promise<Game | undefined> {
  if (request.signal?.aborted) return undefined
  try {
    const game = await source.getProbe(request)
    // Keep one browser session under IGDB's four-request-per-second limit.
    if (source.online) await new Promise((resolve) => setTimeout(resolve, 275))
    return game
  } catch {
    if (source.online && !request.signal?.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 275))
    }
    return undefined
  }
}

async function loadProbeSet(source: CatalogProvider, signal?: AbortSignal): Promise<Game[]> {
  const eraProbes: (Game | undefined)[] = []
  for (const cell of ERA_CELLS) {
    if (signal?.aborted) break
    eraProbes.push(
      await loadProbe(source, {
        yearFrom: cell.from,
        yearTo: cell.to,
        minRatingCount: ERA_MIN_RATINGS,
        signal,
      }),
    )
  }

  const platformProbes: (Game | undefined)[] = []
  for (const family of PROBE_PLATFORMS) {
    if (signal?.aborted) break
    platformProbes.push(
      await loadProbe(source, {
        yearFrom: 1990,
        yearTo: new Date().getFullYear() - 2,
        platforms: [family],
        rank: PLATFORM_PROBE_RANK,
        minRatingCount: PLATFORM_MIN_RATINGS,
        signal,
      }),
    )
  }

  return orderProbes(
    eraProbes.filter((game): game is Game => Boolean(game)),
    platformProbes.filter((game): game is Game => Boolean(game)),
  )
}
