import type { Game } from '../../types'
import { LOCAL_CATALOGUE } from './catalogue'
import type { CatalogProvider, DiscoveryRequest, Page, ProbeRequest } from './types'

/**
 * The offline catalogue, behind the same interface as IGDB.
 *
 * Sorted by reach and paged, so it exercises the same discovery walk the live
 * provider does rather than shortcutting to "return everything". The pool is
 * small enough that it runs out quickly, which makes it a useful case for the
 * exhaustion path — that path is otherwise only reachable after thousands of
 * live cards.
 */

const PAGE = 40

export const localProvider: CatalogProvider = {
  id: 'local',
  tierCount: 1,
  online: false,

  async getDiscoveryPage(req: DiscoveryRequest): Promise<Page> {
    const { filters, offset } = req

    const matching = LOCAL_CATALOGUE.filter((g) => {
      if (g.year && (g.year < filters.yearFrom || g.year > filters.yearTo)) return false
      if (filters.genres.length && !g.genres.some((x) => filters.genres.includes(x))) return false
      if (filters.platforms.length && !g.platforms.some((p) => filters.platforms.includes(p)))
        return false
      return true
    }).sort((a, b) => b.popularity - a.popularity || a.id.localeCompare(b.id))

    const nextOffset = offset + PAGE

    return {
      items: matching.slice(offset, nextOffset),
      tier: 0,
      nextOffset,
      tierExhausted: nextOffset >= matching.length,
    }
  },

  async search(query: string): Promise<Game[]> {
    const term = query.trim().toLowerCase()
    if (term.length < 2) return []
    return LOCAL_CATALOGUE.filter(
      (g) => g.name.toLowerCase().includes(term) || g.franchise?.toLowerCase().includes(term),
    )
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, 20)
  },

  async getByIds(ids: string[]): Promise<Game[]> {
    const want = new Set(ids)
    return LOCAL_CATALOGUE.filter((g) => want.has(g.id))
  },

  async getSuggested(): Promise<Game[]> {
    return []
  },

  async getProbe(req: ProbeRequest): Promise<Game | undefined> {
    const matching = LOCAL_CATALOGUE.filter((g) => {
      if (g.year < req.yearFrom || g.year > req.yearTo) return false
      if (req.platforms?.length && !g.platforms.some((p) => req.platforms!.includes(p))) return false
      if (req.platforms?.length === 1) {
        if (g.platforms.some((platform) => platform !== req.platforms![0])) return false
      }
      return true
    }).sort((a, b) => b.popularity - a.popularity || a.id.localeCompare(b.id))

    if (!matching.length) return undefined
    // Clamped rather than allowed to miss. With ~130 games a platform cell may
    // hold fewer entries than the requested rank, and a worse probe is better
    // than a dropped calibration question.
    return matching[Math.min(req.rank ?? 0, matching.length - 1)]
  },
}
