import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../index'
import { ensureSchema, resetPause } from '../analytics/store'
import { SESSION_COOKIE, sealSession } from '../admin/session'
import { fakeD1 } from './fake-d1'

const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'
const app = createApp(
  { hikers: 1, members: [{ slug: 'alice', name: 'Alice', url: 'https://alice.test' }, { slug: 'bob', name: 'Bob', url: 'https://bob.test' }] },
  () => '2026-12-24',
)

/** Sends a request with a database attached and waits for the analytics write to finish. */
function harness() {
  const db = fakeD1()
  const env = { DB: db, SESSION_SECRET: 'a-long-random-secret' }
  const send = async (path: string, init: RequestInit = {}) => {
    const pending: Promise<unknown>[] = []
    const headers = { 'user-agent': BROWSER, 'cf-connecting-ip': '203.0.113.7', ...(init.headers as Record<string, string>) }
    const res = await app.request(`https://ring.test${path}`, { ...init, headers }, env, { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {} } as unknown as ExecutionContext)
    await Promise.all(pending)
    return res
  }
  const collect = (message: unknown, headers: Record<string, string> = {}) => send('/api/collect', { method: 'POST', body: typeof message === 'string' ? message : JSON.stringify(message), headers })
  const events = async () => (await ensureSchema(db), await db.prepare('SELECT kind, member, target, name, path, ref_host, tag, active_ms FROM events ORDER BY id').all<Record<string, unknown>>()).results
  const bots = async () => (await ensureSchema(db), await db.prepare('SELECT name, count FROM bots').all<Record<string, unknown>>()).results
  return { env, send, collect, events, bots }
}

beforeEach(() => resetPause())

describe('analytics collection', () => {
  it('keeps the ring working when there is no database', async () => {
    expect((await app.request('https://ring.test/next/alice')).status).toBe(302)
    expect((await app.request('https://ring.test/api/collect', { method: 'POST', body: '{"t":"view"}' })).status).toBe(204)
  })

  it('loads the tracker on the public page', async () => {
    expect(await (await app.request('https://ring.test/')).text()).toContain('<script src="/track.js" defer')
  })

  it('records views, panel changes and time on page from the ring itself', async () => {
    const { collect, events } = harness()
    const same = { 'sec-fetch-site': 'same-origin' }
    expect((await collect({ t: 'view', p: '/', r: 'https://news.ycombinator.com/item?id=1', g: 'hn', w: 1280, l: 'en-US', z: 'America/New_York' }, same)).status).toBe(204)
    await collect({ t: 'event', n: 'panel:members', p: '/' }, same)
    await collect({ t: 'leave', p: '/', a: 45_000 }, same)
    expect(await events()).toEqual([
      { kind: 'view', member: null, target: null, name: null, path: '/', ref_host: 'news.ycombinator.com', tag: 'hn', active_ms: null },
      { kind: 'event', member: null, target: null, name: 'panel:members', path: '/', ref_host: null, tag: null, active_ms: null },
      { kind: 'leave', member: null, target: null, name: null, path: '/', ref_host: null, tag: null, active_ms: 45_000 },
    ])
  })

  it('ignores ring reports from other sites, the owner, automated browsers and junk', async () => {
    const { env, collect, events } = harness()
    const owner = `${SESSION_COOKIE}=${await sealSession({ id: 1, login: 'o', token: 't', csrf: 'c', exp: Date.now() + 60_000 }, env.SESSION_SECRET)}`
    await collect({ t: 'view', p: '/' }, { 'sec-fetch-site': 'cross-site' })
    await collect({ t: 'view', p: '/' }, { cookie: owner })
    await collect({ t: 'view', p: '/', wd: true })
    await collect({ t: 'click', m: 'alice' })
    await collect('not json')
    await collect(JSON.stringify({ t: 'view', p: '/' + 'x'.repeat(3000) }))
    expect(await events()).toEqual([])
  })

  it('accepts widget views from member sites, for real members only', async () => {
    const { collect, events } = harness()
    const cross = { 'sec-fetch-site': 'cross-site', origin: 'https://alice.test' }
    await collect({ t: 'widget', m: 'alice', p: '/posts/hello', r: 'https://www.google.com/', w: 390 }, cross)
    await collect({ t: 'widget', m: 'nobody', p: '/' }, cross)
    await collect({ t: 'widget', m: 'alice', p: '/' }, { origin: 'https://elsewhere.test' })
    await collect({ t: 'widget', m: 'bob', p: '/private' }, { origin: 'null' })
    await collect({ t: 'widget', p: '/' }, cross)
    expect(await events()).toEqual([
      { kind: 'widget', member: 'alice', target: null, name: null, path: '/posts/hello', ref_host: 'google.com', tag: null, active_ms: null },
      { kind: 'widget', member: 'bob', target: null, name: null, path: '/private', ref_host: null, tag: null, active_ms: null },
    ])
  })

  it('counts the iframe widget each time a member page loads it', async () => {
    const { send, events } = harness()
    await send('/embed/alice', { headers: { referer: 'https://alice.test/about?x=1' } })
    await send('/embed/alice', { headers: { referer: 'https://alice.test/' } })
    expect((await events())[1]).toMatchObject({ name: 'iframe', path: null })
    expect((await events()).slice(0, 1)).toEqual([{ kind: 'widget', member: 'alice', target: null, name: 'iframe', path: '/about', ref_host: null, tag: null, active_ms: null }])
  })

  it('counts ring clicks by member and direction', async () => {
    const { send, events } = harness()
    expect((await send('/next/alice')).headers.get('location')).toBe('https://bob.test')
    await send('/prev/bob')
    await send('/random?from=alice')
    await send('/next/nobody')
    expect((await events()).map((e) => [e.kind, e.name, e.member, e.target])).toEqual([
      ['click', 'next', 'alice', 'bob'],
      ['click', 'prev', 'bob', 'alice'],
      ['click', 'random', 'alice', 'bob'],
    ])
  })

  it('counts bots by name instead of as visitors', async () => {
    const { send, collect, events, bots } = harness()
    const google = { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }
    await send('/', { headers: google })
    await send('/next/alice', { headers: google })
    await collect({ t: 'widget', m: 'alice', p: '/' }, { 'user-agent': 'curl/8.4.0' })
    await send('/')
    expect(await events()).toEqual([])
    expect(await bots()).toEqual([{ name: 'Google', count: 2 }, { name: 'Script', count: 1 }])
  })
})
