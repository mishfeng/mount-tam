// Read side of the analytics: every number on /admin/analytics comes from one of these queries.
import { dayOf, ensureSchema } from './store'

export const RANGES = { '24h': 1, '7d': 7, '30d': 30, '90d': 90, '1y': 365, all: 0 } as const
export type Range = keyof typeof RANGES

/** What is being looked at: the ring's own pages, every member site's widget views, or one member's. */
export type Scope = { type: 'site' } | { type: 'members' } | { type: 'member'; slug: string }

export interface Filter {
  scope: Scope
  /** Only events at or after this time (ms since the epoch). */
  since: number
}

export const rangeStart = (range: Range, now = Date.now()) => (RANGES[range] ? now - RANGES[range] * 86_400_000 : 0)

function where(filter: Filter): { sql: string; params: (string | number)[] } {
  const { scope, since } = filter
  if (scope.type === 'site') return { sql: `e.kind = 'view' AND e.ts >= ?`, params: [since] }
  if (scope.type === 'members') return { sql: `e.kind = 'widget' AND e.ts >= ?`, params: [since] }
  return { sql: `e.kind = 'widget' AND e.ts >= ? AND e.member = ?`, params: [since, scope.slug] }
}

async function all<T>(db: D1Database, sql: string, params: (string | number)[] = []): Promise<T[]> {
  await ensureSchema(db)
  return (await db.prepare(sql).bind(...params).all<T>()).results
}

export interface Totals {
  views: number
  visitors: number
  visits: number
  bots: number
  /** Average visible time per view on the ring's own pages, in ms; null when nothing was measured. */
  activeMs: number | null
}

export async function totals(db: D1Database, filter: Filter): Promise<Totals> {
  const w = where(filter)
  const [counts, visits, bots, active] = await Promise.all([
    all<{ views: number; visitors: number }>(db, `SELECT COUNT(*) AS views, COUNT(DISTINCT e.visitor) AS visitors FROM events e WHERE ${w.sql}`, w.params),
    // A visit starts with a visitor's first view, after 30 idle minutes, or on arrival from another site or a tagged link.
    all<{ visits: number }>(
      db,
      `SELECT COUNT(*) AS visits FROM (
         SELECT e.ts, e.ref_host, e.tag, LAG(e.ts) OVER (PARTITION BY e.visitor ORDER BY e.ts) AS prev FROM events e WHERE ${w.sql}
       ) WHERE prev IS NULL OR ts - prev > 1800000 OR ref_host IS NOT NULL OR tag IS NOT NULL`,
      w.params,
    ),
    all<{ bots: number | null }>(db, 'SELECT SUM(count) AS bots FROM bots WHERE day >= ?', [dayOf(filter.since)]),
    filter.scope.type === 'site'
      ? all<{ active: number | null }>(db, `SELECT AVG(longest) AS active FROM (SELECT MAX(active_ms) AS longest FROM events WHERE kind = 'leave' AND ts >= ? GROUP BY visitor, COALESCE(name, id))`, [filter.since])
      : Promise.resolve([{ active: null }]),
  ])
  return { views: counts[0]?.views ?? 0, visitors: counts[0]?.visitors ?? 0, visits: visits[0]?.visits ?? 0, bots: bots[0]?.bots ?? 0, activeMs: active[0]?.active ?? null }
}

export interface DayRow {
  day: string
  views: number
  visitors: number
}

export async function daily(db: D1Database, filter: Filter): Promise<DayRow[]> {
  const w = where(filter)
  return all<DayRow>(db, `SELECT e.day AS day, COUNT(*) AS views, COUNT(DISTINCT e.visitor) AS visitors FROM events e WHERE ${w.sql} GROUP BY e.day ORDER BY e.day`, w.params)
}

export interface Row {
  label: string
  views: number
  visitors: number
}

// Fixed SQL expressions only: nothing a visitor or the admin types is ever placed in a query.
const DIMENSIONS = {
  source: { expr: `COALESCE(e.ref_host, 'Direct')`, extra: '' },
  tag: { expr: 'e.tag', extra: 'AND e.tag IS NOT NULL' },
  page: { expr: `COALESCE(e.path, 'Page not known (iframe widget)')`, extra: '' },
  member: { expr: 'e.member', extra: 'AND e.member IS NOT NULL' },
  country: { expr: `COALESCE(v.country, 'Unknown')`, extra: '' },
  city: { expr: `v.city || ', ' || COALESCE(v.country, '')`, extra: 'AND v.city IS NOT NULL' },
  device: { expr: `COALESCE(v.device, 'Unknown')`, extra: '' },
  browser: { expr: `COALESCE(v.browser, 'Unknown')`, extra: '' },
  os: { expr: `COALESCE(v.os, 'Unknown')`, extra: '' },
  language: { expr: `COALESCE(v.lang, 'Unknown')`, extra: '' },
  timezone: { expr: `COALESCE(v.tz, 'Unknown')`, extra: '' },
  width: {
    expr: `CASE WHEN v.width IS NULL THEN 'Unknown' WHEN v.width < 480 THEN 'Under 480 px' WHEN v.width < 768 THEN '480 to 767 px' WHEN v.width < 1280 THEN '768 to 1279 px' ELSE '1280 px and up' END`,
    extra: '',
  },
} as const
export type Dimension = keyof typeof DIMENSIONS

export async function breakdown(db: D1Database, filter: Filter, dimension: Dimension, limit = 12): Promise<Row[]> {
  const w = where(filter)
  const { expr, extra } = DIMENSIONS[dimension]
  return all<Row>(
    db,
    `SELECT ${expr} AS label, COUNT(*) AS views, COUNT(DISTINCT e.visitor) AS visitors
     FROM events e JOIN visitors v ON v.id = e.visitor WHERE ${w.sql} ${extra}
     GROUP BY label ORDER BY visitors DESC, views DESC, label LIMIT ?`,
    [...w.params, limit],
  )
}

export const botRows = (db: D1Database, since: number) =>
  all<{ label: string; views: number }>(db, 'SELECT name AS label, SUM(count) AS views FROM bots WHERE day >= ? GROUP BY name ORDER BY views DESC, name', [dayOf(since)])

export interface Place {
  city: string | null
  country: string | null
  lat: number
  lon: number
  visitors: number
}

export async function places(db: D1Database, filter: Filter): Promise<Place[]> {
  const w = where(filter)
  return all<Place>(
    db,
    `SELECT v.city AS city, v.country AS country, AVG(v.lat) AS lat, AVG(v.lon) AS lon, COUNT(DISTINCT e.visitor) AS visitors
     FROM events e JOIN visitors v ON v.id = e.visitor WHERE ${w.sql} AND v.lat IS NOT NULL AND v.lon IS NOT NULL
     GROUP BY v.city, v.country ORDER BY visitors DESC LIMIT 300`,
    w.params,
  )
}

export interface RingRow {
  member: string
  views: number
  visitors: number
  next: number
  prev: number
  random: number
  arrivals: number
}

/** Per member: widget views on their site, clicks leaving it through the ring, and clicks arriving. */
export async function ringRows(db: D1Database, since: number): Promise<Map<string, RingRow>> {
  const [views, out, into] = await Promise.all([
    all<{ member: string; views: number; visitors: number }>(db, `SELECT member, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM events WHERE kind = 'widget' AND ts >= ? AND member IS NOT NULL GROUP BY member`, [since]),
    all<{ member: string; name: string; clicks: number }>(db, `SELECT member, name, COUNT(*) AS clicks FROM events WHERE kind = 'click' AND ts >= ? AND member IS NOT NULL GROUP BY member, name`, [since]),
    all<{ target: string; clicks: number }>(db, `SELECT target, COUNT(*) AS clicks FROM events WHERE kind = 'click' AND ts >= ? AND target IS NOT NULL GROUP BY target`, [since]),
  ])
  const rows = new Map<string, RingRow>()
  const row = (member: string) => {
    if (!rows.has(member)) rows.set(member, { member, views: 0, visitors: 0, next: 0, prev: 0, random: 0, arrivals: 0 })
    return rows.get(member)!
  }
  for (const v of views) Object.assign(row(v.member), { views: v.views, visitors: v.visitors })
  for (const o of out) if (o.name === 'next' || o.name === 'prev' || o.name === 'random') row(o.member)[o.name] = o.clicks
  for (const i of into) row(i.target).arrivals = i.clicks
  return rows
}

export interface VisitorRow {
  id: string
  ip: string | null
  label: string | null
  city: string | null
  country: string | null
  device: string | null
  browser: string | null
  os: string | null
  first_ts: number
  last_ts: number
  events: number
}

export async function visitorRows(db: D1Database, filter: Filter, search = '', limit = 100): Promise<VisitorRow[]> {
  const w = where(filter)
  const like = `%${search.replace(/[%_]/g, '')}%`
  return all<VisitorRow>(
    db,
    `SELECT v.id, v.ip, l.label, v.city, v.country, v.device, v.browser, v.os, v.first_ts, v.last_ts, COUNT(*) AS events
     FROM events e JOIN visitors v ON v.id = e.visitor LEFT JOIN labels l ON l.ip = v.ip
     WHERE ${w.sql} ${search ? 'AND (v.city LIKE ? OR v.country LIKE ? OR v.ip LIKE ? OR l.label LIKE ? OR v.id LIKE ?)' : ''}
     GROUP BY v.id ORDER BY MAX(e.ts) DESC LIMIT ?`,
    [...w.params, ...(search ? [like, like, like, like, like] : []), limit],
  )
}

export interface VisitorDetail extends Omit<VisitorRow, 'events'> {
  region: string | null
  tz: string | null
  lang: string | null
  width: number | null
  lat: number | null
  lon: number | null
}

export interface TimelineEvent {
  ts: number
  kind: string
  member: string | null
  target: string | null
  name: string | null
  path: string | null
  ref_host: string | null
  tag: string | null
  active_ms: number | null
}

export async function visitorDetail(db: D1Database, id: string): Promise<{ visitor: VisitorDetail; events: TimelineEvent[] } | null> {
  const [visitor] = await all<VisitorDetail>(
    db,
    `SELECT v.id, v.ip, l.label, v.city, v.region, v.country, v.device, v.browser, v.os, v.first_ts, v.last_ts, v.tz, v.lang, v.width, v.lat, v.lon
     FROM visitors v LEFT JOIN labels l ON l.ip = v.ip WHERE v.id = ?`,
    [id],
  )
  if (!visitor) return null
  const events = await all<TimelineEvent>(db, 'SELECT ts, kind, member, target, name, path, ref_host, tag, active_ms FROM events WHERE visitor = ? ORDER BY ts DESC LIMIT 300', [id])
  return { visitor, events }
}

/** Attaches a friendly name to an IP address, or removes it when the name is empty. */
export async function setLabel(db: D1Database, ip: string, label: string): Promise<void> {
  await ensureSchema(db)
  const name = label.trim().slice(0, 60)
  if (name) await db.prepare('INSERT INTO labels (ip, label) VALUES (?, ?) ON CONFLICT (ip) DO UPDATE SET label = excluded.label').bind(ip, name).run()
  else await db.prepare('DELETE FROM labels WHERE ip = ?').bind(ip).run()
}

export async function eventsToday(db: D1Database, now = Date.now()): Promise<number> {
  const [row] = await all<{ events: number }>(db, 'SELECT events FROM usage WHERE day = ?', [dayOf(now)])
  return row?.events ?? 0
}

/** Direct, Search, Social or Other, from a referring host. */
export function sourceCategory(host: string): 'Direct' | 'Search' | 'Social' | 'Other' {
  if (host === 'Direct') return 'Direct'
  if (/(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|brave|kagi|startpage)\./.test(host)) return 'Search'
  if (/(^|\.)(x\.com|t\.co|twitter\.com|facebook\.com|instagram\.com|linkedin\.com|lnkd\.in|reddit\.com|threads\.net|bsky\.app|mastodon\.[a-z]+|youtube\.com|tiktok\.com|news\.ycombinator\.com)$/.test(host)) return 'Social'
  return 'Other'
}
