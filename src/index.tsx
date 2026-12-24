import { Hono } from 'hono'
import { cors } from 'hono/cors'
import ring from './generated/ring.json'
import { createAdmin, type AdminEnv } from './admin'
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

  app.route('/admin', createAdmin(data))

  app.get('/', (c) => {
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
    return (c: {
      req: { param: (k: string) => string }
      redirect: (url: string, status: 302) => Response
      header: (k: string, v: string) => void
    }) => {
      c.header('Cache-Control', 'no-store')
      const slug = c.req.param('slug')
      if (!isValidSlug(slug)) return c.redirect('/', 302)
      const ordered = activeRing()
      const to = neighbour(ordered, slug, direction)
      if (to && to.slug !== slug) return c.redirect(to.url, 302)
      // If a known member is currently failing healthcheck, still send their visitors to a live site.
      if (ordered.length && allMembers.some((m) => m.slug === slug)) {
        const fallback = direction === 1 ? ordered[0] : ordered[ordered.length - 1]
        if (fallback.slug !== slug) return c.redirect(fallback.url, 302)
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
    return c.redirect(pick ? pick.url : '/', 302)
  })

  app.get('/embed/:slug', (c) => {
    c.header('Cache-Control', 'no-store')
    const slug = c.req.param('slug')
    const member = isValidSlug(slug) ? allMembers.find((m) => m.slug === slug) : undefined
    if (!member) return c.html(<p>Unknown member. <a href="/">Back to the ring</a></p>, 404)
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

export default createApp(ring as RingData)
