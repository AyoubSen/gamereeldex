import { hasGateway } from '../igdb/client'
import { igdbProvider } from './igdb'
import { localProvider } from './local'
import type { CatalogProvider } from './types'

/**
 * Which catalogue is in play.
 *
 * Decided once, at module load, from whether a gateway URL is configured. Screens
 * never branch on this — that is the entire point of the interface — but the
 * settings screen shows it, because "why is my pool only 130 games" deserves an
 * answer that is visible without opening the console.
 */
// UI smoke tests deliberately exercise the complete offline flow. A developer's
// local `.env` must not turn those deterministic tests into live network calls.
const useGateway = hasGateway && import.meta.env.MODE !== 'test'

export const provider: CatalogProvider = useGateway ? igdbProvider : localProvider

export const isOffline = !useGateway

export type { CatalogProvider, DiscoveryRequest, Page, ProbeRequest } from './types'
export { LOCAL_CATALOGUE } from './catalogue'
