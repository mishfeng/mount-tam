// Analytics screens: who visits the ring and each member's site, read from the D1 database.
import type { Context, Hono } from 'hono'
import type { Child } from 'hono/jsx'
import {
  RANGES,
  botRows,
  breakdown,
  daily,
  eventsToday,
  places,
  rangeStart,
  ringRows,
  setLabel,
  sourceCategory,
  totals,
  visitorDetail,
  visitorRows,
  type Filter,
  type Place,
  type Range,
  type Row,
  type Scope,
  type TimelineEvent,
} from '../analytics/queries'
import { DEFAULT_DAILY_EVENT_LIMIT } from '../analytics/store'
import type { Member } from '../members'
import type { Session } from './session'
import { Layout, Notice, when } from './ui'

type Env = { Bindings: { DB?: D1Database; ANALYTICS_DAILY_EVENT_LIMIT?: string }; Variables: { session: Session } }
type Ctx = Context<Env>

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'sources', label: 'Sources' },
  { id: 'audience', label: 'Audience' },
  { id: 'ring', label: 'Ring' },
  { id: 'visitors', label: 'Visitors' },
] as const
type Tab = (typeof TABS)[number]['id']
const RANGE_LABELS: Record<Range, string> = { '24h': '24 hours', '7d': '7 days', '30d': '30 days', '90d': '90 days', '1y': '1 year', all: 'All time' }

interface View {
  tab: Tab
  range: Range
  scope: Scope
  q: string
}

const scopeValue = (scope: Scope) => (scope.type === 'member' ? scope.slug : scope.type === 'members' ? 'members' : '')

function href(view: View, change: Partial<View> = {}): string {
  const next = { ...view, ...change }
  const params = new URLSearchParams()
  if (next.tab !== 'overview') params.set('tab', next.tab)
  if (next.range !== '7d') params.set('range', next.range)
  if (scopeValue(next.scope)) params.set('scope', scopeValue(next.scope))
  if (next.q && next.tab === 'visitors') params.set('q', next.q)
  const query = params.toString()
  return `/admin/analytics${query ? `?${query}` : ''}`
}

const number = (n: number) => n.toLocaleString('en-US')
const iso = (ts: number) => new Date(ts).toISOString()

function duration(ms: number | null): string {
  if (ms === null) return 'No data'
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

/** Dots on a world map, sized by visitors. Longitude and latitude are plotted directly (equirectangular). */
const WorldMap = ({ spots }: { spots: Place[] }) => {
  const most = Math.max(1, ...spots.map((p) => p.visitors))
  return (
    <figure class="map">
      <svg viewBox="0 0 1000 420" role="img" aria-label={`World map with ${spots.length} visitor locations`}>
        <image href="/world.svg" x="0" y="0" width="1000" height="500" />
        {spots.map((p) => (
          <circle cx={(((p.lon + 180) / 360) * 1000).toFixed(1)} cy={(((90 - p.lat) / 180) * 500).toFixed(1)} r={(3 + 9 * Math.sqrt(p.visitors / most)).toFixed(1)}>
            <title>{`${[p.city, p.country].filter(Boolean).join(', ') || 'Unknown place'}: ${number(p.visitors)} ${p.visitors === 1 ? 'visitor' : 'visitors'}`}</title>
          </circle>
        ))}
      </svg>
      {!spots.length && <figcaption class="muted">No located visitors in this period.</figcaption>}
    </figure>
  )
}

const Bars = ({ title, rows, unit = 'visitors', note }: { title: string; rows: { label: string; visitors?: number; views: number }[]; unit?: 'visitors' | 'views'; note?: (label: string) => Child }) => {
  const value = (r: { visitors?: number; views: number }) => (unit === 'visitors' ? (r.visitors ?? 0) : r.views)
  const most = Math.max(1, ...rows.map(value))
  return (
    <section class="panel list">
      <h2>{title}</h2>
      {rows.length ? (
        <ol>
          {rows.map((r) => (
            <li style={`--share:${((value(r) / most) * 100).toFixed(1)}%`}>
              <span>{r.label}{note?.(r.label)}</span>
              <b>{number(value(r))}</b>
            </li>
          ))}
        </ol>
      ) : (
        <p class="muted">Nothing recorded in this period.</p>
      )}
    </section>
  )
}

const Chart = ({ days }: { days: { day: string; views: number; visitors: number }[] }) => {
  const most = Math.max(1, ...days.map((d) => d.views))
  return (
    <section class="panel">
      <h2>Views per day</h2>
      {days.length ? (
        <div class="chart" role="img" aria-label="Views per day">
          {days.map((d) => (
            <span style={`--h:${((d.views / most) * 100).toFixed(1)}%`} title={`${d.day}: ${number(d.views)} views, ${number(d.visitors)} visitors`} />
          ))}
        </div>
      ) : (
        <p class="muted">Nothing recorded in this period.</p>
      )}
      {days.length > 0 && <p class="mono axis"><span>{days[0].day}</span><span>{days[days.length - 1].day}</span></p>}
    </section>
  )
}

function describe(e: TimelineEvent, names: Map<string, string>): string {
  const member = (slug: string | null) => (slug ? (names.get(slug) ?? slug) : 'the ring')
  if (e.kind === 'view') return `Viewed mount-tam.com${e.path ?? '/'}`
  if (e.kind === 'leave') return `Left after ${duration(e.active_ms)} on the page`
  if (e.kind === 'widget') return `Viewed ${member(e.member)}'s site${e.path ? ` (${e.path})` : ''}${e.name === 'iframe' ? ', iframe widget' : ''}`
  if (e.kind === 'click') return `Clicked ${e.name ?? 'a ring link'} from ${member(e.member)} to ${member(e.target)}`
  return e.name?.startsWith('panel:') ? `Opened the ${e.name.slice(6)} panel` : (e.name ?? 'Event')
}

export function registerAnalytics(admin: Hono<any>, { members }: { members: Member[] }) {
  const app = admin as Hono<Env>
  const names = new Map(members.map((m) => [m.slug, m.name]))

  const off = (c: Ctx) =>
    c.html(
      <Layout title="Analytics" session={c.get('session')} current="analytics">
        <Notice kind="warn">Analytics is off: this deployment has no database attached. The README explains how the deploy creates it.</Notice>
      </Layout>,
    )

  const unreachable = (c: Ctx, error: unknown) => {
    console.error('admin: analytics query failed', error)
    return c.html(
      <Layout title="Analytics" session={c.get('session')} current="analytics">
        <Notice kind="error">The analytics database did not answer. It may be over its daily limit, which resets at midnight UTC. The ring itself is not affected.</Notice>
      </Layout>,
      503,
    )
  }

  function viewOf(c: Ctx): View {
    const tab = c.req.query('tab')
    const range = c.req.query('range') ?? ''
    const scope = c.req.query('scope') ?? ''
    return {
      tab: TABS.some((t) => t.id === tab) ? (tab as Tab) : 'overview',
      range: Object.hasOwn(RANGES, range) ? (range as Range) : '7d',
      scope: scope === 'members' ? { type: 'members' } : names.has(scope) ? { type: 'member', slug: scope } : { type: 'site' },
      q: (c.req.query('q') ?? '').trim().slice(0, 80),
    }
  }

  app.get('/analytics', async (c) => {
    const db = c.env.DB
    if (!db) return off(c)
    const view = viewOf(c)
    const filter: Filter = { scope: view.scope, since: rangeStart(view.range) }
    const limit = Number(c.env.ANALYTICS_DAILY_EVENT_LIMIT) || DEFAULT_DAILY_EVENT_LIMIT
    const onSite = view.scope.type === 'site'
    const what = view.scope.type === 'member' ? `${names.get(view.scope.slug)}'s site` : onSite ? 'mount-tam.com' : 'all member sites'

    let body: Child
    let used: number
    try {
      used = await eventsToday(db)
      if (view.tab === 'overview') {
        const [sum, days, spots, pages] = await Promise.all([totals(db, filter), daily(db, filter), places(db, filter), breakdown(db, filter, 'page')])
        body = (
          <>
            <div class="cards tight">
              <div class="card"><span class="label">Visitors</span><b>{number(sum.visitors)}</b><span class="sub">different people</span></div>
              <div class="card"><span class="label">Visits</span><b>{number(sum.visits)}</b><span class="sub">separate sittings</span></div>
              <div class="card"><span class="label">Page views</span><b>{number(sum.views)}</b><span class="sub">on {what}</span></div>
              {onSite && <div class="card"><span class="label">Time per view</span><b class="small">{duration(sum.activeMs)}</b><span class="sub">tab visible</span></div>}
              <div class="card"><span class="label">Bots</span><b>{number(sum.bots)}</b><span class="sub">requests, whole ring, not counted above</span></div>
            </div>
            <Chart days={days} />
            <section class="panel"><h2>Where visitors are</h2><WorldMap spots={spots} /></section>
            <Bars title={onSite ? 'Pages' : 'Pages on member sites'} rows={pages} unit="views" />
          </>
        )
      } else if (view.tab === 'sources') {
        const [sources, tags, bots] = await Promise.all([breakdown(db, filter, 'source', 500), breakdown(db, filter, 'tag'), botRows(db, filter.since)])
        const groups = new Map<string, Row>()
        for (const s of sources) {
          const key = sourceCategory(s.label)
          const g = groups.get(key) ?? { label: key, views: 0, visitors: 0 }
          groups.set(key, { label: key, views: g.views + s.views, visitors: g.visitors + s.visitors })
        }
        body = (
          <div class="grid">
            {/* Views add up across sites; visitors would be counted once per site they came from. */}
            <Bars title="Kind of source, by views" rows={[...groups.values()].sort((a, b) => b.views - a.views)} unit="views" />
            <Bars title="Referring sites" rows={sources.slice(0, 30)} />
            <Bars title="Tagged links (?ref= or ?utm_source=)" rows={tags} />
            <Bars title="Bots, whole ring" rows={bots} unit="views" />
          </div>
        )
      } else if (view.tab === 'audience') {
        const [spots, countries, cities, devices, browsers, systems, widths, languages, zones] = await Promise.all([
          places(db, filter),
          ...(['country', 'city', 'device', 'browser', 'os', 'width', 'language', 'timezone'] as const).map((d) => breakdown(db, filter, d)),
        ] as [Promise<Place[]>, ...Promise<Row[]>[]])
        body = (
          <>
            <section class="panel"><h2>Where visitors are</h2><WorldMap spots={spots} /></section>
            <div class="grid">
              <Bars title="Countries" rows={countries} />
              <Bars title="Cities" rows={cities} />
              <Bars title="Devices" rows={devices} />
              <Bars title="Browsers" rows={browsers} />
              <Bars title="Operating systems" rows={systems} />
              <Bars title="Screen width" rows={widths} />
              <Bars title="Languages" rows={languages} />
              <Bars title="Time zones" rows={zones} />
            </div>
          </>
        )
      } else if (view.tab === 'ring') {
        const rows = await ringRows(db, filter.since)
        const listed = [...new Set([...members.map((m) => m.slug), ...rows.keys()])]
          .map((slug) => rows.get(slug) ?? { member: slug, views: 0, visitors: 0, next: 0, prev: 0, random: 0, arrivals: 0 })
          .sort((a, b) => b.views - a.views || a.member.localeCompare(b.member))
        body = (
          <>
            <p>Widget views are pages on a member's site that showed the widget. Clicks out left that member through the ring; arrivals were sent to them by the ring. This tab always covers every member.</p>
            <div class="scroll">
              <table>
                <thead><tr><th>Member</th><th>Widget views</th><th>Visitors</th><th>Next</th><th>Previous</th><th>Random</th><th>Arrivals</th><th /></tr></thead>
                <tbody>
                  {listed.map((r) => (
                    <tr>
                      <td><b>{names.get(r.member) ?? r.member}</b><span class="slug">{r.member}</span></td>
                      <td>{number(r.views)}</td><td>{number(r.visitors)}</td><td>{number(r.next)}</td><td>{number(r.prev)}</td><td>{number(r.random)}</td><td>{number(r.arrivals)}</td>
                      <td>{names.has(r.member) && <a href={href(view, { tab: 'overview', scope: { type: 'member', slug: r.member } })}>Map and details</a>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )
      } else {
        const rows = await visitorRows(db, filter, view.q)
        body = (
          <>
            <form class="search" method="get" action="/admin/analytics">
              <input type="hidden" name="tab" value="visitors" />
              <input type="hidden" name="range" value={view.range} />
              <input type="hidden" name="scope" value={scopeValue(view.scope)} />
              <input name="q" value={view.q} placeholder="City, country, IP address or label" aria-label="Search visitors" />
              <button class="button small" type="submit">Search</button>
            </form>
            <div class="scroll">
              <table>
                <thead><tr><th>Visitor</th><th>Place</th><th>Device</th><th>Events</th><th>Last seen</th></tr></thead>
                <tbody>
                  {rows.map((v) => (
                    <tr>
                      <td><a href={`/admin/analytics/visitors/${v.id}`}><b>{v.label ?? v.ip ?? v.id}</b></a>{v.label && <span class="slug">{v.ip}</span>}</td>
                      <td>{[v.city, v.country].filter(Boolean).join(', ') || 'Unknown'}</td>
                      <td>{[v.device, v.browser, v.os].filter(Boolean).join(' · ')}</td>
                      <td>{number(v.events)}</td>
                      <td>{when(iso(v.last_ts))}</td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colspan={5} class="muted">No visitors match.</td></tr>}
                </tbody>
              </table>
            </div>
            {rows.length === 100 && <p class="muted">Showing the 100 most recent.</p>}
          </>
        )
      }
    } catch (error) {
      return unreachable(c, error)
    }

    return c.html(
      <Layout title="Analytics" session={c.get('session')} current="analytics">
        {used >= limit ? (
          <Notice kind="warn">Recording is paused until midnight Pacific: today's limit of {number(limit)} events was reached.</Notice>
        ) : used >= limit * 0.7 ? (
          <Notice kind="info">{number(used)} of today's {number(limit)} events are used. Recording pauses at the limit.</Notice>
        ) : null}
        <div class="filters">
          <nav class="tabs" aria-label="Analytics sections">
            {TABS.map((t) => <a href={href(view, { tab: t.id })} aria-current={t.id === view.tab ? 'page' : undefined}>{t.label}</a>)}
          </nav>
          <nav class="tabs" aria-label="Period">
            {(Object.keys(RANGES) as Range[]).map((r) => <a href={href(view, { range: r })} aria-current={r === view.range ? 'page' : undefined}>{RANGE_LABELS[r]}</a>)}
          </nav>
          <form method="get" action="/admin/analytics">
            {view.tab !== 'overview' && <input type="hidden" name="tab" value={view.tab} />}
            <input type="hidden" name="range" value={view.range} />
            <label class="pick">
              <span class="label">Showing</span>
              <select name="scope">
                <option value="" selected={onSite}>mount-tam.com</option>
                <option value="members" selected={view.scope.type === 'members'}>All member sites</option>
                {members.map((m) => <option value={m.slug} selected={view.scope.type === 'member' && view.scope.slug === m.slug}>{m.name}</option>)}
              </select>
            </label>
            <button class="button small ghost" type="submit">Show</button>
          </form>
        </div>
        {body}
        <p class="muted foot">Days are Pacific Time. Ad blockers hide some visits, so treat counts as a minimum. Your own visits while signed in are not recorded.</p>
      </Layout>,
    )
  })

  app.get('/analytics/visitors/:id', async (c) => {
    const db = c.env.DB
    if (!db) return off(c)
    const session = c.get('session')
    let found: Awaited<ReturnType<typeof visitorDetail>>
    try {
      found = await visitorDetail(db, c.req.param('id'))
    } catch (error) {
      return unreachable(c, error)
    }
    if (!found) {
      return c.html(<Layout title="Visitor" session={session} current="analytics"><Notice kind="error">No such visitor.</Notice><p><a href="/admin/analytics?tab=visitors">Back to visitors</a></p></Layout>, 404)
    }
    const { visitor: v, events } = found
    const spot: Place[] = v.lat !== null && v.lon !== null ? [{ city: v.city, country: v.country, lat: v.lat, lon: v.lon, visitors: 1 }] : []
    return c.html(
      <Layout title={v.label ?? 'Visitor'} session={session} current="analytics">
        <p><a href="/admin/analytics?tab=visitors">Back to visitors</a></p>
        {c.req.query('done') && <Notice kind="ok">Label saved.</Notice>}
        <div class="cards">
          <div class="card"><span class="label">IP address</span><b class="small">{v.ip ?? 'Unknown'}</b><span class="sub">id {v.id}</span></div>
          <div class="card"><span class="label">Place</span><b class="small">{[v.city, v.region, v.country].filter(Boolean).join(', ') || 'Unknown'}</b><span class="sub">{v.tz ?? ''}</span></div>
          <div class="card"><span class="label">Device</span><b class="small">{[v.device, v.browser, v.os].filter(Boolean).join(' · ') || 'Unknown'}</b><span class="sub">{[v.width ? `${v.width} px wide` : '', v.lang].filter(Boolean).join(' · ')}</span></div>
          <div class="card"><span class="label">First seen</span><b class="small">{when(iso(v.first_ts))}</b><span class="sub">last {when(iso(v.last_ts))}</span></div>
        </div>
        {v.ip && (
          <form class="panel" method="post" action="/admin/analytics/label">
            <input type="hidden" name="csrf" value={session.csrf} />
            <input type="hidden" name="ip" value={v.ip} />
            <input type="hidden" name="visitor" value={v.id} />
            <label><span class="label">Label for this IP address</span><input name="label" value={v.label ?? ''} maxlength={60} placeholder="e.g. Mack's laptop; leave empty to remove" autocomplete="off" /></label>
            <button class="button small" type="submit">Save label</button>
          </form>
        )}
        <section class="panel"><h2>Location</h2><WorldMap spots={spot} /></section>
        <h2>Timeline</h2>
        <ol class="runs timeline">
          {events.map((e) => (
            <li>
              <span class="mono">{when(iso(e.ts))}</span>
              <span>{describe(e, names)}</span>
              {(e.ref_host || e.tag) && <span class="muted">{[e.ref_host && `from ${e.ref_host}`, e.tag && `tag ${e.tag}`].filter(Boolean).join(' · ')}</span>}
            </li>
          ))}
          {!events.length && <li class="muted">No events kept for this visitor.</li>}
        </ol>
        {events.length === 300 && <p class="muted">Showing the 300 most recent events.</p>}
      </Layout>,
    )
  })

  app.post('/analytics/label', async (c) => {
    const db = c.env.DB
    if (!db) return off(c)
    const form = await c.req.parseBody()
    const ip = typeof form.ip === 'string' ? form.ip.trim().slice(0, 64) : ''
    const visitor = typeof form.visitor === 'string' && /^[a-f0-9]{1,64}$/.test(form.visitor) ? form.visitor : ''
    if (!ip) return c.redirect('/admin/analytics?tab=visitors', 303)
    try {
      await setLabel(db, ip, typeof form.label === 'string' ? form.label : '')
    } catch (error) {
      return unreachable(c, error)
    }
    return c.redirect(visitor ? `/admin/analytics/visitors/${visitor}?done=1` : '/admin/analytics?tab=visitors', 303)
  })
}
