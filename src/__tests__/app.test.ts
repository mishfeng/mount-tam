import { describe, expect, it } from 'vitest'
import app, { createApp } from '../index'
import ring from '../generated/ring.json'
import { allowsFraming } from '../frame'
import { partitionByHealth } from '../health'
import { dailyRingOrder, type Member } from '../members'
import { Page } from '../page'

const { alive } = partitionByHealth(ring.members as Member[], ring.health?.failures ?? {})
const members = dailyRingOrder(alive)
const get = (path: string) => app.request(`https://ring.test${path}`)

describe('routes', () => {
  it('serves the page with every member and one-click PR onboarding', async () => {
    const res = await get('/')
    expect(res.status).toBe(200)
    const html = await res.text()
    for (const member of members) expect(html).toContain(member.name)
    expect(html).toContain('https://ring.test/embed/')
    expect(html).toContain('https://github.com/wallacelhtang/mount-tam/new/main?filename=members%2Fyour-name.json')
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
    const at = (label: string) => html.indexOf(`aria-label="Jane Doe on ${label}"`)
    expect(at('LinkedIn')).toBeLessThan(at('Instagram'))
    expect(at('Instagram')).toBeLessThan(at('X'))
    expect(html).toContain('class="mono dash"')
  })

  it('next and prev walk the ring and wrap', async () => {
    const fixture: Member[] = [
      { slug: 'a', name: 'Alice', url: 'https://a.test' },
      { slug: 'b', name: 'Bob', url: 'https://b.test' },
      { slug: 'c', name: 'Carol', url: 'https://c.test' },
    ]
    const ordered = dailyRingOrder(fixture, '2026-12-23')
    const testApp = createApp({ hikers: 3, members: fixture }, () => '2026-12-23')
    const first = ordered[0]
    const last = ordered[ordered.length - 1]
    expect((await testApp.request(`https://ring.test/next/${last.slug}`)).headers.get('location')).toBe(first.url)
    expect((await testApp.request(`https://ring.test/prev/${first.slug}`)).headers.get('location')).toBe(last.url)
    expect((await testApp.request(`https://ring.test/next/${first.slug}`)).headers.get('location')).toBe(ordered[1].url)
  })

  it('sends unknown members home', async () => {
    const res = await get('/next/not-a-member')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/')
  })

  it('random picks a member other than the one you came from', async () => {
    const fixture: Member[] = [
      { slug: 'a', name: 'Alice', url: 'https://a.test' },
      { slug: 'b', name: 'Bob', url: 'https://b.test' },
      { slug: 'c', name: 'Carol', url: 'https://c.test' },
    ]
    const testApp = createApp({ hikers: 3, members: fixture }, () => '2026-12-23')
    for (let i = 0; i < 20; i++) {
      const to = (await testApp.request('https://ring.test/random?from=a')).headers.get('location')
      expect(['https://b.test', 'https://c.test']).toContain(to)
    }
  })

  it('lists members for other sites to read', async () => {
    const res = await get('/api/members')
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(await res.json()).toHaveLength(members.length)
  })

  it('serves customizable /embed/:slug iframe with config and query overrides', async () => {
    const customApp = createApp(
      {
        hikers: 2,
        members: [
          {
            slug: 'jane',
            name: 'Jane Doe',
            url: 'https://jane.com',
            embed: {
              colors: { border: '#111111', text: '#222222', links: '#333333', on_links: '#ffffff' },
              font_stack: '"IBM Plex Mono", monospace',
              font_size: '14px',
              stylesheets: ['https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&display=swap'],
            },
          },
          { slug: 'john', name: 'John Doe', url: 'https://john.com' },
        ],
      },
      () => '2026-12-23',
    )

    const res = await customApp.request(
      'https://ring.test/embed/jane?text_color=%23abcdef&bg_color=%23101010&border_color=javascript:alert(1)',
    )
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('Jane Doe @ mount tam')
    expect(html).toContain('href="https://ring.test/prev/jane"')
    expect(html).toContain('href="https://ring.test/next/jane"')
    expect(html).toContain('href="https://ring.test/random?from=jane"')
    expect(html).toContain('color:#abcdef')
    expect(html).toContain('background:#101010')
    // Unsafe query param is ignored and falls back to member's configured border color.
    expect(html).toContain('border:1.5px solid #111111')
    expect(html).not.toContain('javascript:alert')
    expect(html).toContain('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&amp;display=swap')

    expect((await customApp.request('https://ring.test/embed/nobody')).status).toBe(404)
  })

  it('excludes healthcheck-failed members from the live ring and lists them in failures', async () => {
    const customApp = createApp(
      {
        hikers: 3,
        members: [
          { slug: 'alice', name: 'Alice', url: 'https://alice.com' },
          { slug: 'bob', name: 'Bob', url: 'https://bob.com' },
          { slug: 'carol', name: 'Carol', url: 'https://carol.com' },
        ],
        health: {
          checkedAt: '2026-12-23T08:00:00.000Z',
          failures: { carol: 'embed missing from site' },
        },
      },
      () => '2026-12-23',
    )

    const apiMembers = (await (await customApp.request('https://ring.test/api/members')).json()) as Member[]
    expect(apiMembers.map((m) => m.slug).sort()).toEqual(['alice', 'bob'])

    const html = await (await customApp.request('https://ring.test/')).text()
    expect(html).toContain('id="failures"')
    expect(html).toContain('embed missing from site')
    expect(html).toContain('Carol')

    // Even if Carol's visitors click /next/carol, they land on a healthy member.
    const nextFromFailed = await customApp.request('https://ring.test/next/carol')
    expect(nextFromFailed.status).toBe(302)
    expect(['https://alice.com', 'https://bob.com']).toContain(nextFromFailed.headers.get('location'))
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
