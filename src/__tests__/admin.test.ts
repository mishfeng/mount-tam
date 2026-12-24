import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../index'
import { SESSION_COOKIE, STATE_COOKIE, openSession, sealSession, type Session } from '../admin/session'

const env = {
  GITHUB_CLIENT_ID: 'client-id',
  GITHUB_CLIENT_SECRET: 'client-secret',
  SESSION_SECRET: 'a-long-random-secret',
  ADMIN_GITHUB_ID: '42',
  GITHUB_REPO: 'owner/ring',
}

const app = createApp({
  hikers: 7,
  members: [
    { slug: 'alice', name: 'Alice', url: 'https://alice.test' },
    { slug: 'bob', name: 'Bob', url: 'https://bob.test' },
  ],
  health: { checkedAt: '2026-12-20T08:00:00.000Z', failures: { bob: 'embed missing from site' }, since: { bob: '2026-12-19T08:00:00.000Z' } },
})

const session = (over: Partial<Session> = {}): Session => ({ id: 42, login: 'owner', token: 'gh-token', csrf: 'csrf-token', exp: Date.now() + 60_000, ...over })
const cookie = async (s: Session = session()) => `${SESSION_COOKIE}=${await sealSession(s, env.SESSION_SECRET)}`
const request = (path: string, init: RequestInit = {}, bindings: object = env) => app.request(`https://ring.test${path}`, init, bindings)
const form = (fields: Record<string, string>) => ({
  method: 'POST',
  body: new URLSearchParams(fields),
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Answers GitHub calls by URL; anything unexpected fails the test. */
function stubGitHub(routes: Record<string, (init?: RequestInit) => Response>) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    calls.push({ url, init })
    const key = Object.keys(routes).find((k) => url.startsWith(k))
    if (!key) throw new Error(`Unexpected fetch: ${url}`)
    return routes[key](init)
  })
  return calls
}

const RUNS = 'https://api.github.com/repos/owner/ring/actions/workflows/healthcheck.yml/runs'
const DISPATCH = 'https://api.github.com/repos/owner/ring/actions/workflows/healthcheck.yml/dispatches'
const run = { id: 1, status: 'completed', conclusion: 'success', event: 'schedule', created_at: '2026-12-23T08:00:00Z', html_url: 'https://github.com/owner/ring/actions/runs/1' }

afterEach(() => vi.unstubAllGlobals())

describe('admin sign-in', () => {
  it('says so when the secrets are missing', async () => {
    const res = await request('/admin', {}, {})
    expect(res.status).toBe(503)
    expect(await res.text()).toContain('GITHUB_CLIENT_ID')
  })

  it('shows a sign-in page, never the dashboard, to visitors', async () => {
    for (const path of ['/admin', '/admin/health']) {
      const res = await request(path)
      expect(res.status).toBe(401)
      expect(res.headers.get('cache-control')).toBe('no-store')
      expect(res.headers.get('x-robots-tag')).toContain('noindex')
      const html = await res.text()
      expect(html).toContain('Sign in with GitHub')
      expect(html).not.toContain('Alice')
    }
  })

  it('sends sign-ins to GitHub with a one-time state', async () => {
    const res = await request('/admin/login')
    expect(res.status).toBe(302)
    const to = new URL(res.headers.get('location')!)
    expect(to.origin + to.pathname).toBe('https://github.com/login/oauth/authorize')
    expect(to.searchParams.get('client_id')).toBe('client-id')
    expect(to.searchParams.get('redirect_uri')).toBe('https://ring.test/admin/callback')
    const set = res.headers.get('set-cookie')!
    expect(set).toContain(`${STATE_COOKIE}=${to.searchParams.get('state')}`)
    expect(set).toMatch(/HttpOnly/i)
    expect(set).toMatch(/Secure/i)
  })

  it('rejects a callback whose state does not match', async () => {
    const calls = stubGitHub({})
    const res = await request('/admin/callback?code=abc&state=wrong', { headers: { cookie: `${STATE_COOKIE}=right` } })
    expect(res.status).toBe(401)
    expect(calls).toHaveLength(0)
    expect(res.headers.get('set-cookie') ?? '').not.toContain(`${SESSION_COOKIE}=`)
  })

  it('signs the owner in and keeps the GitHub token out of readable cookies', async () => {
    stubGitHub({
      'https://github.com/login/oauth/access_token': () => json({ access_token: 'gh-token' }),
      'https://api.github.com/user': () => json({ id: 42, login: 'owner' }),
    })
    const res = await request('/admin/callback?code=abc&state=s1', { headers: { cookie: `${STATE_COOKIE}=s1` } })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/admin')
    const set = res.headers.get('set-cookie')!
    expect(set).not.toContain('gh-token')
    const value = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(set)![1]
    expect(await openSession(value, env.SESSION_SECRET)).toMatchObject({ id: 42, login: 'owner', token: 'gh-token' })
    expect(await openSession(value, 'another-secret')).toBeNull()
  })

  it('turns away every other GitHub account', async () => {
    stubGitHub({
      'https://github.com/login/oauth/access_token': () => json({ access_token: 'gh-token' }),
      'https://api.github.com/user': () => json({ id: 43, login: 'stranger' }),
    })
    const res = await request('/admin/callback?code=abc&state=s1', { headers: { cookie: `${STATE_COOKIE}=s1` } })
    expect(res.status).toBe(403)
    expect(await res.text()).toContain('@stranger is not allowed')
    expect(res.headers.get('set-cookie') ?? '').not.toContain(`${SESSION_COOKIE}=`)
  })

  it('ignores expired, forged and wrong-account sessions', async () => {
    for (const bad of [await cookie(session({ exp: Date.now() - 1 })), await cookie(session({ id: 43 })), `${SESSION_COOKIE}=not-a-session`]) {
      expect((await request('/admin', { headers: { cookie: bad } })).status).toBe(401)
    }
  })

  it('signs out', async () => {
    const res = await request('/admin/logout', { ...form({ csrf: 'csrf-token' }), headers: { cookie: await cookie() } })
    expect(res.status).toBe(302)
    expect(res.headers.get('set-cookie')).toMatch(new RegExp(`${SESSION_COOKIE}=;`))
  })
})

describe('admin dashboard', () => {
  it('summarises the ring on the overview', async () => {
    stubGitHub({ [RUNS]: () => json({ workflow_runs: [run] }) })
    const res = await request('/admin', { headers: { cookie: await cookie() } })
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('of 2 members')
    expect(html).toContain('Bob')
    expect(html).toContain('<b>7</b>')
    expect(html).toContain('Dec 23, 2026')
  })

  it('still loads the overview when GitHub is down', async () => {
    stubGitHub({ [RUNS]: () => json({ message: 'boom' }, 500) })
    const res = await request('/admin', { headers: { cookie: await cookie() } })
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Could not reach GitHub')
  })

  it('asks for a new sign-in when GitHub no longer accepts the token', async () => {
    stubGitHub({ [RUNS]: () => json({ message: 'Bad credentials' }, 401) })
    const res = await request('/admin/health', { headers: { cookie: await cookie() } })
    expect(res.status).toBe(401)
    expect(res.headers.get('set-cookie')).toMatch(new RegExp(`${SESSION_COOKIE}=;`))
  })

  it('lists who is failing, why and since when', async () => {
    stubGitHub({ [RUNS]: () => json({ workflow_runs: [run] }) })
    const html = await (await request('/admin/health', { headers: { cookie: await cookie() } })).text()
    expect(html).toContain('Failing: embed missing from site')
    expect(html).toContain('Dec 19, 2026')
    expect(html).toContain('Daily schedule')
    expect(html.indexOf('>Bob<')).toBeLessThan(html.indexOf('>Alice<'))
    expect(html).not.toContain('Right now')
  })

  it('tests member sites on request without touching the ring', async () => {
    stubGitHub({
      [RUNS]: () => json({ workflow_runs: [] }),
      'https://alice.test': () => new Response('<div data-webring="mount-tam" data-member="alice"></div>'),
      'https://bob.test': () => new Response('gone', { status: 404 }),
    })
    const html = await (await request('/admin/health?live=1', { headers: { cookie: await cookie() } })).text()
    expect(html).toContain('Right now')
    expect(html).toContain('HTTP 404')
  })

  it('starts a healthcheck run on main', async () => {
    const calls = stubGitHub({ [DISPATCH]: () => new Response(null, { status: 204 }) })
    const res = await request('/admin/health/rerun', { ...form({ csrf: 'csrf-token' }), headers: { cookie: await cookie(), origin: 'https://ring.test' } })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/admin/health?started=1')
    expect(calls).toHaveLength(1)
    expect(calls[0].init?.method).toBe('POST')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ ref: 'main' })
    expect(new Headers(calls[0].init?.headers).get('authorization')).toBe('Bearer gh-token')
  })

  it('refuses actions without the form token, from another site, or without a session', async () => {
    const calls = stubGitHub({})
    const signedIn = await cookie()
    const attempts: RequestInit[] = [
      { ...form({}), headers: { cookie: signedIn } },
      { ...form({ csrf: 'guess' }), headers: { cookie: signedIn } },
      { ...form({ csrf: 'csrf-token' }), headers: { cookie: signedIn, origin: 'https://evil.test' } },
    ]
    for (const init of attempts) expect((await request('/admin/health/rerun', init)).status).toBe(403)
    expect((await request('/admin/health/rerun', form({ csrf: 'csrf-token' }))).status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it('reports why a run could not start', async () => {
    stubGitHub({ [DISPATCH]: () => json({ message: 'Resource not accessible' }, 403) })
    const res = await request('/admin/health/rerun', { ...form({ csrf: 'csrf-token' }), headers: { cookie: await cookie() } })
    expect(res.headers.get('location')).toBe('/admin/health?error=Resource%20not%20accessible')
  })
})
