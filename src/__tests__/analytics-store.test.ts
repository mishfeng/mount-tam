import { beforeEach, describe, expect, it } from 'vitest'
import { botName, dayOf, describeAgent, record, resetPause, tallyBot, visitorId, whoIs } from '../analytics/store'
import { fakeD1 } from './fake-d1'

const who = { ip: '203.0.113.7', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', country: 'US', city: 'Oakland', lat: 37.8, lon: -122.27, tz: 'America/Los_Angeles' }
const NOON = Date.UTC(2026, 11, 24, 20) // noon Pacific
const rows = async (db: D1Database, sql: string) => (await db.prepare(sql).all<Record<string, unknown>>()).results

beforeEach(() => resetPause())

describe('analytics store', () => {
  it('does nothing without a database', async () => {
    expect(await record(undefined, { kind: 'view' }, who)).toBe(false)
    await tallyBot(undefined, 'Google')
  })

  it('buckets days in Pacific Time', () => {
    expect(dayOf(Date.UTC(2026, 11, 24, 7, 59))).toBe('2026-12-23')
    expect(dayOf(Date.UTC(2026, 11, 24, 8, 0))).toBe('2026-12-24')
  })

  it('records an event and one row per visitor', async () => {
    const db = fakeD1()
    expect(await record(db, { kind: 'view', path: '/', referrer: 'https://www.google.com/search?q=tam', tag: 'newsletter', width: 1440, lang: 'en-US' }, who, { now: NOON })).toBe(true)
    expect(await record(db, { kind: 'widget', member: 'alice', path: '/blog' }, who, { now: NOON + 1000 })).toBe(true)
    const events = await rows(db, 'SELECT kind, day, member, path, ref_host, tag FROM events ORDER BY id')
    expect(events).toEqual([
      { kind: 'view', day: '2026-12-24', member: null, path: '/', ref_host: 'google.com', tag: 'newsletter' },
      { kind: 'widget', day: '2026-12-24', member: 'alice', path: '/blog', ref_host: null, tag: null },
    ])
    const visitors = await rows(db, 'SELECT id, ip, city, device, browser, os, width, day_hits, first_ts, last_ts FROM visitors')
    expect(visitors).toEqual([{ id: await visitorId(who.ip, who.ua), ip: who.ip, city: 'Oakland', device: 'Desktop', browser: 'Safari', os: 'macOS', width: 1440, day_hits: 2, first_ts: NOON, last_ts: NOON + 1000 }])
    expect(await rows(db, 'SELECT * FROM usage')).toEqual([{ day: '2026-12-24', events: 2 }])
  })

  it('pauses for the day at the daily limit and resumes the next day', async () => {
    const db = fakeD1()
    for (let i = 0; i < 3; i++) expect(await record(db, { kind: 'view' }, who, { now: NOON + i, dailyLimit: 3 })).toBe(true)
    expect(await record(db, { kind: 'view' }, who, { now: NOON + 10, dailyLimit: 3 })).toBe(false)
    expect(await record(db, { kind: 'view' }, who, { now: NOON + 11, dailyLimit: 3 })).toBe(false)
    // Once paused, the database is left alone: the counter stopped at the first refusal.
    expect(await rows(db, 'SELECT events FROM usage')).toEqual([{ events: 4 }])
    expect(await record(db, { kind: 'view' }, who, { now: NOON + 86_400_000, dailyLimit: 3 })).toBe(true)
    expect((await rows(db, 'SELECT id FROM events')).length).toBe(4)
  })

  it('drops a visitor who sends too much in one day', async () => {
    const db = fakeD1()
    await record(db, { kind: 'view' }, who, { now: NOON })
    await db.prepare('UPDATE visitors SET day_hits = 600').run()
    expect(await record(db, { kind: 'view' }, who, { now: NOON + 1 })).toBe(false)
    expect(await record(db, { kind: 'view' }, { ...who, ip: '203.0.113.8' }, { now: NOON + 2 })).toBe(true)
  })

  it('counts bots by name and day', async () => {
    const db = fakeD1()
    await tallyBot(db, 'Google', NOON)
    await tallyBot(db, 'Google', NOON)
    await tallyBot(db, 'OpenAI', NOON)
    expect(await rows(db, 'SELECT name, count FROM bots ORDER BY name')).toEqual([{ name: 'Google', count: 2 }, { name: 'OpenAI', count: 1 }])
  })

  it('tells bots from browsers', () => {
    expect(botName('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe('Google')
    expect(botName('curl/8.4.0')).toBe('Script')
    expect(botName('')).toBe('No user agent')
    expect(botName(who.ua)).toBeNull()
    expect(describeAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1')).toEqual({ device: 'Phone', browser: 'Safari', os: 'iOS' })
    expect(describeAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toEqual({ device: 'Desktop', browser: 'Edge', os: 'Windows' })
  })

  it('reads the visitor from Cloudflare request data', () => {
    const request = new Request('https://ring.test/', { headers: { 'cf-connecting-ip': '198.51.100.4', 'user-agent': 'UA' } })
    Object.assign(request, { cf: { country: 'CA', city: 'Toronto', latitude: '43.65', longitude: '-79.38', timezone: 'America/Toronto' } })
    expect(whoIs(request)).toEqual({ ip: '198.51.100.4', ua: 'UA', country: 'CA', region: undefined, city: 'Toronto', lat: 43.65, lon: -79.38, tz: 'America/Toronto' })
  })
})
