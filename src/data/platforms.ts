import type { PlatformFamily } from '../types'

export const FAMILY_LABEL: Record<PlatformFamily, string> = {
  'nintendo-home': 'Nintendo console',
  'nintendo-handheld': 'Nintendo handheld',
  playstation: 'PlayStation',
  xbox: 'Xbox',
  sega: 'Sega',
  pc: 'PC',
  mobile: 'Mobile',
  arcade: 'Arcade',
  other: 'Other',
}

export const UBIQUITOUS_FAMILIES = new Set<PlatformFamily>(['pc', 'mobile', 'other', 'arcade'])
