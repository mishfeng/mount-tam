import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../index'
import { SESSION_COOKIE, sealSession } from '../admin/session'
import { breakdown, daily, places, rangeStart, ringRows, setLabel, sourceCategory, totals, visitorDetail, visitorRows, type Filter } from '../analytics/queries'
import { record, resetPause, visitorId, type EventInput, type Who } from '../analytics/store'
import { fakeD1 } from './fake-d1'

const NOW = Date.UTC(2026, 11, 24, 20) // noon Pacific
const HOUR = 3_600_000
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
const ana: Who = { ip: '203.0.113.7', ua: MAC, country: 'US', region: 'California', city: 'San Francisco', lat: 37.77, lon: -122.42, tz: 'America/Los_Angeles' }
const ben: Who = { ip: '198.51.100.9', ua: PHONE, country: 'CA', region: 'Ontario', city: 'Waterloo', lat: 43.46, lon: -80.52, tz: 'America/Toronto' }

async function seeded() {
  const db = fakeD1()
  const add = (who: Who, hoursAgo: number, input: EventInput) => record(db, input, who, { now: NOW - hoursAgo * HOUR })
  await add(ana, 50, { kind: 'view', path: '/', referrer: 'https://www.google.com/', width: 1440, lang: 'en-US' })
  await add(ana, 3, { kind: 'view', path: '/', tag: 'newsletter' })
  await add(ana, 2.9, { kind: 'view', path: '/' })
  await add(ana, 2.85, { kind: 'leave', name: 'v1', path: '/', activeMs: 10_000 })
  await add(ana, 2.8, { kind: 'leave', name: 'v1', path: '/', activeMs: 40_000 })
  await add(ben, 2, { kind: 'view', path: '/', referrer: 'https://x.com/someone', width: 390, lang: 'en-CA' })
  await add(ben, 1.9, { kind: 'click', name: 'next', member: 'alice', target: 'bob' })
  await add(ben, 1.8, { kind: 'widget', member: 'bob', path: '/posts/hi', referrer: 'https://alice.test/' })
  await add(ana, 1, { kind: 'widget', member: 'alice', path: '/' })
  await add(ana, 0.5, { kind: 'click', name: 'random', member: 'alice', target: 'bob' })
  return db
}

const site = (since: number): Filter => ({ scope: { type: 'site' }, since })

beforeEach(() => resetPause())

describe('analytics queries', () => {
  it('counts views, visitors, visits and time for the ring within the period', async () => {
    const db = await seeded()
    expect(await totals(db, site(NOW - 24 * HOUR))).toEqual({ views: 3, visitors: 2, visits: 2, bots: 0, activeMs: 40_000 })
    expect(await totals(db, site(0))).toMatchObject({ views: 4, visitors: 2, visits: 3 })
    expect(rangeStart('all', NOW)).toBe(0)
    expect(rangeStart('7d', NOW)).toBe(NOW - 7 * 24 * HOUR)
  })

  it('keeps member-site traffic apart from the ring and from other members', async () => {
    const db = await seeded()
    expect(await totals(db, { scope: { type: 'members' }, since: 0 })).toMatchObject({ views: 2, visitors: 2 })
    expect(await totals(db, { scope: { type: 'member', slug: 'bob' }, since: 0 })).toMatchObject({ views: 1, visitors: 1 })
    expect(await places(db, { scope: { type: 'member', slug: 'bob' }, since: 0 })).toEqual([{ city: 'Waterloo', country: 'CA', lat: 43.46, lon: -80.52, visitors: 1 }])
    expect(await breakdown(db, { scope: { type: 'member', slug: 'bob' }, since: 0 }, 'source')).toEqual([{ label: 'alice.test', views: 1, visitors: 1 }])
  })

  it('groups by day, source, place and device', async () => {
    const db = await seeded()
    expect(await daily(db, site(0))).toEqual([{ day: '2026-12-22', views: 1, visitors: 1 }, { day: '2026-12-24', views: 3, visitors: 2 }])
    expect(await breakdown(db, site(0), 'source')).toEqual([
      { label: 'Direct', views: 2, visitors: 1 },
      { label: 'google.com', views: 1, visitors: 1 },
      { label: 'x.com', views: 1, visitors: 1 },
    ])
    expect(await breakdown(db, site(0), 'tag')).toEqual([{ label: 'newsletter', views: 1, visitors: 1 }])
    expect((await breakdown(db, site(0), 'city')).map((r) => r.label)).toEqual(['San Francisco, US', 'Waterloo, CA'])
    expect((await breakdown(db, site(0), 'width')).map((r) => r.label).sort()).toEqual(['1280 px and up', 'Under 480 px'])
    expect((await breakdown(db, site(0), 'device')).map((r) => r.label).sort()).toEqual(['Desktop', 'Phone'])
  })

  it('totals widget views and ring clicks per member', async () => {
    const rows = await ringRows(await seeded(), 0)
    expect(rows.get('alice')).toEqual({ member: 'alice', views: 1, visitors: 1, next: 1, prev: 0, random: 1, arrivals: 0 })
    expect(rows.get('bob')).toEqual({ member: 'bob', views: 1, visitors: 1, next: 0, prev: 0, random: 0, arrivals: 2 })
  })

  it('lists visitors, finds them by label and shows their timeline', async () => {
    const db = await seeded()
    await setLabel(db, ben.ip, "Ben's phone")
    const found = await visitorRows(db, site(0), 'phone')
    expect(found.map((v) => [v.ip, v.label, v.city])).toEqual([[ben.ip, "Ben's phone", 'Waterloo']])
    expect((await visitorRows(db, site(0))).map((v) => v.ip)).toEqual([ben.ip, ana.ip])
    const detail = await visitorDetail(db, await visitorId(ben.ip, ben.ua))
    expect(detail?.visitor).toMatchObject({ label: "Ben's phone", country: 'CA', width: 390 })
    expect(detail?.events.map((e) => e.kind)).toEqual(['widget', 'click', 'view'])
    await setLabel(db, ben.ip, '  ')
    expect(await visitorRows(db, site(0), 'phone')).toEqual([])
    expect(await visitorDetail(db, 'nobody')).toBeNull()
  })

  it('sorts referring sites into kinds', () => {
    expect(['Direct', 'google.com', 'duckduckgo.com', 'x.com', 'news.ycombinator.com', 'alice.test'].map(sourceCategory)).toEqual(['Direct', 'Search', 'Search', 'Social', 'Social', 'Other'])
  })
})

describe('admin analytics screens', () => {
  const base = { GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret', SESSION_SECRET: 'a-long-random-secret', ADMIN_GITHUB_ID: '42' }
  const app = createApp({ hikers: 1, members: [{ slug: 'alice', name: 'Alice', url: 'https://alice.test' }, { slug: 'bob', name: 'Bob', url: 'https://bob.test' }] })
  const cookie = async () => `${SESSION_COOKIE}=${await sealSession({ id: 42, login: 'owner', token: 't', csrf: 'csrf-token', exp: Date.now() + 60_000 }, base.SESSION_SECRET)}`
  const get = async (path: string, env: object) => app.request(`https://ring.test${path}`, { headers: { cookie: await cookie() } }, env)

  it('is private', async () => {
    const res = await app.request('https://ring.test/admin/analytics', {}, { ...base, DB: await seeded() })
    expect(res.status).toBe(401)
    expect(await res.text()).not.toContain('Visitors')
  })

  it('says analytics is off when there is no database', async () => {
    const res = await get('/admin/analytics', base)
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Analytics is off')
  })

  it('reports a database that does not answer without breaking', async () => {
    const broken = { prepare: () => { throw new Error('D1_ERROR: too many requests') } } as unknown as D1Database
    const res = await get('/admin/analytics', { ...base, DB: broken })
    expect(res.status).toBe(503)
    expect(await res.text()).toContain('did not answer')
  })

  it('renders every tab, for the ring and for one member', async () => {
    const env = { ...base, DB: await seeded() }
    for (const tab of ['overview', 'sources', 'audience', 'ring', 'visitors']) {
      for (const scope of ['', 'members', 'bob']) {
        const res = await get(`/admin/analytics?tab=${tab}&range=all&scope=${scope}`, env)
        expect(res.status, `${tab} ${scope}`).toBe(200)
      }
    }
    const overview = await (await get('/admin/analytics?range=all', env)).text()
    expect(overview).toContain('<circle')
    expect(overview).toContain('San Francisco, US: 1 visitor')
    const member = await (await get('/admin/analytics?range=all&scope=bob', env)).text()
    expect(member).toContain('Waterloo, CA: 1 visitor')
    expect(member).not.toContain('San Francisco, US')
    expect(await (await get('/admin/analytics?tab=ring&range=all', env)).text()).toContain('scope=bob')
    expect(await (await get('/admin/analytics?tab=nonsense&range=nope&scope=%27--', env)).status).toBe(200)
  })

  it('warns when the daily limit is reached', async () => {
    const db = await seeded()
    await record(db, { kind: 'view', path: '/' }, ana)
    expect(await (await get('/admin/analytics', { ...base, DB: db })).text()).not.toContain('Recording is paused')
    expect(await (await get('/admin/analytics', { ...base, DB: db, ANALYTICS_DAILY_EVENT_LIMIT: '1' })).text()).toContain('Recording is paused')
  })

  it('shows a visitor timeline and saves a label only with the form token', async () => {
    const db = await seeded()
    const env = { ...base, DB: db }
    const id = await visitorId(ben.ip, ben.ua)
    const page = await (await get(`/admin/analytics/visitors/${id}`, env)).text()
    expect(page).toContain('198.51.100.9')
    expect(page).toContain('Clicked next from Alice to Bob')
    expect(page).toContain('Viewed Bob&#39;s site (/posts/hi)')
    expect((await get('/admin/analytics/visitors/unknown', env)).status).toBe(404)

    const post = async (csrf: string) =>
      app.request('https://ring.test/admin/analytics/label', { method: 'POST', body: new URLSearchParams({ csrf, ip: ben.ip, visitor: id, label: 'Ben <b>' }), headers: { cookie: await cookie() } }, env)
    expect((await post('wrong')).status).toBe(403)
    const saved = await post('csrf-token')
    expect(saved.status).toBe(303)
    expect(saved.headers.get('location')).toBe(`/admin/analytics/visitors/${id}?done=1`)
    expect(await (await get(`/admin/analytics/visitors/${id}`, env)).text()).toContain('Ben &lt;b&gt;')
  })
})
