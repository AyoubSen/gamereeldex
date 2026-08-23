/** Live checks against the deployed IGDB gateway. Intentionally not run in CI. */

import { env, exit } from 'node:process'

const BASE = (env.VITE_IGDB_API_URL ?? '').replace(/\/$/, '')
const currentYear = new Date().getUTCFullYear()
if (!BASE) {
  console.error('Set VITE_IGDB_API_URL to the deployed Worker URL first.')
  exit(1)
}

interface GameRow {
  id: number
  name?: string
  cover?: { image_id?: string }
  genres?: { name?: string }[]
  themes?: { name?: string }[]
  franchises?: { name?: string }[]
  collections?: { name?: string }[]
  involved_companies?: { developer?: boolean; company?: { name?: string } }[]
}

interface GatewayResponse {
  data: GameRow[]
  meta: { count: number }
}

let passed = 0
let failed = 0

function check(label: string, condition: boolean, detail: string): void {
  const status = condition ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m'
  console.log(`  ${status} ${label} - ${detail}`)
  if (condition) passed++
  else failed++
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${BASE}${path}`)
  if (!response.ok) throw new Error(`${path} returned ${response.status}`)
  return (await response.json()) as T
}

console.log('\nCheckpoint IGDB gateway verification\n')

const health = await get<{ ok?: boolean }>('/health')
check('gateway health', health.ok === true, `${BASE}/health`)

const page = await get<GatewayResponse>(
  `/v1/games/discover?limit=20&offset=0&sort=popular&yearFrom=1980&yearTo=${currentYear}`,
)
check('discovery', page.data.length === 20, `${page.data.length} rows`)
check('identity', page.data.every((game) => game.id > 0 && game.name), 'all rows have id and name')
check('covers', page.data.every((game) => game.cover?.image_id), 'all discovery rows have covers')
check(
  'taste metadata',
  page.data.some((game) => game.themes?.length) && page.data.some((game) => game.genres?.length),
  'genres and themes are present',
)
check(
  'rich metadata',
  page.data.some((game) => game.franchises?.length || game.collections?.length) &&
    page.data.some((game) => game.involved_companies?.some((company) => company.developer)),
  'franchise/collection and developer data are present',
)

const firstIds = page.data.slice(0, 3).map((game) => game.id)
const lookup = await get<GatewayResponse>(`/v1/games/by-ids?ids=${firstIds.join(',')}`)
check(
  'ordered lookup',
  lookup.data.map((game) => game.id).join(',') === firstIds.join(','),
  `${lookup.data.length} rows returned in requested order`,
)

const probe = await get<GatewayResponse>(
  '/v1/games/probe?limit=1&offset=0&yearFrom=1995&yearTo=2000&minRatingCount=100',
)
check('calibration probe', probe.data.length === 1, probe.data[0]?.name ?? 'no result')

const search = await get<GatewayResponse>('/v1/games/search?q=zelda&limit=5')
check('search', search.data.length > 0, `${search.data.length} results for Zelda`)

const imageId = page.data[0]?.cover?.image_id
if (imageId) {
  const image = await fetch(`https://images.igdb.com/igdb/image/upload/t_cover_big/${imageId}.jpg`)
  check(
    'cover CDN',
    image.ok && image.headers.get('content-type')?.startsWith('image/') === true,
    `${image.status} ${image.headers.get('content-type') ?? ''}`,
  )
}

console.log(`\n${passed} passed, ${failed} failed.\n`)
if (failed) exit(1)
