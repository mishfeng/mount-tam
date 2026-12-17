import { Hono } from 'hono'
import { cors } from 'hono/cors'
import ring from './generated/ring.json'
import { allowsFraming } from './frame'
import { isValidSlug, neighbour, type Member } from './members'
import { Page } from './page'

const members = ring.members as Member[]
const app = new Hono()

app.get('/', (c) => c.html(<Page members={members} hikers={ring.hikers} origin={new URL(c.req.url).origin} />))

function step(direction: 1 | -1) {
  return (c: { req: { param: (k: string) => string }; redirect: (url: string, status: 302) => Response; header: (k: string, v: string) => void }) => {
    c.header('Cache-Control', 'no-store')
    const slug = c.req.param('slug')
    const to = isValidSlug(slug) ? neighbour(members, slug, direction) : undefined
    return c.redirect(to && to.slug !== slug ? to.url : '/', 302)
  }
}
app.get('/next/:slug', step(1))
app.get('/prev/:slug', step(-1))

app.get('/random', (c) => {
  c.header('Cache-Control', 'no-store')
  const from = c.req.query('from')
  const others = members.filter((m) => m.slug !== from)
  const pick = others[Math.floor(Math.random() * others.length)]
  return c.redirect(pick ? pick.url : '/', 302)
})

app.use('/api/*', cors({ origin: '*' }))

app.get('/api/members', (c) => {
  c.header('Cache-Control', 'public, max-age=300')
  return c.json(members)
})

// Tells the Wander page whether a member's site can be shown in a frame.
app.get('/api/frame/:slug', async (c) => {
  const member = members.find((m) => m.slug === c.req.param('slug'))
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

export default app
