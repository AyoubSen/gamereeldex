import type { Game, GameStatus, PlatformFamily, Sentiment } from '../types'

/** Presentation helpers. No scoring, no data access — just how things read. */

export const STATUS_META: Record<
  Exclude<GameStatus, 'unresolved'>,
  { label: string; short: string; description: string; color: string; verb: string; key: string }
> = {
  played: {
    label: 'Played some',
    short: 'Played',
    description: 'Played part of it; no decision about continuing.',
    color: 'var(--color-played)',
    verb: 'Mark as played',
    key: '→',
  },
  want_to_play: {
    label: 'Want to play',
    short: 'Want',
    description: 'Haven\'t started it, but plan to.',
    color: 'var(--color-want)',
    verb: 'Mark as want to play',
    key: '↑',
  },
  playing: {
    label: 'Playing now',
    short: 'Playing',
    description: 'Actively playing it now.',
    color: 'var(--color-playing)',
    verb: 'Mark as playing now',
    key: '',
  },
  paused: {
    label: 'Paused',
    short: 'Paused',
    description: 'Taking a break and plan to return.',
    color: 'var(--color-paused)',
    verb: 'Mark as paused',
    key: '',
  },
  dropped: {
    label: 'Dropped',
    short: 'Dropped',
    description: 'Stopped and don\'t plan to continue.',
    color: 'var(--color-dropped)',
    verb: 'Mark as dropped',
    key: '',
  },
  completed: {
    label: 'Completed',
    short: 'Completed',
    description: 'Finished the game.',
    color: 'var(--color-completed)',
    verb: 'Mark as completed',
    key: '',
  },
  not_interested: {
    label: 'Not interested',
    short: 'No interest',
    description: 'Haven\'t played it and don\'t want to.',
    color: 'var(--color-not-interested)',
    verb: 'Mark as not interested',
    key: '',
  },
  unsure: {
    label: 'Not sure',
    short: 'Not sure',
    description: 'Not sure whether you\'ve played it.',
    color: 'var(--color-unsure)',
    verb: 'Not sure if you played it',
    key: '?',
  },
  not_played: {
    label: 'Not played yet',
    short: 'Not played',
    description: 'Haven\'t played it yet; no judgment about interest.',
    color: 'var(--color-not-played)',
    verb: 'Mark as not played yet',
    key: '←',
  },
}

export const SENTIMENT_META: Record<
  Sentiment,
  { label: string; color: string }
> = {
  loved: { label: 'Loved', color: 'var(--color-loved)' },
  liked: { label: 'Liked', color: 'var(--color-liked)' },
  mixed: { label: 'Mixed', color: 'var(--color-mixed)' },
  disliked: { label: 'Disliked', color: 'var(--color-disliked)' },
}

export const statusLabel = (s: GameStatus) =>
  s === 'unresolved' ? 'Unanswered' : STATUS_META[s].label

export const PLATFORM_LABEL: Record<PlatformFamily, string> = {
  'nintendo-home': 'Nintendo',
  'nintendo-handheld': 'Nintendo handheld',
  playstation: 'PlayStation',
  xbox: 'Xbox',
  sega: 'Sega',
  pc: 'PC',
  mobile: 'Mobile',
  arcade: 'Arcade',
  other: 'Other',
}

export const yearLabel = (g: Game) => (g.year ? String(g.year) : '—')

export function platformSummary(g: Game): string {
  if (g.platformLabels.length <= 3) return g.platformLabels.join(', ')
  return `${g.platformLabels.slice(0, 3).join(', ')} +${g.platformLabels.length - 3}`
}

/* ---------------------------------------------------------------- colour */

const ACCENT = '#7cf03d'

// Every entry clears WCAG AA against the app's darkest surfaces while staying
// quieter than the phosphor accent. Hashing picks a color; it never invents one.
const GAME_TINTS = [
  '#72b7d9',
  '#d58a61',
  '#b99ae8',
  '#63c5a5',
  '#d6a75f',
  '#d77f9f',
  '#89a9e8',
  '#9fba6a',
] as const

/**
 * A deterministic gradient for a game with no cover art.
 *
 * Hashed from the id, so the same game always gets the same one and a card does
 * not change appearance between sessions. This matters more here than it looks:
 * offline mode has no cover art at all, so this fallback *is* the deck's visual
 * identity in that mode and has to look chosen rather than missing.
 */
export function placeholderGradient(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360
  return `linear-gradient(135deg, hsl(${h} 20% 16%), hsl(${(h + 45) % 360} 24% 9%))`
}

/** A contrast-safe per-game accent, stable without a color field. */
export function tintOf(g: Pick<Game, 'id'>): string {
  let h = 0
  for (let i = 0; i < g.id.length; i++) h = (h * 31 + g.id.charCodeAt(i)) >>> 0
  return GAME_TINTS[h % GAME_TINTS.length]
}

export function alpha(color: string, a: number): string {
  if (color.startsWith('hsl(')) return color.replace('hsl(', 'hsla(').replace(')', ` / ${a})`)
  const n = parseInt(color.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

export const accentAlpha = (a: number) => alpha(ACCENT, a)
