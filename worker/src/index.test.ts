import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from './index'

const env = {
  TWITCH_CLIENT_ID: 'test-client',
  TWITCH_CLIENT_SECRET: 'test-secret',
  ALLOWED_ORIGINS: 'https://app.example, http://localhost:5173',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('gateway', () => {
  it('serves health with exact-origin CORS', async () => {
    const response = await worker.fetch(
      new Request('https://worker.example/health', {
        headers: { Origin: 'https://app.example' },
      }),
      env,
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example')
    await expect(response.json()).resolves.toEqual({
      ok: true,
      service: 'checkpoint-igdb-gateway',
    })
  })

  it('rejects origins and caller-supplied query language before fetching', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const forbidden = await worker.fetch(
      new Request('https://worker.example/v1/games/discover', {
        headers: { Origin: 'https://app.example.evil' },
      }),
      env,
    )
    const invalid = await worker.fetch(
      new Request('https://worker.example/v1/games/discover?where=id%20%3E%200'),
      env,
    )

    expect(forbidden.status).toBe(403)
    expect(forbidden.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(invalid.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refreshes once on IGDB 401 and preserves by-ids order', async () => {
    let tokenRequests = 0
    let igdbRequests = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString()
      if (url.startsWith('https://id.twitch.tv/')) {
        tokenRequests += 1
        return Response.json({ access_token: `token-${tokenRequests}`, expires_in: 3600 })
      }
      igdbRequests += 1
      expect(init?.body).toContain('collections.name')
      expect(init?.body).toContain('game_type.type')
      if (igdbRequests === 1) return new Response(null, { status: 401 })
      return Response.json([{ id: 20, name: 'Second' }, { id: 10, name: 'First' }])
    })
    vi.stubGlobal('fetch', fetchMock)

    const response = await worker.fetch(
      new Request('https://worker.example/v1/games/by-ids?ids=10,20'),
      env,
    )
    const body = (await response.json()) as { data: Array<{ id: number }> }

    expect(response.status).toBe(200)
    expect(body.data.map((game) => game.id)).toEqual([10, 20])
    expect(tokenRequests).toBe(2)
    expect(igdbRequests).toBe(2)
  })

  it('excludes competing platform families from ownership probes', async () => {
    let query = ''
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (input.toString().startsWith('https://id.twitch.tv/')) {
          return Response.json({ access_token: 'token', expires_in: 3600 })
        }
        query = String(init?.body)
        return Response.json([])
      }),
    )

    const response = await worker.fetch(
      new Request(
        'https://worker.example/v1/games/probe?platformIds=7,8&excludePlatformIds=11,12&yearFrom=1990&yearTo=2020',
      ),
      env,
    )

    expect(response.status).toBe(200)
    expect(query).toContain('platforms = (7,8)')
    expect(query).toContain('platforms != (11,12)')
  })
})
