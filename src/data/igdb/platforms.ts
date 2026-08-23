import type { PlatformFamily } from '../../types'

const IDS_BY_FAMILY: Record<PlatformFamily, number[]> = {
  'nintendo-home': [18, 19, 4, 21, 5, 41, 130],
  'nintendo-handheld': [33, 22, 24, 20, 159, 37],
  playstation: [7, 8, 9, 48, 167, 38, 46],
  xbox: [11, 12, 49, 169],
  sega: [64, 29, 78, 32, 23, 30, 35],
  pc: [6, 14, 3, 13, 16, 15],
  mobile: [34, 39],
  arcade: [52, 80],
  other: [],
}

export function platformIdsForFamilies(families: PlatformFamily[]): number[] {
  return [...new Set(families.flatMap((family) => IDS_BY_FAMILY[family]))]
}

export function familyOfPlatform(platform: { id?: number; name?: string }): PlatformFamily {
  const id = platform.id
  if (id !== undefined) {
    for (const [family, ids] of Object.entries(IDS_BY_FAMILY)) {
      if (ids.includes(id)) return family as PlatformFamily
    }
  }

  const name = platform.name?.toLowerCase() ?? ''
  if (/playstation|ps vita|psp/.test(name)) return 'playstation'
  if (/xbox/.test(name)) return 'xbox'
  if (/game boy|nintendo ds|nintendo 3ds/.test(name)) return 'nintendo-handheld'
  if (/nintendo|wii|switch|super famicom|famicon|nes|snes|gamecube/.test(name)) return 'nintendo-home'
  if (/sega|dreamcast|saturn|genesis|mega drive|game gear/.test(name)) return 'sega'
  if (/windows|linux|mac|dos|amiga|atari st/.test(name)) return 'pc'
  if (/android|ios|mobile/.test(name)) return 'mobile'
  if (/arcade|neo geo/.test(name)) return 'arcade'
  return 'other'
}
