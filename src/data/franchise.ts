import type { Game, GameStatus } from '../types'

/**
 * Franchise clustering.
 *
 * RAWG has no franchise or collection field on its list results — the only
 * route to one is a per-game `/games/{id}/game-series` request, which is a
 * round trip per card and cannot be afforded on a deck that pages forty at a
 * time. So the series is *inferred from the name*.
 *
 * This is the clearest quality cost of RAWG over IGDB, and it is worth being
 * honest about what the heuristic does and does not catch. It gets the cases
 * that matter most for the deck — the numbered and subtitled runs that would
 * otherwise dominate a session ("Assassin's Creed II", "Assassin's Creed:
 * Odyssey", "Assassin's Creed Valhalla" all collapse to one key). It misses
 * series whose entries are named differently (Fallout and Wasteland, Zelda's
 * subtitle-only titles), and it will occasionally join two unrelated games that
 * share a first word.
 *
 * Both failure modes are cheap: a miss means one repeated franchise in a
 * session, and a false join means one slightly-too-diverse deck. Neither breaks
 * anything, which is what makes a heuristic acceptable here.
 *
 * Ordering within a series is inferred from release year, which is right often
 * enough to be worth having — where it is wrong (a prequel released later) the
 * cost is one slightly worse question.
 */

/** Beyond this a "franchise" is a publisher's back catalogue, not a series. */
const MAX_CLUSTER = 25

export interface Cluster {
  franchise: string
  games: Game[]
}

/* ------------------------------------------------------ name-based series */

/** Editions and re-releases are the same entry, not a new one. */
const EDITION =
  /\b(remastered|remake|definitive|complete|goty|game of the year|enhanced|redux|deluxe|anniversary|collection|trilogy)\b.*$/i

/** Pure entry markers — "2", "III", "HD". Never part of a series name. */
const ENTRY_TOKEN = /^(?:\d{1,2}|[ivxlc]{1,6}|hd)$/i

/** Leading articles carry no identity and only shift the prefix window. */
const LEADING_ARTICLE = /^(?:the|a|an)$/

/** How many meaningful words identify a series. */
const PREFIX_WORDS = 2

/**
 * A stable key for the series a game probably belongs to.
 *
 * Works on the *leading words* rather than on the whole title, because RAWG
 * titles vary in every other position: "Assassin's Creed II", "Assassin's Creed
 * IV: Black Flag" and "Assassin's Creed Valhalla" agree on nothing except the
 * first two words. Matching a cleaned full title catches the first two and
 * misses the third, which is the common case for modern series that dropped
 * numbering.
 *
 * Steps: strip the subtitle, edition noise and punctuation; drop a leading
 * article so "The Witcher" and "Witcher" agree; drop pure entry markers; keep
 * the first two remaining words.
 *
 * Known misses, all cheap: series whose entries share no leading words
 * (Fallout/Wasteland), and occasional false joins where two unrelated games
 * open the same way ("The Legend of Zelda" and "The Legend of Dragoon" both key
 * on `legend of`). A miss means one repeated franchise in a session; a false
 * join means one slightly-too-diverse deck. Neither breaks anything, which is
 * what makes the heuristic acceptable where a per-game API request is not.
 */
export function seriesKey(name: string): string | null {
  let cleaned = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

  const cut = cleaned.search(/[:–—]| - /)
  if (cut > 0) cleaned = cleaned.slice(0, cut)

  const words = cleaned
    .replace(EDITION, '')
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean)

  if (words[0] && LEADING_ARTICLE.test(words[0])) words.shift()

  const meaningful = words.filter((w) => !ENTRY_TOKEN.test(w))
  if (!meaningful.length) return null

  const key = meaningful.slice(0, PREFIX_WORDS).join(' ')

  // A key this short is either a stopword or too generic to be identity, and
  // the cost of a bad key is joining unrelated games.
  if (key.length < 3) return null
  if (/^(the|a|an|super|new|my|of|and)$/.test(key)) return null

  return key
}

/**
 * Fill in `franchise` from the name for records that arrived without one.
 *
 * Only applied where two or more games share a key — a series of one is not a
 * series, and stamping every game with its own unique franchise would make the
 * deck's franchise penalty fire on nothing while making the recommender's
 * whole-franchise exclusion hide a game from itself.
 */
export function inferFranchises(games: Game[]): Game[] {
  const counts = new Map<string, number>()
  for (const g of games) {
    if (g.franchise) continue
    const key = seriesKey(g.name)
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  return games.map((g) => {
    if (g.franchise) return g
    const key = seriesKey(g.name)
    if (!key || (counts.get(key) ?? 0) < 2) return g
    return { ...g, franchise: key }
  })
}

/**
 * Group a pool by franchise and stamp each game with its position.
 *
 * Returns a new array; the input is not mutated, because the pool is shared
 * state and a ranking pass that quietly rewrote it would make the deck depend
 * on how many times it had been ranked.
 */
export function withFranchiseOrder(games: Game[]): Game[] {
  const groups = new Map<string, Game[]>()
  for (const g of games) {
    if (!g.franchise) continue
    const list = groups.get(g.franchise) ?? []
    list.push(g)
    groups.set(g.franchise, list)
  }

  const order = new Map<string, number>()
  for (const [name, list] of groups) {
    // An oversized group — "Nintendo", "Sonic the Hedgehog" with every spin-off
    // and re-release — is a clustering failure, not a series. Ordering it would
    // block most of it behind a first entry nobody is going to be asked about.
    if (list.length > MAX_CLUSTER) continue
    if (list.length < 2) continue

    const sorted = [...list].sort(
      (a, b) => (a.year || 9999) - (b.year || 9999) || a.id.localeCompare(b.id),
    )
    sorted.forEach((g, i) => order.set(g.id, i))
    void name
  }

  return games.map((g) => {
    const i = order.get(g.id)
    return i === undefined ? g : { ...g, franchiseOrder: i }
  })
}

export function clustersOf(games: Game[]): Cluster[] {
  const groups = new Map<string, Game[]>()
  for (const g of games) {
    if (!g.franchise) continue
    const list = groups.get(g.franchise) ?? []
    list.push(g)
    groups.set(g.franchise, list)
  }
  return [...groups.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([franchise, list]) => ({
      franchise,
      games: [...list].sort((a, b) => (a.year || 9999) - (b.year || 9999)),
    }))
    .sort((a, b) => b.games.length - a.games.length || a.franchise.localeCompare(b.franchise))
}

/**
 * Every franchise the player has already answered anything about.
 *
 * Used by the recommender to exclude whole series: suggesting Portal 2 to
 * someone who played Portal is a reminder, not a recommendation, and the same
 * is true of the eleventh Assassin's Creed.
 */
export function answeredFranchises(
  games: Game[],
  statuses: Record<string, GameStatus>,
): Set<string> {
  const out = new Set<string>()
  for (const g of games) {
    if (!g.franchise) continue
    const s = statuses[g.id] ?? 'unresolved'
    if (s !== 'unresolved') out.add(g.franchise)
  }
  return out
}
