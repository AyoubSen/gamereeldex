import type { CalibrationAnswer, Game, GameStatus, PlatformFamily, Viewer } from '../types'
import { UBIQUITOUS_FAMILIES } from './platforms'

/**
 * Who is doing the recognising.
 *
 * The model has three axes — when they were young, what was in the house, and
 * how far past the mainstream their recognition reaches — and all three are
 * *fitted from answers*, never asked. People answer "have you played this?"
 * reliably and "what kind of games are you into?" badly, so the app only ever
 * asks the first question and derives the rest.
 *
 * Every term this file produces is multiplied by `confidence` at the point of
 * use, so a thin or contradictory fit degrades smoothly back to global-fame
 * ordering rather than guessing hard and being loudly wrong.
 */

export const CURRENT_YEAR = new Date().getFullYear()

/**
 * The peak of the formative window.
 *
 * The film version put this at 18 and the anime one at 16. Games sit younger
 * still, and not by preference — by *access*. A console is bought for a
 * household with a child in it, and the machine that shapes what someone
 * recognises for the rest of their life is the one that was in the living room
 * when they were about ten to fifteen. By the time film's window opens, a
 * gamer's has already closed and reopened on the next generation.
 */
export const PEAK_AGE = 13

/** Below this, "was it any good" stops being separable from "was it anywhere". */
const FAME_ACCLAIM_WEIGHT = 0.18

/**
 * How famous a game is, 0-1.
 *
 * Reach dominates, but acclaim gets a slice so that a critically canonised game
 * with modest sales — Planescape: Torment, Shadow of the Colossus — is not
 * filed alongside genuine obscurity. Those are exactly the titles a deep player
 * recognises and a shallow one does not, so getting them wrong costs the depth
 * axis its resolution.
 */
export function fameOf(g: Pick<Game, 'popularity' | 'rating'>): number {
  const reach = clamp01(g.popularity / 100)
  const acclaim = g.rating > 0 ? clamp01((g.rating - 55) / 45) : 0
  return clamp01(reach * (1 - FAME_ACCLAIM_WEIGHT) + acclaim * FAME_ACCLAIM_WEIGHT)
}

export const obscurityOf = (g: Pick<Game, 'popularity' | 'rating'>) => 1 - fameOf(g)

export const hasSignal = (v?: Viewer): v is Viewer => Boolean(v && v.confidence > 0.05)

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0)

/* ------------------------------------------------------------------- era */

/**
 * How likely this release year is to be inside the player's window.
 *
 * Three regimes:
 *
 *   before ~8    a penalty, but one that fame cancels. Retro canon travels —
 *                Tetris and Super Mario Bros. are recognised by people born
 *                two decades after they shipped, more reliably than film canon
 *                travels, because the games kept being re-released. An obscure
 *                1987 title has no such reach, and that is the difference this
 *                term is measuring.
 *
 *   8 to 30      the window. Triangular around PEAK_AGE rather than a bell,
 *                because the shape does not need to be smooth to rank well and
 *                a triangle has one obvious peak to reason about.
 *
 *   after 30     decays, but never below zero. People keep playing; they just
 *                stop absorbing everything. A negative term here would push a
 *                40-year-old's deck into their childhood and leave it there.
 */
export function eraAffinity(year: number, birthYear: number, fame: number): number {
  if (!year || !birthYear) return 0
  const age = year - birthYear
  const f = clamp01(fame)

  if (age < 8) return -14 * (1 - f)
  if (age <= 30) return 18 - (Math.abs(age - PEAK_AGE) / 15) * 8
  return Math.max(0, 10 - (age - 30) * 0.25)
}

/* -------------------------------------------------------------- platform */

/**
 * Whether the player was ever near the machine this ran on.
 *
 * This replaces the film version's language/market axis, and it is a stronger
 * signal than that ever was: a French film is merely less likely to have
 * reached you, whereas a PS2 exclusive is *impossible* to have played without a
 * PS2. That asymmetry is why the penalty only applies to hard exclusives.
 *
 * A multiplatform release scores neutral no matter what the player owned —
 * having shipped everywhere is precisely what makes it uninformative.
 */
export function platformAffinity(platforms: PlatformFamily[], owned: PlatformFamily[]): number {
  if (!platforms.length || !owned.length) return 0

  const meaningful = platforms.filter((p) => !UBIQUITOUS_FAMILIES.has(p))

  // PC/mobile-only, or nothing but unmapped platforms: everyone has had some
  // exposure, so this says nothing either way.
  if (!meaningful.length) return 0

  if (meaningful.some((p) => owned.includes(p))) return 12

  // A hard exclusive on a line they never owned. Only penalised when the game
  // is genuinely locked to one family — a game on three consoles they happen
  // not to own was still in every shop window they walked past.
  return meaningful.length === 1 ? -10 : -4
}

/* ----------------------------------------------------------------- depth */

/**
 * How far past the mainstream a player's recognition reaches, as a ceiling.
 *
 * The tempting model is a gradient: deep player, prefer obscure games. It is
 * wrong, and wrong in a way that destroys the deck. Depth is a *limit* on what
 * someone could plausibly have encountered, not a taste for the unfamiliar.
 * Rewarding obscurity linearly marches a deep player off the end of the
 * catalogue into games nobody has heard of, where every answer is "no" and the
 * deck stops learning anything.
 *
 * So: a ceiling that rises with depth, a sweet spot sitting *below* the
 * frontier where the interesting questions actually live, and a sharp collapse
 * past it.
 */
export function depthCeiling(depth: number): number {
  return 0.24 + clamp01(depth) * 0.62
}

const SWEET_SPOT = 0.72

export function depthAffinity(obscurity: number, depth: number): number {
  const ceiling = depthCeiling(depth)
  const obsc = clamp01(obscurity)

  if (obsc > ceiling) {
    // Past the frontier recognition falls off a cliff rather than tapering.
    return -34 * (obsc - ceiling)
  }

  // Inside the ceiling, peak at 72% of the way out. Closer than that is a game
  // they certainly know — a wasted question — and further is a coin flip.
  const target = ceiling * SWEET_SPOT
  const spread = Math.max(0.12, ceiling * 0.6)
  return 12 - (Math.abs(obsc - target) / spread) * 12
}

/* --------------------------------------------------------------- fitting */

/**
 * Fit a viewer from the calibration round.
 *
 * Era is a straight vote: every game they played says "I was around
 * PEAK_AGE when this came out". A *negative* on a famous game older than the
 * running estimate votes the other way. Never playing a famous older game is
 * weak evidence that it predates their active window, weighted by fame so an
 * obscure miss cannot move the estimate much.
 *
 * The asymmetry is deliberate and one-directional: "yes" is strong evidence,
 * "no" is weak evidence, and "skipped" is none.
 */
export function fitViewer(answers: CalibrationAnswer[]): Viewer {
  const answered = answers.filter((a) => a.played !== null)
  if (!answered.length) return { ...NEUTRAL }

  /* ---- era */
  let yearSum = 0
  let yearWeight = 0
  for (const a of answered) {
    if (!a.game.year) continue
    if (a.played) {
      yearSum += (a.game.year - PEAK_AGE) * 1
      yearWeight += 1
    }
  }

  let birthYear = yearWeight > 0 ? Math.round(yearSum / yearWeight) : 0

  // Second pass for the negatives, which need the provisional estimate to know
  // which side of it they fall on.
  if (birthYear) {
    for (const a of answered) {
      if (a.played || !a.game.year) continue
      const fame = fameOf(a.game)
      if (fame < 0.5) continue
      if (a.game.year >= birthYear + PEAK_AGE) continue
      const w = fame * 0.6
      yearSum += (a.game.year + 4) * w
      yearWeight += w
    }
    birthYear = Math.round(yearSum / yearWeight)
  }

  /* ---- depth: bracketed, not averaged */
  //
  // Averaging obscurity over the "yes" answers drags a deep player down, because
  // a calibration round is mostly famous games and they say yes to nearly all
  // of them. What actually locates the frontier is the bracket: the most obscure
  // thing they played, against the least obscure thing they did not.
  let floor = 0
  let cap = 1
  for (const a of answered) {
    const obsc = obscurityOf(a.game)
    // A "yes" pushes the floor out: they demonstrably reach at least this far.
    // A "no" pulls the ceiling in. A skip does neither — it is the absence of
    // evidence, and leaving the bracket wide is the honest response to it,
    // which is why a skipped round produces a *less* constrained depth rather
    // than a lower one.
    if (a.played) floor = Math.max(floor, obsc)
    else cap = Math.min(cap, Math.max(obsc, floor + 0.05))
  }
  const depth = clamp01(inverseCeiling((floor + Math.min(cap, floor + 0.35)) / 2))

  /* ---- platforms: whichever families their played answers cluster on */
  const platformHits = new Map<PlatformFamily, number>()
  const platformSeen = new Map<PlatformFamily, number>()
  for (const a of answered) {
    for (const p of a.game.platforms) {
      if (UBIQUITOUS_FAMILIES.has(p)) continue
      platformSeen.set(p, (platformSeen.get(p) ?? 0) + 1)
      if (a.played) platformHits.set(p, (platformHits.get(p) ?? 0) + 1)
    }
  }
  const platforms = [...platformHits.entries()]
    .filter(([p, hits]) => hits / Math.max(1, platformSeen.get(p) ?? 1) > 0.5)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([p]) => p)

  /* ---- confidence */
  //
  // Coverage alone is not enough: someone who answers "yes" to all twelve
  // probes has told us almost nothing, because the fit has no contrast to work
  // with. Balance is what separates an informative round from a compliant one.
  const coverage = Math.min(1, answered.length / 10)
  const yes = answered.filter((a) => a.played).length
  const balance = 1 - Math.abs(yes / answered.length - 0.5) * 2
  const confidence = clamp01(coverage * (0.45 + 0.55 * balance))

  return {
    birthYear: birthYear > 1940 && birthYear < CURRENT_YEAR - 4 ? birthYear : 0,
    platforms,
    depth,
    confidence,
    calibrated: true,
  }
}

const NEUTRAL: Viewer = {
  birthYear: 0,
  platforms: [],
  depth: 0.25,
  confidence: 0,
  calibrated: true,
}

/** `depthCeiling` inverted, so a measured frontier can be stored as a depth. */
const inverseCeiling = (ceiling: number) => clamp01((ceiling - 0.24) / 0.62)

/* ------------------------------------------------------ fit from history */

/**
 * Games newer than this carry no era signal.
 *
 * "Not played" on something released last year means the world has not played
 * it yet, not that it falls outside anyone's window. Including them drags every
 * fit toward the past by however much new material the deck happened to serve.
 */
const FIT_MAX_YEAR = CURRENT_YEAR - 2

/** Below this a bucket's rate is noise, not a measurement. */
const MIN_BUCKET_SAMPLE = 5

export const REFIT_EVERY = 10

function playedAnswer(status: GameStatus | undefined): boolean | undefined {
  if (
    status === 'played' ||
    status === 'playing' ||
    status === 'paused' ||
    status === 'dropped' ||
    status === 'completed'
  ) return true
  if (
    status === 'not_played' ||
    status === 'want_to_play' ||
    status === 'not_interested'
  ) return false
  return undefined
}

/**
 * Continuously refit from the answers the player has actually given.
 *
 * **Rate-based, not count-based**, and this is the single most important
 * decision in the file.
 *
 * The deck controls what gets shown, and the deck is *itself* ordered by the
 * current fit. So counting "how many 1998 games did they say yes to" does not
 * measure the player — it measures how many 1998 games the deck chose to show
 * them, which is a function of the fit being tested. Every pass would confirm
 * the previous pass a little harder, and the deck would collapse onto a single
 * year within a few hundred swipes.
 *
 * A *rate* is immune to that. If the deck shows 200 games from 1998 and 4 from
 * 1985, the yes-rate for each is still a fair estimate of recognition within
 * that year, regardless of how lopsided the exposure was.
 */
export function fitFromHistory(
  games: Game[],
  statuses: Record<string, GameStatus>,
): { viewer: Partial<Viewer>; sample: number } {
  /* ---- era, by five-year bucket */
  const buckets = new Map<number, { yes: number; total: number }>()
  let totalYes = 0
  let total = 0

  for (const g of games) {
    const status = statuses[g.id]
    const played = playedAnswer(status)
    if (played === undefined) continue
    if (!g.year || g.year > FIT_MAX_YEAR) continue

    const bucket = Math.floor(g.year / 5) * 5
    const b = buckets.get(bucket) ?? { yes: 0, total: 0 }
    b.total++
    total++
    if (played) {
      b.yes++
      totalYes++
    }
    buckets.set(bucket, b)
  }

  const out: Partial<Viewer> = {}
  if (total < MIN_BUCKET_SAMPLE * 2) return { viewer: out, sample: total }

  const baseline = totalYes / total

  // Weight each bucket by how far its rate exceeds the player's own baseline.
  // Comparing against their own rate rather than a fixed threshold is what
  // makes this work for both a completionist who says yes to 40% of everything
  // and a casual player who says yes to 6%.
  let weightedYear = 0
  let weight = 0
  for (const [bucket, b] of buckets) {
    if (b.total < MIN_BUCKET_SAMPLE) continue
    const rate = b.yes / b.total
    const lift = rate - baseline
    if (lift <= 0) continue
    // Weight by lift alone — *not* by how many samples the bucket has.
    //
    // A count term here looks like sensible noise-damping and quietly destroys
    // the invariant this whole function exists for. Bucket sizes are set by the
    // deck, the deck is ordered by the fit, so weighting by size feeds the fit
    // back into itself: run the same player through twice as many cards and the
    // fitted year moves, even though nothing about the player changed.
    // `MIN_BUCKET_SAMPLE` already excludes buckets too small to measure.
    weightedYear += (bucket + 2 - PEAK_AGE) * lift
    weight += lift
  }

  if (weight > 0) {
    const fitted = Math.round(weightedYear / weight)
    if (fitted > 1940 && fitted < CURRENT_YEAR - 4) out.birthYear = fitted
  }

  /* ---- depth: walk outward until the rate collapses */
  //
  // Ten obscurity bands from mainstream out. The frontier is the last band
  // where recognition still holds up relative to the player's own baseline —
  // again a rate, again for the same reason.
  const BANDS = 10
  const bands = Array.from({ length: BANDS }, () => ({ yes: 0, total: 0 }))
  for (const g of games) {
    const played = playedAnswer(statuses[g.id])
    if (played === undefined) continue
    const band = Math.min(BANDS - 1, Math.floor(obscurityOf(g) * BANDS))
    bands[band].total++
    if (played) bands[band].yes++
  }

  const collapse = Math.max(baseline * 0.5, 0.05)
  let frontier = 0
  for (let i = 0; i < BANDS; i++) {
    const b = bands[i]
    if (b.total < MIN_BUCKET_SAMPLE) continue
    if (b.yes / b.total < collapse) break
    frontier = (i + 1) / BANDS
  }
  if (frontier > 0) out.depth = inverseCeiling(frontier)

  /* ---- platforms, same rate logic */
  const fam = new Map<PlatformFamily, { yes: number; total: number }>()
  for (const g of games) {
    const played = playedAnswer(statuses[g.id])
    if (played === undefined) continue
    for (const p of g.platforms) {
      if (UBIQUITOUS_FAMILIES.has(p)) continue
      const f = fam.get(p) ?? { yes: 0, total: 0 }
      f.total++
      if (played) f.yes++
      fam.set(p, f)
    }
  }

  const owned = [...fam.entries()]
    .filter(([, f]) => f.total >= MIN_BUCKET_SAMPLE && f.yes / f.total > Math.max(baseline * 1.2, 0.05))
    .sort((a, b) => b[1].yes / b[1].total - a[1].yes / a[1].total || a[0].localeCompare(b[0]))
    .map(([p]) => p)

  if (owned.length) out.platforms = owned

  return { viewer: out, sample: total }
}

/* -------------------------------------------------------------- blending */

/**
 * Hand over from calibration to swipe history, per axis, as the history earns it.
 *
 * Calibration is the unbiased prior: its probes were chosen before anything was
 * known about the player, so nothing about the selection is contaminated by the
 * fit. The swipe history is far larger but biased by exposure, since the deck
 * chose what to show. So calibration leads early and yields gradually rather
 * than being overwritten the moment enough swipes exist.
 */
export function blendViewers(calibrated: Viewer, fit: Partial<Viewer>, sample: number): Viewer {
  const w = Math.min(1, sample / 100)
  if (w === 0) return calibrated

  const birthYear =
    fit.birthYear && calibrated.birthYear
      ? Math.round(calibrated.birthYear * (1 - w) + fit.birthYear * w)
      : (fit.birthYear ?? calibrated.birthYear)

  const depth =
    fit.depth !== undefined ? calibrated.depth * (1 - w) + fit.depth * w : calibrated.depth

  // Platforms are a set, not a scalar — there is no meaningful midpoint between
  // "owned a PlayStation" and "did not". The history's answer replaces the
  // calibration's outright once it has enough behind it, and until then the
  // calibration stands.
  const platforms = fit.platforms?.length && w > 0.35 ? fit.platforms : calibrated.platforms

  return {
    birthYear,
    platforms,
    depth: clamp01(depth),
    // More evidence is more confidence, but it saturates — a thousand swipes is
    // not ten times as trustworthy as a hundred.
    confidence: clamp01(Math.max(calibrated.confidence, 0.35 + w * 0.5)),
    calibrated: calibrated.calibrated,
  }
}
