import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../index'
import { DEFAULT_CONTENT, applyWidgetDefaults, contactHref, contentProblems, parseAbout, serializeContent, type SiteContent } from '../content'
import { joinPrUrl } from '../page'
import { SESSION_COOKIE, sealSession } from '../admin/session'

const embedSource = readFileSync(new URL('../../public/embed.js', import.meta.url), 'utf8')
// Tests use their own content, never the committed content.json: the owner edits that file from
// the dashboard, and a deploy must not fail because the words changed.
const FIXTURE: SiteContent = {
  site: { title: 'Mount Tam Webring', description: 'A small webring that loops around Mount Tam.' },
  about: '# What’s a webring?\n\nA loop of sites.\n\n# Why Mount Tam?\n\n[Send me a note](contact).',
  contact: { email: 'hello@wallacetang.com', subject: "Let's go watch the sunrise! 🌄" },
  join: {
    steps: ['add the embed', 'create your member file', 'open a pull request'],
    example: { name: 'Your Name', url: 'https://you.com', from: 'City, State or Province', instagram: 'https://instagram.com/you', x: 'https://x.com/you', linkedin: 'https://linkedin.com/in/you' },
  },
  widget: { size: '1rem', color: '', accent: '', fog: '', sequenceSeconds: 6, holdSeconds: 1.2 },
}
const fixtureEmbed = applyWidgetDefaults(embedSource, FIXTURE)
const edit = (change: (c: SiteContent) => void): SiteContent => {
  const copy = structuredClone(FIXTURE)
  change(copy)
  return copy
}

describe('site content', () => {
  it('ships valid content that matches the widget file, whatever it currently says', () => {
    expect(contentProblems(DEFAULT_CONTENT)).toEqual([])
    expect(applyWidgetDefaults(embedSource, DEFAULT_CONTENT)).toBe(embedSource)
    expect(contentProblems(FIXTURE)).toEqual([])
  })

  it('reads headings, paragraphs, bold and links from the About text', () => {
    expect(parseAbout('# Title here\n\nOne **bold** word\nand a [link](https://a.test).\n\n# Second')).toEqual([
      { type: 'heading', text: 'Title here' },
      { type: 'paragraph', inline: [
        { type: 'text', text: 'One ' }, { type: 'bold', text: 'bold' }, { type: 'text', text: ' word and a ' },
        { type: 'link', text: 'link', target: 'https://a.test' }, { type: 'text', text: '.' },
      ] },
      { type: 'heading', text: 'Second' },
    ])
  })

  it('treats a heading line as a heading even without blank lines around it', () => {
    expect(parseAbout('# One\nfirst\nstill first\n# Two\nsecond')).toEqual([
      { type: 'heading', text: 'One' },
      { type: 'paragraph', inline: [{ type: 'text', text: 'first still first' }] },
      { type: 'heading', text: 'Two' },
      { type: 'paragraph', inline: [{ type: 'text', text: 'second' }] },
    ])
  })

  it('keeps the sunrise email link exactly as it was', () => {
    expect(contactHref(FIXTURE.contact)).toBe('mailto:hello@wallacetang.com?subject=Let%27s%20go%20watch%20the%20sunrise!%20%F0%9F%8C%84')
  })

  it('rejects content that would break the page or the widget', () => {
    const bad = edit((c) => {
      c.site.title = ''
      c.about = 'No heading, and a [bad link](javascript:alert(1)).'
      c.contact.email = 'not-an-email'
      c.join.steps = ['only one']
      c.join.example.from = ''
      c.widget.size = '1rem;color:red'
      c.widget.color = 'red}body{display:none'
      c.widget.sequenceSeconds = 60
    })
    const problems = contentProblems(bad).join('\n')
    for (const part of ['Site title', 'start with a heading', 'About link "bad link"', 'Contact email', 'exactly three steps', 'Template example "from"', 'Widget size', 'Widget color', 'Widget animation length']) {
      expect(problems).toContain(part)
    }
  })

  it('renders the public page from the content', async () => {
    const content = edit((c) => {
      c.site.title = 'Tam & Friends'
      c.site.description = 'A new description'
      c.about = '# Hello there\n\nSome **strong** words, a [site](https://a.test) and [mail](contact).\n\n# More\n\n<script>alert(1)</script>'
      c.contact = { email: 'me@a.test', subject: 'Hi' }
      c.join.steps[0] = 'do the first thing'
      c.join.example.from = 'Town, Region'
    })
    const app = createApp({ hikers: 1, members: [], content }, () => '2026-12-24')
    const html = await (await app.request('https://ring.test/')).text()
    expect(html).toContain('<title>Tam &amp; Friends</title>')
    expect(html).toContain('<meta name="description" content="A new description"')
    expect(html).toContain('<h2 id="about-title" class="big">Hello <span class="out">there</span></h2>')
    expect(html).toContain('<h3 class="big">More</h3>')
    expect(html).toContain('<b>strong</b>')
    expect(html).toContain('<a href="https://a.test" target="_blank" rel="noopener noreferrer">site</a>')
    expect(html).toContain('<a href="mailto:me@a.test?subject=Hi">mail</a>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('# 1. do the first thing')
    expect(html).toContain('<em>Town, Region</em>')
    const template = new URL(joinPrUrl('2026-12-24', content.join.example)).searchParams.get('value')!
    expect(JSON.parse(template)).toEqual({ ...content.join.example, joined: '2026-12-24' })
    expect(html).toContain(joinPrUrl('2026-12-24', content.join.example).replace(/&/g, '&amp;'))
  })

  it('shows Join example values as valid JSON even when they contain quotes', async () => {
    const content = edit((c) => { c.join.example.name = 'Your "Trail" Name' })
    const html = await (await createApp({ hikers: 1, members: [], content }).request('https://ring.test/')).text()
    expect(html).toContain('<em>Your \\&quot;Trail\\&quot; Name</em>')
  })

  it('writes widget defaults into embed.js', () => {
    const out = applyWidgetDefaults(embedSource, edit((c) => { c.site.title = 'New "Ring"'; c.widget.sequenceSeconds = 9; c.widget.color = '#244a36' }))
    expect(out).toContain('const DEFAULTS = {"ringName":"New \\"Ring\\"","size":"1rem","color":"#244a36","accent":"","fog":"","sequenceSeconds":9,"holdSeconds":1.2};')
    expect(out.length).toBeGreaterThan(embedSource.length - 50)
    expect(() => applyWidgetDefaults('no block here', FIXTURE)).toThrow()
  })
})

describe('admin content', () => {
  const env = { GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret', SESSION_SECRET: 'a-long-random-secret', ADMIN_GITHUB_ID: '42', GITHUB_REPO: 'owner/ring' }
  const API = 'https://api.github.com/repos/owner/ring'
  const app = createApp({ hikers: 112, members: [] })
  const cookie = async () =>
    `${SESSION_COOKIE}=${await sealSession({ id: 42, login: 'owner', token: 'gh-token', csrf: 'csrf-token', exp: Date.now() + 60_000 }, env.SESSION_SECRET)}`
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const file = (text: string, sha: string) => () => json({ sha, content: Buffer.from(text).toString('base64') })

  function github(over: Record<string, (body?: any) => Response> = {}) {
    const writes: { url: string; body: any }[] = []
    const reads: string[] = []
    const routes: Record<string, (body?: any) => Response> = {
      [`GET ${API}/contents/content.json`]: file(serializeContent(FIXTURE), 'sha-content'),
      [`GET ${API}/contents/ring.json`]: file('{ "hikers": 112 }\n', 'sha-ring'),
      [`GET ${API}/contents/public/embed.js`]: file(fixtureEmbed, 'sha-embed'),
      [`GET ${API}/git/ref/heads/main`]: () => json({ object: { sha: 'main-1' } }),
      [`GET ${API}/git/commits/main-1`]: () => json({ tree: { sha: 'tree-1' } }),
      [`POST ${API}/git/trees`]: () => json({ sha: 'tree-2' }),
      [`POST ${API}/git/commits`]: () => json({ sha: 'main-2' }),
      [`PATCH ${API}/git/refs/heads/main`]: () => json({}),
      ...over,
    }
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const key = Object.keys(routes).find((k) => `${method} ${String(input)}`.startsWith(k))
      if (!key) throw new Error(`Unexpected fetch: ${method} ${String(input)}`)
      if (method === 'GET') reads.push(String(input))
      if (method !== 'GET') writes.push({ url: String(input), body: JSON.parse(String(init?.body)) })
      return routes[key]()
    })
    return Object.assign(writes, { reads })
  }

  const formOf = (content: SiteContent, hikers: string, over: Record<string, string> = {}) => ({
    csrf: 'csrf-token', content_sha: 'sha-content', ring_sha: 'sha-ring', hikers,
    title: content.site.title, description: content.site.description, about: content.about,
    email: content.contact.email, subject: content.contact.subject,
    step_1: content.join.steps[0], step_2: content.join.steps[1], step_3: content.join.steps[2],
    ...Object.fromEntries(Object.entries(content.join.example).map(([k, v]) => [`example_${k}`, v])),
    size: content.widget.size, color: content.widget.color, accent: content.widget.accent, fog: content.widget.fog,
    sequenceSeconds: String(content.widget.sequenceSeconds), holdSeconds: String(content.widget.holdSeconds),
    ...over,
  })
  const post = async (fields: Record<string, string>) =>
    app.request('https://ring.test/admin/content', { method: 'POST', body: new URLSearchParams(fields), headers: { cookie: await cookie() } }, env)

  afterEach(() => vi.unstubAllGlobals())

  it('needs a signed-in admin', async () => {
    github()
    expect((await app.request('https://ring.test/admin/content', {}, env)).status).toBe(401)
  })

  it('shows the live content in a form', async () => {
    github()
    const html = await (await app.request('https://ring.test/admin/content', { headers: { cookie: await cookie() } }, env)).text()
    expect(html).toContain('name="title" value="Mount Tam Webring"')
    expect(html).toContain('name="hikers" value="112"')
    expect(html).toContain('# What’s a webring?')
    expect(html).toContain('name="content_sha" value="sha-content"')
  })

  it('saves nothing when nothing changed', async () => {
    const writes = github()
    const res = await post(formOf(FIXTURE, '112'))
    expect(res.headers.get('location')).toContain('Nothing%20changed')
    expect(writes).toHaveLength(0)
  })

  it('commits only the hiker count when only it changed', async () => {
    const writes = github()
    const res = await post(formOf(FIXTURE, '113'))
    expect(res.headers.get('location')).toContain('done=Saved')
    expect(writes[0].body.tree).toEqual([{ path: 'ring.json', mode: '100644', type: 'blob', content: '{ "hikers": 113 }\n' }])
    expect(writes[1].body).toEqual({ message: 'Update site content', tree: 'tree-2', parents: ['main-1'] })
    expect(writes[2].body).toEqual({ sha: 'main-2', force: false })
  })

  it('commits content and the rewritten widget together', async () => {
    const writes = github()
    const next = edit((c) => { c.about = '# New title\n\nNew words.'; c.widget.sequenceSeconds = 8 })
    await post(formOf(next, '112'))
    const tree = writes[0].body.tree as { path: string; content: string }[]
    expect(tree.map((f) => f.path)).toEqual(['content.json', 'public/embed.js'])
    expect(JSON.parse(tree[0].content)).toEqual(next)
    expect(tree[1].content).toContain('"sequenceSeconds":8,')
  })

  it('reads and commits against one commit, and fails rather than overwrite a newer save', async () => {
    const writes = github({ [`PATCH ${API}/git/refs/heads/main`]: () => json({ message: 'Update is not a fast forward' }, 422) })
    const res = await post(formOf(FIXTURE, '113'))
    expect(writes.reads.filter((u) => u.includes('/contents/')).every((u) => u.endsWith('?ref=main-1'))).toBe(true)
    expect(writes[1].body.parents).toEqual(['main-1'])
    expect(res.headers.get('location')).toContain('error=Nothing%20was%20saved%3A%20the%20repository%20changed')
  })

  it('shows problems, keeps what was typed and saves nothing', async () => {
    const writes = github()
    const res = await post(formOf(FIXTURE, 'lots', { color: 'red', title: 'Kept title' }))
    expect(res.status).toBe(422)
    const html = await res.text()
    expect(html).toContain('Hiker count must be a whole number.')
    expect(html).toContain('Widget color must be empty or a hex color')
    expect(html).toContain('name="title" value="Kept title"')
    expect(writes).toHaveLength(0)
  })

  it('refuses to save over content that changed on GitHub', async () => {
    const writes = github()
    const res = await post(formOf(FIXTURE, '120', { content_sha: 'older' }))
    expect(res.headers.get('location')).toContain('error=Nothing%20was%20saved')
    expect(writes).toHaveLength(0)
  })
})
