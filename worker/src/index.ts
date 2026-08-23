interface Env {
  TWITCH_CLIENT_ID: string
  TWITCH_CLIENT_SECRET: string
  ALLOWED_ORIGINS: string
}

interface TokenResponse {
  access_token: string
  expires_in: number
}

interface TokenCache {
  clientId: string
  value: string
  expiresAt: number
}

interface PendingToken {
  clientId: string
  promise: Promise<string>
}

interface IgdbGame {
  id: number
  [key: string]: unknown
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

const TWITCH_TOKEN_URL = 'https://id.twitch.tv/oauth2/token'
const IGDB_GAMES_URL = 'https://api.igdb.com/v4/games'
const MAX_LIMIT = 50
const MAX_OFFSET = 5_000
const DEFAULT_GAME_TYPES = [0, 8, 9, 10, 11]

// These are current Game endpoint fields; deprecated category/collection fields
// are deliberately not requested.
const GAME_FIELDS = [
  'id',
  'name',
  'slug',
  'summary',
  'storyline',
  'first_release_date',
  'total_rating',
  'total_rating_count',
  'rating',
  'rating_count',
  'cover.id',
  'cover.image_id',
  'cover.width',
  'cover.height',
  'genres.id',
  'genres.name',
  'genres.slug',
  'themes.id',
  'themes.name',
  'themes.slug',
  'platforms.id',
  'platforms.name',
  'platforms.abbreviation',
  'franchises.id',
  'franchises.name',
  'collections.id',
  'collections.name',
  'involved_companies.id',
  'involved_companies.developer',
  'involved_companies.publisher',
  'involved_companies.company.id',
  'involved_companies.company.name',
  'similar_games',
  'game_type.id',
  'game_type.type',
].join(',')

const ROUTES = new Set([
  '/health',
  '/v1/games/discover',
  '/v1/games/search',
  '/v1/games/by-ids',
  '/v1/games/probe',
])

let tokenCache: TokenCache | undefined
let pendingToken: PendingToken | undefined

function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers)
  responseHeaders.set('Content-Type', 'application/json; charset=utf-8')
  responseHeaders.set('X-Content-Type-Options', 'nosniff')
  return new Response(JSON.stringify(body), { status, headers: responseHeaders })
}

function allowedOrigin(origin: string, env: Env): boolean {
  return (env.ALLOWED_ORIGINS ?? '').split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .some((value) => value === origin)
}

function corsHeaders(origin: string | null, env: Env): Headers {
  const headers = new Headers({ Vary: 'Origin' })
  if (origin && allowedOrigin(origin, env)) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'Content-Type')
    headers.set('Access-Control-Max-Age', '86400')
  }
  return headers
}

function assertConfigured(env: Env): void {
  if (!env.TWITCH_CLIENT_ID?.trim() || !env.TWITCH_CLIENT_SECRET?.trim()) {
    throw new HttpError(500, 'configuration_error', 'IGDB credentials are not configured')
  }
}

function assertParams(params: URLSearchParams, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed)
  for (const key of new Set(params.keys())) {
    if (!allowedSet.has(key)) {
      throw new HttpError(400, 'invalid_query', `Unknown query parameter: ${key}`)
    }
    if (params.getAll(key).length !== 1) {
      throw new HttpError(400, 'invalid_query', `Query parameter must appear once: ${key}`)
    }
  }
}

function integerParam(
  params: URLSearchParams,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = params.get(name)
  if (raw === null) return fallback
  if (!/^\d+$/.test(raw)) {
    throw new HttpError(400, 'invalid_query', `${name} must be an integer`)
  }
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new HttpError(400, 'invalid_query', `${name} must be between ${min} and ${max}`)
  }
  return value
}

function idListParam(
  params: URLSearchParams,
  name: string,
  options: { required?: boolean; fallback?: number[]; maxItems?: number; allowZero?: boolean } = {},
): number[] {
  const raw = params.get(name)
  if (raw === null || raw.trim() === '') {
    if (options.required) {
      throw new HttpError(400, 'invalid_query', `${name} is required`)
    }
    return options.fallback ?? []
  }

  const parts = raw.split(',')
  const maxItems = options.maxItems ?? 20
  const idPattern = options.allowZero ? /^(0|[1-9]\d*)$/ : /^[1-9]\d*$/
  if (parts.length > maxItems || parts.some((part) => !idPattern.test(part))) {
    throw new HttpError(
      400,
      'invalid_query',
      `${name} must contain at most ${maxItems} comma-separated ${options.allowZero ? 'non-negative' : 'positive'} integers`,
    )
  }

  const values = parts.map(Number)
  if (values.some((value) => !Number.isSafeInteger(value))) {
    throw new HttpError(400, 'invalid_query', `${name} contains an invalid ID`)
  }
  return [...new Set(values)]
}

function optionalYear(params: URLSearchParams, name: string): number | undefined {
  if (!params.has(name)) return undefined
  return integerParam(params, name, 0, 1950, new Date().getUTCFullYear() + 2)
}

function startOfYear(year: number): number {
  return Math.floor(Date.UTC(year, 0, 1) / 1_000)
}

function commonFilters(params: URLSearchParams, requireCover: boolean): string[] {
  const yearFrom = optionalYear(params, 'yearFrom')
  const yearTo = optionalYear(params, 'yearTo')
  if (yearFrom !== undefined && yearTo !== undefined && yearFrom > yearTo) {
    throw new HttpError(400, 'invalid_query', 'yearFrom must not be after yearTo')
  }

  const genreIds = idListParam(params, 'genreIds')
  const themeIds = idListParam(params, 'themeIds')
  const platformIds = idListParam(params, 'platformIds', { maxItems: 50 })
  const excludePlatformIds = idListParam(params, 'excludePlatformIds', { maxItems: 50 })
  const gameTypeIds = idListParam(params, 'gameTypeIds', {
    fallback: DEFAULT_GAME_TYPES,
    maxItems: 15,
    allowZero: true,
  })

  const filters = ['version_parent = null', `game_type = (${gameTypeIds.join(',')})`]
  if (requireCover) filters.push('cover != null')
  if (yearFrom !== undefined) filters.push(`first_release_date >= ${startOfYear(yearFrom)}`)
  if (yearTo !== undefined) filters.push(`first_release_date < ${startOfYear(yearTo + 1)}`)
  if (genreIds.length) filters.push(`genres = (${genreIds.join(',')})`)
  if (themeIds.length) filters.push(`themes = (${themeIds.join(',')})`)
  if (platformIds.length) filters.push(`platforms = (${platformIds.join(',')})`)
  if (excludePlatformIds.length) filters.push(`platforms != (${excludePlatformIds.join(',')})`)
  return filters
}

function pageParams(params: URLSearchParams, defaultLimit: number): { limit: number; offset: number } {
  return {
    limit: integerParam(params, 'limit', defaultLimit, 1, MAX_LIMIT),
    offset: integerParam(params, 'offset', 0, 0, MAX_OFFSET),
  }
}

function buildDiscoverQuery(params: URLSearchParams): { query: string; limit: number; offset: number } {
  assertParams(params, [
    'limit',
    'offset',
    'sort',
    'yearFrom',
    'yearTo',
    'genreIds',
    'themeIds',
    'platformIds',
    'gameTypeIds',
  ])
  const { limit, offset } = pageParams(params, 24)
  const sort = params.get('sort') ?? 'popular'
  const sortFields: Record<string, string> = {
    popular: 'total_rating_count desc',
    rated: 'total_rating desc',
    recent: 'first_release_date desc',
  }
  if (!sortFields[sort]) {
    throw new HttpError(400, 'invalid_query', 'sort must be popular, rated, or recent')
  }
  const filters = commonFilters(params, true)
  if (sort === 'rated') filters.push('total_rating_count >= 5')

  return {
    query: `fields ${GAME_FIELDS}; where ${filters.join(' & ')}; sort ${sortFields[sort]}; limit ${limit}; offset ${offset};`,
    limit,
    offset,
  }
}

function buildSearchQuery(params: URLSearchParams): { query: string; limit: number; offset: number } {
  assertParams(params, ['q', 'limit', 'offset', 'gameTypeIds'])
  const q = params.get('q')?.trim() ?? ''
  const hasControlCharacter = [...q].some((character) => {
    const code = character.charCodeAt(0)
    return code <= 31 || code === 127
  })
  if (q.length < 2 || q.length > 80 || hasControlCharacter) {
    throw new HttpError(400, 'invalid_query', 'q must be 2-80 characters without control characters')
  }
  const { limit, offset } = pageParams(params, 20)
  const gameTypeIds = idListParam(params, 'gameTypeIds', {
    fallback: DEFAULT_GAME_TYPES,
    maxItems: 15,
    allowZero: true,
  })
  const escaped = q.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const filters = ['version_parent = null', `game_type = (${gameTypeIds.join(',')})`]
  return {
    query: `search "${escaped}"; fields ${GAME_FIELDS}; where ${filters.join(' & ')}; limit ${limit}; offset ${offset};`,
    limit,
    offset,
  }
}

function buildProbeQuery(params: URLSearchParams): { query: string; limit: number; offset: number } {
  assertParams(params, [
    'limit',
    'offset',
    'yearFrom',
    'yearTo',
    'genreIds',
    'themeIds',
    'platformIds',
    'excludePlatformIds',
    'gameTypeIds',
    'minRatingCount',
  ])
  const { limit, offset } = pageParams(params, 12)
  const filters = commonFilters(params, true)
  const minRatingCount = integerParam(params, 'minRatingCount', 5, 0, 1_000_000)
  filters.push(`total_rating_count >= ${minRatingCount}`)
  return {
    query: `fields ${GAME_FIELDS}; where ${filters.join(' & ')}; sort total_rating_count desc; limit ${limit}; offset ${offset};`,
    limit,
    offset,
  }
}

async function requestToken(env: Env): Promise<string> {
  const form = new URLSearchParams({
    client_id: env.TWITCH_CLIENT_ID,
    client_secret: env.TWITCH_CLIENT_SECRET,
    grant_type: 'client_credentials',
  })

  let response: Response
  try {
    response = await fetch(TWITCH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    })
  } catch {
    throw new HttpError(502, 'authentication_unavailable', 'Twitch authentication is unavailable')
  }
  if (!response.ok) {
    throw new HttpError(502, 'authentication_failed', 'Twitch rejected the client credentials')
  }

  let body: Partial<TokenResponse>
  try {
    body = (await response.json()) as Partial<TokenResponse>
  } catch {
    throw new HttpError(502, 'authentication_failed', 'Twitch returned an invalid token response')
  }
  if (
    typeof body.access_token !== 'string' ||
    !body.access_token ||
    typeof body.expires_in !== 'number' ||
    body.expires_in <= 0
  ) {
    throw new HttpError(502, 'authentication_failed', 'Twitch returned an invalid token response')
  }

  const earlyExpirySeconds = Math.min(60, Math.max(5, Math.floor(body.expires_in / 10)))
  tokenCache = {
    clientId: env.TWITCH_CLIENT_ID,
    value: body.access_token,
    expiresAt: Date.now() + Math.max(0, body.expires_in - earlyExpirySeconds) * 1_000,
  }
  return body.access_token
}

function getToken(env: Env): Promise<string> {
  if (
    tokenCache &&
    tokenCache.clientId === env.TWITCH_CLIENT_ID &&
    tokenCache.expiresAt > Date.now()
  ) {
    return Promise.resolve(tokenCache.value)
  }
  if (pendingToken?.clientId === env.TWITCH_CLIENT_ID) return pendingToken.promise

  const promise = requestToken(env).finally(() => {
    if (pendingToken?.promise === promise) pendingToken = undefined
  })
  pendingToken = { clientId: env.TWITCH_CLIENT_ID, promise }
  return promise
}

async function postIgdb(query: string, env: Env, retry401 = true): Promise<IgdbGame[]> {
  const token = await getToken(env)
  let response: Response
  try {
    response = await fetch(IGDB_GAMES_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'Client-ID': env.TWITCH_CLIENT_ID,
        'Content-Type': 'text/plain',
      },
      body: query,
    })
  } catch {
    throw new HttpError(502, 'igdb_unavailable', 'IGDB is unavailable')
  }

  if (response.status === 401 && retry401) {
    if (tokenCache?.value === token) tokenCache = undefined
    await getToken(env)
    return postIgdb(query, env, false)
  }
  if (!response.ok) {
    const status = response.status === 429 ? 429 : 502
    throw new HttpError(status, 'igdb_error', `IGDB request failed with status ${response.status}`)
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new HttpError(502, 'igdb_error', 'IGDB returned an invalid response')
  }
  if (!Array.isArray(body)) {
    throw new HttpError(502, 'igdb_error', 'IGDB returned an invalid response')
  }
  return body as IgdbGame[]
}

async function route(url: URL, env: Env): Promise<Response> {
  if (url.pathname === '/health') {
    assertParams(url.searchParams, [])
    return json({ ok: true, service: 'checkpoint-igdb-gateway' })
  }

  assertConfigured(env)
  if (url.pathname === '/v1/games/by-ids') {
    assertParams(url.searchParams, ['ids'])
    const ids = idListParam(url.searchParams, 'ids', { required: true, maxItems: MAX_LIMIT })
    const query = `fields ${GAME_FIELDS}; where id = (${ids.join(',')}); limit ${ids.length};`
    const games = await postIgdb(query, env)
    const order = new Map(ids.map((id, index) => [id, index]))
    games.sort((a, b) => (order.get(a.id) ?? ids.length) - (order.get(b.id) ?? ids.length))
    return json({ data: games, meta: { count: games.length, requestedIds: ids } })
  }

  const built =
    url.pathname === '/v1/games/discover'
      ? buildDiscoverQuery(url.searchParams)
      : url.pathname === '/v1/games/search'
        ? buildSearchQuery(url.searchParams)
        : buildProbeQuery(url.searchParams)
  const games = await postIgdb(built.query, env)
  return json({ data: games, meta: { count: games.length, limit: built.limit, offset: built.offset } })
}

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const origin = request.headers.get('Origin')
  const cors = corsHeaders(origin, env)

  if (!ROUTES.has(url.pathname)) {
    return json({ error: { code: 'not_found', message: 'Route not found' } }, 404, cors)
  }
  if (origin && !allowedOrigin(origin, env)) {
    return json({ error: { code: 'origin_forbidden', message: 'Origin is not allowed' } }, 403, cors)
  }
  if (request.method === 'OPTIONS') {
    const requestedMethod = request.headers.get('Access-Control-Request-Method')
    if (requestedMethod && requestedMethod !== 'GET') {
      return json({ error: { code: 'method_not_allowed', message: 'Only GET is allowed' } }, 405, cors)
    }
    return new Response(null, { status: 204, headers: cors })
  }
  if (request.method !== 'GET') {
    cors.set('Allow', 'GET, OPTIONS')
    return json({ error: { code: 'method_not_allowed', message: 'Only GET is allowed' } }, 405, cors)
  }

  try {
    const response = await route(url, env)
    for (const [key, value] of cors) response.headers.set(key, value)
    return response
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: { code: error.code, message: error.message } }, error.status, cors)
    }
    console.error('Unhandled gateway error', error)
    return json(
      { error: { code: 'internal_error', message: 'An unexpected error occurred' } },
      500,
      cors,
    )
  }
}

export default { fetch: handle } satisfies ExportedHandler<Env>
