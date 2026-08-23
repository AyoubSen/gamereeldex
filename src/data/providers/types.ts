import type { Filters, Game, PlatformFamily } from '../../types'

/**
 * The only surface the app uses to reach a catalogue.
 *
 * Both the IGDB provider and the bundled offline one implement it, so no screen
 * ever branches on which is active — the offline mode is a different catalogue,
 * not a different app.
 *
 * Anything that reaches a component goes through `Game`, so provider response
 * fields remain contained in one data directory.
 */

export interface Page {
  items: Game[]
  /** The tier this page came from. */
  tier: number
  /** Where the next request into this tier should start. */
  nextOffset: number
  /**
   * True when this specific tier has no further pages. Emphatically *not* a
   * statement about the catalogue as a whole where a provider has more than one
   * tier.
   */
  tierExhausted: boolean
}

export interface DiscoveryRequest {
  filters: Filters
  /**
   * Index into the provider's fame ladder. RAWG has one continuous ladder
   * (page depth *is* fame, since results are ordered by how many people have
   * the game), so this is always 0 there.
   */
  tier: number
  offset: number
  signal?: AbortSignal
}

export interface ProbeRequest {
  yearFrom: number
  yearTo: number
  platforms?: PlatformFamily[]
  /** How far down the result list to reach. See `PLATFORM_PROBE_RANK`. */
  rank?: number
  minRatingCount?: number
  signal?: AbortSignal
}

export interface CatalogProvider {
  readonly id: 'igdb' | 'local'
  /** How many rungs the fame ladder has. */
  readonly tierCount: number
  /** Whether this provider can reach beyond what is already loaded. */
  readonly online: boolean

  getDiscoveryPage(req: DiscoveryRequest): Promise<Page>
  search(query: string, signal?: AbortSignal): Promise<Game[]>
  getByIds(ids: string[], signal?: AbortSignal): Promise<Game[]>
  /** Resolve provider-native similar-game links for a small set of seeds. */
  getSuggested(gameIds: string[], signal?: AbortSignal): Promise<Game[]>
  /** One game matching the cell, or undefined if the cell is empty. */
  getProbe(req: ProbeRequest): Promise<Game | undefined>
}
