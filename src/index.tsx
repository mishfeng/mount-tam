import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { cors } from 'hono/cors'
import ring from './generated/ring.json'
import { createAdmin, type AdminEnv } from './admin'
import { SESSION_COOKIE, openSession } from './admin/session'
import { parseMessage } from './analytics/collect'
import { botName, record, tallyBot, whoIs, type EventInput } from './analytics/store'
import type { SiteContent } from './content'
import { EmbedPage } from './embed'
import { allowsFraming } from './frame'
import { partitionByHealth, type HealthReport } from './health'
import { dailyRingOrder, isValidSlug, neighbour, todayUtc, type Member } from './members'
import { Page } from './page'

export interface RingData {
  hikers: number
  members: Member[]
  health?: HealthReport
  content?: SiteContent
}

export function createApp(data: RingData, getDateKey: () => string = todayUtc) {
  const allMembers = data.members
  const failures = data.health?.failures ?? {}
  const { alive, failed } = partitionByHealth(allMembers.filter((m) => !m.paused), failures)
  const activeRing = () => dailyRingOrder(alive, getDateKey())

  const app = new Hono<{ Bindings: AdminEnv }>()

  /** Records an analytics event after the response is sent; bots are only counted by name. */
  function track(c: Context<{ Bindings: AdminEnv }>, input: EventInput): void {
    const db = c.env?.DB
    if (!db) return
    const who = whoIs(c.req.raw)
    const bot = botName(who.ua)
    const limit = Number(c.env.ANALYTICS_DAILY_EVENT_LIMIT) || undefined
    const work = (bot ? tallyBot(db, bot) : record(db, input, who, { dailyLimit: limit })).catch((error) => console.error('analytics: could not record', error))
    try {
      c.executionCtx.waitUntil(work)
    } catch {
      // No execution context outside the Workers runtime; the write still runs.
    }
  }

  app.route('/admin', createAdmin(data))

  app.get('/', (c) => {
    // People are counted by the tracker in the page; bots rarely run it, so they are counted here.
    const bot = botName(c.req.header('user-agent'))
    if (bot) track(c, { kind: 'view' })
    const ordered = activeRing()
    return c.html(
      <Page
        members={ordered}
        failed={failed}
        hikers={data.hikers}
        origin={new URL(c.req.url).origin}
        dateKey={getDateKey()}
        content={data.content}
      />,
    )
  })

  function step(direction: 1 | -1) {
    return (c: Context<{ Bindings: AdminEnv }>) => {
      c.header('Cache-Control', 'no-store')
      const slug = c.req.param('slug') ?? ''
      if (!isValidSlug(slug)) return c.redirect('/', 302)
      const known = allMembers.some((m) => m.slug === slug)
      const go = (to: Member) => {
        if (known) track(c, { kind: 'click', name: direction === 1 ? 'next' : 'prev', member: slug, target: to.slug })
        return c.redirect(to.url, 302)
      }
      const ordered = activeRing()
      const to = neighbour(ordered, slug, direction)
      if (to && to.slug !== slug) return go(to)
      // If a known member is currently failing healthcheck, still send their visitors to a live site.
      if (ordered.length && known) {
        const fallback = direction === 1 ? ordered[0] : ordered[ordered.length - 1]
        if (fallback.slug !== slug) return go(fallback)
      }
      return c.redirect('/', 302)
    }
  }
  app.get('/next/:slug', step(1))
  app.get('/prev/:slug', step(-1))

  app.get('/random', (c) => {
    c.header('Cache-Control', 'no-store')
    const from = c.req.query('from')
    const others = activeRing().filter((m) => m.slug !== from)
    const pick = others[Math.floor(Math.random() * others.length)]
    if (pick) track(c, { kind: 'click', name: 'random', member: from && allMembers.some((m) => m.slug === from) ? from : undefined, target: pick.slug })
    return c.redirect(pick ? pick.url : '/', 302)
  })

  app.get('/embed/:slug', (c) => {
    c.header('Cache-Control', 'no-store')
    const slug = c.req.param('slug')
    const member = isValidSlug(slug) ? allMembers.find((m) => m.slug === slug) : undefined
    if (!member) return c.html(<p>Unknown member. <a href="/">Back to the ring</a></p>, 404)
    // The iframe widget loads from here on every page view of the member's site.
    // Browsers usually send only the member's origin here, so a bare "/" says nothing about the page.
    const path = pathOf(c.req.header('referer'))
    track(c, { kind: 'widget', member: member.slug, name: 'iframe', path: path === '/' ? undefined : path })
    return c.html(
      <EmbedPage
        member={member}
        origin={new URL(c.req.url).origin}
        overrides={{
          text: c.req.query('text_color'),
          border: c.req.query('border_color'),
          links: c.req.query('link_color'),
          on_links: c.req.query('on_link_color'),
          background: c.req.query('bg_color'),
        }}
      />,
    )
  })

  app.use('/api/*', cors({ origin: '*' }))

  // Where the tracker on the ring's own pages and the script widget on member sites report.
  // It always answers 204 with nothing in it, whether or not anything was saved.
  app.post('/api/collect', async (c) => {
    const done = c.body(null, 204)
    try {
      if (Number(c.req.header('content-length')) > 2000) return done
      const body = await c.req.text()
      if (body.length > 2000) return done
      const message = parseMessage(JSON.parse(body))
      if (!message) return done
      if (message.kind === 'widget') {
        // Sent from member sites, so other origins are expected; the member must be real.
        const member = allMembers.find((m) => m.slug === message.member)
        if (!member) return done
        // When the browser names the reporting site, it must be that member's site. Pages that
        // hide where they are (Origin: null) are let through, like requests that name nothing.
        const from = c.req.header('origin')
        if (from && from !== 'null' && hostOf(from) !== hostOf(member.url)) return done
      } else {
        // Only the ring's own pages may report these, and the owner's visits do not count.
        const site = c.req.header('sec-fetch-site')
        if (site && site !== 'same-origin') return done
        if (c.env?.SESSION_SECRET && (await openSession(getCookie(c, SESSION_COOKIE), c.env.SESSION_SECRET))) return done
      }
      track(c, message)
    } catch {
      // Malformed reports are ignored.
    }
    return done
  })

  app.get('/api/members', (c) => {
    c.header('Cache-Control', 'public, max-age=300')
    return c.json(activeRing())
  })

  // Tells the Wander page whether a member's site can be shown in a frame.
  app.get('/api/frame/:slug', async (c) => {
    const member = allMembers.find((m) => m.slug === c.req.param('slug'))
    if (!member) return c.json({ frameable: false }, 404)
    let frameable = false
    try {
      const res = await fetch(member.url, { redirect: 'follow', signal: AbortSignal.timeout(5000) })
      frameable = res.ok && allowsFraming(res.headers)
    } catch {
      // Unreachable sites get the fallback card.
    }
    c.header('Cache-Control', 'public, max-age=3600')
    return c.json({ frameable })
  })

  app.notFound((c) => c.html(<p>Nothing here. <a href="/">Back to the ring</a></p>, 404))

  return app
}

/** The path of a URL, or undefined when it is missing or not a URL. */
const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function pathOf(url: string | undefined): string | undefined {
  try {
    return url ? new URL(url).pathname : undefined
  } catch {
    return undefined
  }
}

export default createApp(ring as RingData)
