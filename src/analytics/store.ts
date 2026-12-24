// Cookie-free analytics, kept in a D1 database. Nothing is stored in a visitor's browser: a visitor
// is a hash of their IP address and browser name, worked out on the server for each request.
// Everything here is best effort. If the database is missing, full or failing, the ring carries on.

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, visitor TEXT NOT NULL,
    member TEXT, target TEXT, name TEXT, path TEXT, ref_host TEXT, ref_url TEXT, tag TEXT, active_ms INTEGER)`,
  `CREATE INDEX IF NOT EXISTS events_kind_ts ON events (kind, ts)`,
  `CREATE INDEX IF NOT EXISTS events_visitor_ts ON events (visitor, ts)`,
  `CREATE TABLE IF NOT EXISTS visitors (
    id TEXT PRIMARY KEY, first_ts INTEGER NOT NULL, last_ts INTEGER NOT NULL, day TEXT NOT NULL, day_hits INTEGER NOT NULL,
    ip TEXT, country TEXT, region TEXT, city TEXT, lat REAL, lon REAL, tz TEXT,
    device TEXT, browser TEXT, os TEXT, width INTEGER, lang TEXT)`,
  `CREATE TABLE IF NOT EXISTS labels (ip TEXT PRIMARY KEY, label TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS bots (day TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, name))`,
  `CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, events INTEGER NOT NULL)`,
]

/** Each recorded event writes about five rows (the event, two index entries, the visitor and the day's counter). */
export const ROWS_PER_EVENT = 5
/** D1's free plan allows 100,000 row writes a day; recording pauses well before that. */
export const DEFAULT_DAILY_EVENT_LIMIT = 12_000
/** Anyone sending more than this in a day is treated as a script, not a person. */
export const VISITOR_DAILY_LIMIT = 600

export type EventKind = 'view' | 'leave' | 'event' | 'widget' | 'click'

export interface EventInput {
  kind: EventKind
  member?: string
  target?: string
  name?: string
  path?: string
  /** Full referrer URL, when there is one from another site. */
  referrer?: string
  tag?: string
  activeMs?: number
  width?: number
  lang?: string
  tz?: string
}

export interface Who {
  ip: string
  ua: string
  country?: string
  region?: string
  city?: string
  lat?: number
  lon?: number
  tz?: string
}

const ready = new WeakSet<object>()
let pausedDay = ''

/** Creates the tables the first time a database is used by this Worker instance. */
export async function ensureSchema(db: D1Database): Promise<void> {
  if (ready.has(db)) return
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)))
  ready.add(db)
}

const pacificDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' })

/** The calendar day in Pacific Time, as YYYY-MM-DD. */
export const dayOf = (ts: number) => pacificDay.format(new Date(ts))

export async function visitorId(ip: string, ua: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${ua}`))
  return Array.from(new Uint8Array(hash).slice(0, 10), (b) => b.toString(16).padStart(2, '0')).join('')
}

const BOTS: [RegExp, string][] = [
  [/googlebot|google-inspectiontool|googleother/i, 'Google'],
  [/bingbot|bingpreview/i, 'Bing'],
  [/duckduckbot/i, 'DuckDuckGo'],
  [/yandex/i, 'Yandex'],
  [/baiduspider/i, 'Baidu'],
  [/gptbot|chatgpt-user|oai-searchbot/i, 'OpenAI'],
  [/claudebot|claude-web|anthropic/i, 'Anthropic'],
  [/perplexity/i, 'Perplexity'],
  [/bytespider/i, 'ByteDance'],
  [/ccbot/i, 'Common Crawl'],
  [/applebot/i, 'Apple'],
  [/facebookexternalhit|meta-externalagent/i, 'Meta'],
  [/twitterbot/i, 'X'],
  [/linkedinbot/i, 'LinkedIn'],
  [/slackbot/i, 'Slack'],
  [/discordbot/i, 'Discord'],
  [/telegrambot/i, 'Telegram'],
  [/whatsapp/i, 'WhatsApp'],
  [/ahrefs|semrush|mj12bot|dotbot/i, 'SEO crawler'],
  [/uptimerobot|pingdom|statuscake/i, 'Uptime monitor'],
  [/mount-tam-webring-healthcheck/i, 'Mount Tam healthcheck'],
  [/headlesschrome|phantomjs|puppeteer|playwright/i, 'Headless browser'],
  [/curl\/|wget\/|python-requests|python-urllib|go-http-client|node-fetch|axios\/|okhttp|java\//i, 'Script'],
  [/bot\b|crawler|spider|scraper/i, 'Other bot'],
]

/** A name for the bot behind this User-Agent, or null when it looks like a person's browser. */
export function botName(ua: string | null | undefined): string | null {
  if (!ua) return 'No user agent'
  for (const [pattern, name] of BOTS) if (pattern.test(ua)) return name
  return null
}

export function describeAgent(ua: string): { device: string; browser: string; os: string } {
  const os = /windows/i.test(ua) ? 'Windows'
    : /iphone|ipad|ipod/i.test(ua) ? 'iOS'
    : /android/i.test(ua) ? 'Android'
    : /mac os x|macintosh/i.test(ua) ? 'macOS'
    : /cros/i.test(ua) ? 'ChromeOS'
    : /linux/i.test(ua) ? 'Linux'
    : 'Other'
  const browser = /edg\//i.test(ua) ? 'Edge'
    : /opr\/|opera/i.test(ua) ? 'Opera'
    : /firefox|fxios/i.test(ua) ? 'Firefox'
    : /chrome|crios|chromium/i.test(ua) ? 'Chrome'
    : /safari/i.test(ua) ? 'Safari'
    : 'Other'
  const device = /ipad|tablet/i.test(ua) ? 'Tablet' : /mobi|iphone|android/i.test(ua) ? 'Phone' : 'Desktop'
  return { device, browser, os }
}

/** Who is asking, from what Cloudflare tells the Worker about the request. */
export function whoIs(request: Request): Who {
  const cf = (request as { cf?: Record<string, unknown> }).cf ?? {}
  const text = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 80) : undefined)
  const num = (v: unknown) => {
    const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN
    return Number.isFinite(n) ? n : undefined
  }
  return {
    ip: request.headers.get('cf-connecting-ip') ?? '',
    ua: (request.headers.get('user-agent') ?? '').slice(0, 300),
    country: text(cf.country),
    region: text(cf.region),
    city: text(cf.city),
    lat: num(cf.latitude),
    lon: num(cf.longitude),
    tz: text(cf.timezone),
  }
}

function refHost(referrer: string | undefined): string | null {
  if (!referrer) return null
  try {
    return new URL(referrer).host.replace(/^www\./, '').slice(0, 100) || null
  } catch {
    return null
  }
}

const clip = (value: string | undefined, max: number) => (value ? value.slice(0, max) : null)

/**
 * Records one event. Returns false when it was dropped: no database, recording paused for the
 * day, or this visitor is over their daily limit.
 */
export async function record(db: D1Database | undefined, input: EventInput, who: Who, options: { now?: number; dailyLimit?: number } = {}): Promise<boolean> {
  if (!db) return false
  const now = options.now ?? Date.now()
  const day = dayOf(now)
  if (pausedDay === day) return false
  const limit = options.dailyLimit ?? DEFAULT_DAILY_EVENT_LIMIT
  await ensureSchema(db)
  const id = await visitorId(who.ip, who.ua)
  const agent = describeAgent(who.ua)

  const results = await db.batch<{ events?: number; id?: number }>([
    db.prepare('INSERT INTO usage (day, events) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET events = events + 1 RETURNING events').bind(day),
    db
      .prepare(
        `INSERT INTO visitors (id, first_ts, last_ts, day, day_hits, ip, country, region, city, lat, lon, tz, device, browser, os, width, lang)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           last_ts = excluded.last_ts,
           day_hits = CASE WHEN visitors.day = excluded.day THEN visitors.day_hits + 1 ELSE 1 END,
           day = excluded.day,
           country = COALESCE(excluded.country, visitors.country), region = COALESCE(excluded.region, visitors.region),
           city = COALESCE(excluded.city, visitors.city), lat = COALESCE(excluded.lat, visitors.lat), lon = COALESCE(excluded.lon, visitors.lon),
           tz = COALESCE(excluded.tz, visitors.tz), width = COALESCE(excluded.width, visitors.width), lang = COALESCE(excluded.lang, visitors.lang)`,
      )
      .bind(
        id, now, now, day, who.ip || null, who.country ?? null, who.region ?? null, who.city ?? null, who.lat ?? null, who.lon ?? null,
        clip(input.tz ?? who.tz, 60), agent.device, agent.browser, agent.os,
        Number.isFinite(input.width) ? Math.round(input.width!) : null, clip(input.lang, 20),
      ),
    // Only written while the day's total and this visitor's count are under their limits.
    db
      .prepare(
        `INSERT INTO events (ts, day, kind, visitor, member, target, name, path, ref_host, ref_url, tag, active_ms)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT events FROM usage WHERE day = ?) <= ? AND (SELECT day_hits FROM visitors WHERE id = ?) <= ?
         RETURNING id`,
      )
      .bind(
        now, day, input.kind, id, clip(input.member, 80), clip(input.target, 80), clip(input.name, 80), clip(input.path, 200),
        refHost(input.referrer), clip(input.referrer, 300), clip(input.tag, 80),
        Number.isFinite(input.activeMs) ? Math.max(0, Math.round(input.activeMs!)) : null,
        day, limit, id, VISITOR_DAILY_LIMIT,
      ),
  ])
  const events = results[0].results[0]?.events ?? 0
  const written = results[2].results.length > 0

  // Stop touching the database for the rest of the day once the limit is passed.
  if (events > limit) pausedDay = day
  return written
}

/** Counts one request from a bot, by name and day. */
export async function tallyBot(db: D1Database | undefined, name: string, now = Date.now()): Promise<void> {
  if (!db) return
  const day = dayOf(now)
  if (pausedDay === day) return
  await ensureSchema(db)
  await db.prepare('INSERT INTO bots (day, name, count) VALUES (?, ?, 1) ON CONFLICT (day, name) DO UPDATE SET count = count + 1').bind(day, name).run()
}

/** For tests: forget that recording was paused. */
export function resetPause(): void {
  pausedDay = ''
}
