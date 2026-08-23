const BASE = (import.meta.env.VITE_IGDB_API_URL ?? '').replace(/\/$/, '')
const REQUEST_TIMEOUT_MS = 15_000
const MAX_ATTEMPTS = 2

export const hasGateway = Boolean(BASE)

export class IgdbGatewayError extends Error {
  readonly status: number
  readonly retryable: boolean

  constructor(
    status: number,
    retryable: boolean,
  ) {
    super(`Games gateway request failed (${status || 'network'}).`)
    this.name = 'IgdbGatewayError'
    this.status = status
    this.retryable = retryable
  }
}

interface GatewayResponse<T> {
  data: T
  meta: { count: number; limit?: number; offset?: number }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function gatewayGet<T>(
  path: string,
  params: Record<string, string | number | undefined> = {},
  signal?: AbortSignal,
): Promise<GatewayResponse<T>> {
  if (!BASE) throw new IgdbGatewayError(0, false)

  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  const url = `${BASE}${path}${query.size ? `?${query}` : ''}`

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS)
    const combined = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal

    try {
      const response = await fetch(url, { signal: combined })
      if (response.ok) return (await response.json()) as GatewayResponse<T>

      const retryable = response.status === 429 || response.status >= 500
      if (!retryable || attempt === MAX_ATTEMPTS - 1) {
        throw new IgdbGatewayError(response.status, retryable)
      }
    } catch (error) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      if (error instanceof IgdbGatewayError && !error.retryable) throw error
      if (attempt === MAX_ATTEMPTS - 1) {
        if (error instanceof IgdbGatewayError) throw error
        throw new IgdbGatewayError(0, true)
      }
    } finally {
      clearTimeout(timer)
    }

    await sleep(500 * (attempt + 1))
  }

  throw new IgdbGatewayError(0, true)
}

export function describeGatewayError(error: unknown): string {
  if (error instanceof IgdbGatewayError) {
    if (error.status === 429) return 'The games database is busy. Give it a moment.'
    if (error.status === 401 || error.status === 403)
      return 'The games gateway is not configured correctly.'
    if (error.status >= 500) return 'The games database is having trouble. Try again shortly.'
  }
  if (error instanceof DOMException && error.name === 'AbortError') return 'Request cancelled.'
  return 'Could not reach the games database. Check your connection.'
}
