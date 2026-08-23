import type { Game, PlatformFamily } from '../types'

/**
 * Choosing the calibration probes.
 *
 * Twelve questions to locate someone in time and in hardware. The selection is
 * the whole trick — a badly chosen probe is not merely uninformative, it is
 * *actively* misleading, because the fit cannot tell "everyone knows this" from
 * "this person knows this".
 */

/**
 * One probe per console generation.
 *
 * Generations rather than even decades, because that is how the medium's
 * history is actually shaped: 1996 and 1999 belong together in a way 1999 and
 * 2001 do not. The boundaries are hardware launches, so a "yes" places the
 * player against a machine rather than against a date.
 */
export const ERA_CELLS: { label: string; from: number; to: number }[] = [
  { label: '8-bit', from: 1983, to: 1990 },
  { label: '16-bit', from: 1991, to: 1995 },
  { label: 'PS1 / N64', from: 1996, to: 1999 },
  { label: 'PS2 / GameCube', from: 2000, to: 2005 },
  { label: 'Xbox 360 / PS3 / Wii', from: 2006, to: 2012 },
  { label: 'PS4 / Xbox One', from: 2013, to: 2018 },
  { label: 'Current', from: 2019, to: new Date().getFullYear() - 2 },
]

/**
 * The families worth probing for ownership.
 *
 * Only the ones someone can meaningfully claim to have owned appear here — a PC
 * probe would tell us nothing, since a "no" is as likely to mean "I have a PC
 * and skipped that one" as anything about hardware.
 *
 * Sega is included despite being long dead precisely *because* it is: a yes on
 * a Mega Drive exclusive is one of the sharpest age-and-household signals
 * available, in a way no current platform can match.
 */
export const PROBE_PLATFORMS: PlatformFamily[] = [
  'playstation',
  'nintendo-home',
  'xbox',
  'sega',
]

/**
 * How far down the list a platform probe reaches.
 *
 * **Not zero, and this is the single most important number in the file.**
 *
 * The top-rated PlayStation exclusive is always the global crossover — Metal
 * Gear Solid, The Last of Us, God of War. Those are recognised by people who
 * have never owned the console in their lives, so a "yes" tells the model
 * nothing at all while looking like strong evidence. Reaching down to rank
 * seven finds a game that is famous *within* the platform and invisible outside
 * it, which is the only kind of probe that can actually separate an owner from
 * a non-owner.
 *
 * The same logic is why the era probes *do* use rank 0: there, universal
 * recognition within the era is exactly what is being tested.
 */
export const PLATFORM_PROBE_RANK = 7

/** Era probes need to be famous; platform probes need to be famous *locally*. */
export const ERA_MIN_RATINGS = 200
export const PLATFORM_MIN_RATINGS = 120

/** Probes describe the shape of the medium's history; they need not be fresh. */
export const PROBE_TTL_MS = 1000 * 60 * 60 * 24 * 30

/**
 * Order the probes for asking.
 *
 * Era probes first and oldest-last: opening on something from the player's
 * likely childhood is a better first question than opening on 1985, which for
 * most people is a guaranteed "no" and reads as the app having misjudged them
 * before they have answered anything.
 */
export function orderProbes(era: Game[], platform: Game[]): Game[] {
  const byRecent = [...era].sort((a, b) => b.year - a.year)

  // Interleave so the round does not feel like two separate quizzes, and so an
  // abandoned round still leaves at least one probe of each kind.
  const out: Game[] = []
  let e = 0
  let p = 0
  while (e < byRecent.length || p < platform.length) {
    if (e < byRecent.length) out.push(byRecent[e++])
    if (e < byRecent.length) out.push(byRecent[e++])
    if (p < platform.length) out.push(platform[p++])
  }

  // A duplicate probe wastes a question and double-counts its evidence.
  const seen = new Set<string>()
  return out.filter((g) => (seen.has(g.id) ? false : (seen.add(g.id), true)))
}
