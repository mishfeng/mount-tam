import { describe, expect, it } from 'vitest'
import app from '../index'
import ring from '../generated/ring.json'
import { allowsFraming } from '../frame'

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
