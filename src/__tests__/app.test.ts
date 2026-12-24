import { describe, expect, it } from 'vitest'
import app from '../index'
import ring from '../generated/ring.json'
import { allowsFraming } from '../frame'
import { Page } from '../page'

const members = ring.members
const get = (path: string) => app.request(`https://ring.test${path}`)

describe('routes', () => {
  it('serves the page with every member', async () => {
    const res = await get('/')
    expect(res.status).toBe(200)
    const html = await res.text()
    for (const member of members) expect(html).toContain(member.name)
    expect(html).toContain('https://ring.test/embed.js')
  })

  it('points link previews at an absolute image URL', async () => {
    const html = await (await get('/')).text()
    expect(html).toContain('<meta property="og:image" content="https://ring.test/og.jpg"')
    expect(html).toContain('rel="apple-touch-icon"')
  })

  it('labels every panel with its heading and separates Wander status from errors', async () => {
    const html = await (await get('/')).text()
    for (const panel of ['home', 'about', 'members', 'wander', 'join']) {
      expect(html).toContain(`id="${panel}" aria-labelledby="${panel}-title"`)
      expect(html).toContain(`<h${panel === 'home' ? 1 : 2} id="${panel}-title"`)
    }
    expect(html).toContain('<h2 id="wander-title" class="sr">Wander</h2>')
    expect(html).toContain('id="wander" aria-labelledby="wander-title" tabindex="-1"')
    expect(html).toContain('id="none" role="status"')
    expect(html).toContain('id="fb-note" role="status"')
    expect(html).toContain('id="fb-error" role="alert"')
  })

  it('renders a polite empty state when there are no members', async () => {
    const html = await Page({ members: [], hikers: 0, origin: 'https://ring.test' }).toString()
    expect(html).toContain('id="none" role="status">No members yet.')
    expect(html).toContain('id="fb-note" role="status">No members yet.')
    expect(html).not.toContain('class="row"')
  })

  it('renders optional social links for members in the directory', async () => {
    const html = await Page({
      members: [
        {
          slug: 'jane-doe',
          name: 'Jane Doe',
          url: 'https://jane.com',
          from: 'Oakland',
          instagram: 'https://instagram.com/jane',
          x: 'https://x.com/jane',
          linkedin: 'https://linkedin.com/in/jane',
        },
        {
          slug: 'john-doe',
          name: 'John Doe',
          url: 'https://john.com',
        },
      ],
      hikers: 2,
      origin: 'https://ring.test',
    }).toString()
    expect(html).toContain('href="https://instagram.com/jane"')
    expect(html).toContain('aria-label="Jane Doe on Instagram"')
    expect(html).toContain('href="https://x.com/jane"')
    expect(html).toContain('aria-label="Jane Doe on X"')
    expect(html).toContain('href="https://linkedin.com/in/jane"')
    expect(html).toContain('aria-label="Jane Doe on LinkedIn"')
    expect(html).toContain('class="mono dash"')
  })

  it('next and prev walk the ring and wrap', async () => {
    const first = members[0]
    const last = members[members.length - 1]
    expect((await get(`/next/${last.slug}`)).headers.get('location')).toBe(first.url)
    expect((await get(`/prev/${first.slug}`)).headers.get('location')).toBe(last.url)
    expect((await get(`/next/${first.slug}`)).headers.get('location')).toBe(members[1].url)
  })

  it('sends unknown members home', async () => {
    const res = await get('/next/not-a-member')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/')
  })

  it('random picks a member other than the one you came from', async () => {
    for (let i = 0; i < 20; i++) {
      const to = (await get(`/random?from=${members[0].slug}`)).headers.get('location')
      expect(members.slice(1).map((x) => x.url)).toContain(to)
    }
  })

  it('lists members for other sites to read', async () => {
    const res = await get('/api/members')
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(await res.json()).toHaveLength(members.length)
  })
})

describe('allowsFraming', () => {
  it('reads X-Frame-Options and frame-ancestors', () => {
    expect(allowsFraming(new Headers())).toBe(true)
    expect(allowsFraming(new Headers({ 'x-frame-options': 'DENY' }))).toBe(false)
    expect(allowsFraming(new Headers({ 'content-security-policy': "default-src 'self'" }))).toBe(true)
    expect(allowsFraming(new Headers({ 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" }))).toBe(false)
    expect(allowsFraming(new Headers({ 'content-security-policy': 'frame-ancestors *' }))).toBe(true)
  })
})
