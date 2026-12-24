import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../index'
import { memberProblems } from '../members'
import { SESSION_COOKIE, sealSession } from '../admin/session'

const env = { GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret', SESSION_SECRET: 'a-long-random-secret', ADMIN_GITHUB_ID: '42', GITHUB_REPO: 'owner/ring' }
const API = 'https://api.github.com'
const alice = { name: 'Alice', url: 'https://alice.test', from: 'Oakland, CA', joined: '2026-01-01' }
const bob = { name: 'Bob', url: 'https://bob.test', paused: true }
const fileText = (raw: object) => JSON.stringify(raw, null, 2) + '\n'

const app = createApp({
  hikers: 1,
  members: [{ slug: 'alice', ...alice }, { slug: 'bob', ...bob }],
  health: { checkedAt: null, failures: {} },
})

const cookie = async () =>
  `${SESSION_COOKIE}=${await sealSession({ id: 42, login: 'owner', token: 'gh-token', csrf: 'csrf-token', exp: Date.now() + 60_000 }, env.SESSION_SECRET)}`
const get = async (path: string) => app.request(`https://ring.test${path}`, { headers: { cookie: await cookie() } }, env)
const post = async (path: string, fields: Record<string, string>) =>
  app.request(`https://ring.test${path}`, { method: 'POST', body: new URLSearchParams({ csrf: 'csrf-token', ...fields }), headers: { cookie: await cookie() } }, env)

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const base64 = (text: string) => Buffer.from(text).toString('base64')
const sent = (call: { body?: string }) => JSON.parse(call.body ?? '{}') as Record<string, string>
const decoded = (call: { body?: string }) => JSON.parse(Buffer.from(sent(call).content, 'base64').toString()) as Record<string, unknown>

type Handler = (body?: string) => Response
interface Call { method: string; url: string; body?: string }

/** A stand-in for GitHub: routes are "METHOD url-prefix". Unknown calls fail the test. */
function github(routes: Record<string, Handler>) {
  const calls: Call[] = []
  const members = () =>
    json({ data: { repository: { object: { entries: [
      { name: 'alice.json', oid: 'sha-alice', object: { text: fileText(alice) } },
      { name: 'bob.json', oid: 'sha-bob', object: { text: fileText(bob) } },
    ] } } } })
  const all: Record<string, Handler> = { [`POST ${API}/graphql`]: members, ...routes }
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = { method: init?.method ?? 'GET', url: String(input), body: init?.body ? String(init.body) : undefined }
    calls.push(call)
    const key = Object.keys(all).sort((a, b) => b.length - a.length).find((k) => `${call.method} ${call.url}`.startsWith(k))
    if (!key) throw new Error(`Unexpected fetch: ${call.method} ${call.url}`)
    return all[key](call.body)
  })
  return { calls, writes: () => calls.filter((c) => c.method !== 'GET' && !c.url.endsWith('/graphql')) }
}

afterEach(() => vi.unstubAllGlobals())

describe('paused members', () => {
  it('accepts only true or false', () => {
    expect(memberProblems('bob', bob)).toEqual([])
    expect(memberProblems('bob', { ...bob, paused: 'yes' })).toEqual(['"paused" must be true or false.'])
  })

  it('are left out of the public page, the API and navigation', async () => {
    expect(await (await app.request('https://ring.test/')).text()).not.toContain('Bob')
    expect(await (await app.request('https://ring.test/api/members')).json()).toHaveLength(1)
    expect((await app.request('https://ring.test/random?from=alice')).headers.get('location')).toBe('/')
  })
})

describe('admin members', () => {
  it('needs a signed-in admin', async () => {
    const { calls } = github({})
    expect((await app.request('https://ring.test/admin/members', {}, env)).status).toBe(401)
    expect((await app.request('https://ring.test/admin/members/alice/remove', { method: 'POST', body: new URLSearchParams({ csrf: 'csrf-token', sha: 'sha-alice', confirm: 'yes' }) }, env)).status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it('lists members live from GitHub with their status', async () => {
    github({})
    const html = await (await get('/admin/members')).text()
    expect(html).toContain('Oakland, CA')
    expect(html).toContain('In the ring')
    expect(html).toContain('Paused')
    expect(html).toContain('>Resume<')
  })

  it('saves an edit as one commit that keeps untouched fields', async () => {
    const { writes } = github({ [`PUT ${API}/repos/owner/ring/contents/members/alice.json`]: () => json({ commit: { sha: 'c1' } }) })
    const res = await post('/admin/members/alice', { sha: 'sha-alice', name: 'Alice Liddell', url: 'https://alice.test', from: '', instagram: 'https://www.instagram.com/alice', x: '', linkedin: '' })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toContain('/admin/members?done=Saved')
    expect(writes()).toHaveLength(1)
    expect(sent(writes()[0])).toMatchObject({ message: 'Update Alice Liddell', sha: 'sha-alice', branch: 'main' })
    expect(decoded(writes()[0])).toEqual({ name: 'Alice Liddell', url: 'https://alice.test', joined: '2026-01-01', instagram: 'https://www.instagram.com/alice' })
  })

  it('refuses invalid details and a site another member already has', async () => {
    const { writes } = github({})
    const bad = await post('/admin/members/alice', { sha: 'sha-alice', name: 'Alice', url: 'http://alice.test', from: '', instagram: 'https://example.com/alice', x: '', linkedin: '' })
    expect(bad.status).toBe(422)
    expect(await bad.text()).toContain('&quot;instagram&quot; must be a profile URL')
    const clash = await post('/admin/members/alice', { sha: 'sha-alice', name: 'Alice', url: 'https://bob.test/', from: '', instagram: '', x: '', linkedin: '' })
    expect(clash.status).toBe(422)
    expect(await clash.text()).toContain('already used by bob')
    expect(writes()).toHaveLength(0)
  })

  it('does not overwrite a member that changed since the form loaded', async () => {
    const { writes } = github({})
    const res = await post('/admin/members/alice', { sha: 'old-sha', name: 'Alice', url: 'https://alice.test' })
    expect(res.headers.get('location')).toContain('/admin/members?error=Nothing%20was%20saved')
    expect(writes()).toHaveLength(0)
  })

  it('pauses and resumes with a flag in the member file', async () => {
    const { writes } = github({ [`PUT ${API}/repos/owner/ring/contents/members/`]: () => json({ commit: { sha: 'c1' } }) })
    await post('/admin/members/alice/pause', { sha: 'sha-alice', paused: '1' })
    await post('/admin/members/bob/pause', { sha: 'sha-bob', paused: '0' })
    expect(sent(writes()[0]).message).toBe('Pause Alice')
    expect(decoded(writes()[0])).toEqual({ ...alice, paused: true })
    expect(sent(writes()[1]).message).toBe('Resume Bob')
    expect(decoded(writes()[1])).toEqual({ name: 'Bob', url: 'https://bob.test' })
  })

  it('removes a member only after confirmation', async () => {
    const { writes } = github({ [`DELETE ${API}/repos/owner/ring/contents/members/alice.json`]: () => json({}) })
    expect((await post('/admin/members/alice/remove', { sha: 'sha-alice' })).status).toBe(422)
    expect(writes()).toHaveLength(0)
    const res = await post('/admin/members/alice/remove', { sha: 'sha-alice', confirm: 'yes' })
    expect(res.headers.get('location')).toContain('Removed%20Alice')
    expect(sent(writes()[0])).toEqual({ message: 'Remove Alice', sha: 'sha-alice', branch: 'main' })
  })

  it('keeps the last member file so the build still has a members folder', async () => {
    const { writes } = github({
      [`POST ${API}/graphql`]: () => json({ data: { repository: { object: { entries: [{ name: 'alice.json', oid: 'sha-alice', object: { text: fileText(alice) } }] } } } }),
    })
    const res = await post('/admin/members/alice/remove', { sha: 'sha-alice', confirm: 'yes' })
    expect(res.status).toBe(422)
    expect(await res.text()).toContain('at least one member')
    expect(writes()).toHaveLength(0)
  })

  it('answers 404 for unknown members and shows GitHub failures', async () => {
    github({})
    expect((await get('/admin/members/nobody')).status).toBe(404)
    github({ [`POST ${API}/graphql`]: () => json({ message: 'Server error' }, 500) })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await get('/admin/members')
    expect(res.status).toBe(502)
    expect(await res.text()).toContain('Server error')
  })
})

describe('admin join requests', () => {
  const carol = { name: 'Carol', url: 'https://carol.test', from: 'Portland, OR' }
  const pull = {
    number: 7, state: 'open', title: 'Add Carol', html_url: 'https://github.com/owner/ring/pull/7', created_at: '2026-12-20T10:00:00Z',
    user: { id: 99, login: 'carol' }, head: { sha: 'head-1', ref: 'patch-1', repo: { full_name: 'carol/ring' } },
  }
  const other = { ...pull, number: 8, title: 'Fix a typo', head: { ...pull.head, sha: 'head-8' } }
  const routes = (file: object = carol): Record<string, Handler> => ({
    [`GET ${API}/repos/owner/ring/pulls?`]: () => json([pull, other]),
    [`GET ${API}/repos/owner/ring/pulls/7`]: () => json(pull),
    [`GET ${API}/repos/owner/ring/pulls/7/files`]: () => json([{ filename: 'members/carol.json', status: 'added' }]),
    [`GET ${API}/repos/owner/ring/pulls/8/files`]: () => json([{ filename: 'README.md', status: 'modified' }]),
    [`GET ${API}/repos/carol/ring/contents/members/carol.json`]: () => json({ sha: 'blob-1', content: base64(fileText(file)) }),
    [`GET ${API}/repos/owner/ring/commits/head-1/check-runs`]: () => json({ check_runs: [{ status: 'completed', conclusion: 'success' }] }),
    'GET https://carol.test': () => new Response('<p>hello</p>'),
  })

  it('shows who is waiting, with validation, checks and widget status', async () => {
    github(routes())
    const html = await (await get('/admin/requests')).text()
    expect(html).toContain('<h2>Carol</h2>')
    expect(html).toContain('from @carol')
    expect(html).toContain('Details valid')
    expect(html).toContain('Checks passed')
    expect(html).toContain('Widget not on their site yet')
    expect(html).toContain('value="Portland, OR"')
    expect(html).toContain('name="head" value="head-1"')
    expect(html).toContain('Other open pull requests')
    expect(html).toContain('Fix a typo')
  })

  it('flags details the build would reject', async () => {
    github(routes({ name: 'Carol', url: 'https://alice.test' }))
    const html = await (await get('/admin/requests')).text()
    expect(html).toContain('Details need fixing')
    expect(html).toContain('already used by alice')
  })

  it('approves an untouched request by merging it', async () => {
    const { writes } = github({ ...routes(), [`PUT ${API}/repos/owner/ring/pulls/7/merge`]: () => json({ merged: true }) })
    const res = await post('/admin/requests/7/approve', { head: 'head-1', ...carol, instagram: '', x: '', linkedin: '' })
    expect(res.headers.get('location')).toContain('/admin/requests?done=Approved%20Carol')
    expect(writes()).toHaveLength(1)
    expect(sent(writes()[0])).toMatchObject({ merge_method: 'squash', sha: 'head-1' })
  })

  it('does not treat formatting differences as an edit', async () => {
    const { writes } = github({
      ...routes(),
      [`GET ${API}/repos/carol/ring/contents/members/carol.json`]: () => json({ sha: 'blob-1', content: base64(JSON.stringify(carol)) }),
      [`PUT ${API}/repos/owner/ring/pulls/7/merge`]: () => json({ merged: true }),
    })
    await post('/admin/requests/7/approve', { head: 'head-1', ...carol })
    expect(writes().map((w) => w.url)).toEqual([`${API}/repos/owner/ring/pulls/7/merge`])
  })

  it('saves edits to their branch before merging', async () => {
    const { writes } = github({
      ...routes(),
      [`PUT ${API}/repos/carol/ring/contents/members/carol.json`]: () => json({ commit: { sha: 'head-2', parents: [{ sha: 'head-1' }] } }),
      [`PUT ${API}/repos/owner/ring/pulls/7/merge`]: () => json({ merged: true }),
    })
    await post('/admin/requests/7/approve', { head: 'head-1', name: 'Carol Danvers', url: 'https://carol.test', from: 'Portland, OR', instagram: '', x: '', linkedin: '' })
    expect(writes().map((w) => w.url)).toEqual([`${API}/repos/carol/ring/contents/members/carol.json`, `${API}/repos/owner/ring/pulls/7/merge`])
    expect(sent(writes()[0])).toMatchObject({ branch: 'patch-1', sha: 'blob-1' })
    expect(decoded(writes()[0]).name).toBe('Carol Danvers')
    expect(sent(writes()[1]).sha).toBe('head-2')
  })

  it('does not merge when they pushed while the edit was being saved', async () => {
    const { writes } = github({
      ...routes(),
      [`PUT ${API}/repos/carol/ring/contents/members/carol.json`]: () => json({ commit: { sha: 'head-3', parents: [{ sha: 'sneaky' }] } }),
    })
    const res = await post('/admin/requests/7/approve', { head: 'head-1', name: 'Carol Danvers', url: 'https://carol.test' })
    expect(res.headers.get('location')).toContain('error=Nothing%20was%20approved')
    expect(writes()).toHaveLength(1)
  })

  it('adds the member to main with credit when their branch cannot be edited', async () => {
    const { writes } = github({
      ...routes(),
      [`PUT ${API}/repos/carol/ring/contents/members/carol.json`]: () => json({ message: 'Not allowed' }, 403),
      [`PUT ${API}/repos/owner/ring/contents/members/carol.json`]: () => json({ commit: { sha: 'm1' } }),
      [`POST ${API}/repos/owner/ring/issues/7/comments`]: () => json({}),
      [`PATCH ${API}/repos/owner/ring/pulls/7`]: () => json({}),
    })
    const res = await post('/admin/requests/7/approve', { head: 'head-1', name: 'Carol Danvers', url: 'https://carol.test', from: '', instagram: '', x: '', linkedin: '' })
    expect(res.headers.get('location')).toContain('done=Added%20Carol%20Danvers')
    const toMain = writes()[1]
    expect(sent(toMain).branch).toBe('main')
    expect(sent(toMain).message).toContain('Co-authored-by: carol <99+carol@users.noreply.github.com>')
    expect(sent(writes()[3])).toEqual({ state: 'closed' })
  })

  it('never overwrites an existing member from the main fallback', async () => {
    const { writes } = github({
      ...routes(alice),
      [`GET ${API}/repos/owner/ring/pulls/7/files`]: () => json([{ filename: 'members/alice.json', status: 'added' }]),
      [`GET ${API}/repos/carol/ring/contents/members/alice.json`]: () => json({ sha: 'blob-1', content: base64(fileText(alice)) }),
      [`PUT ${API}/repos/carol/ring/contents/members/alice.json`]: () => json({ message: 'Not allowed' }, 403),
    })
    expect(await (await get('/admin/requests')).text()).toContain('Changes an existing member')
    const res = await post('/admin/requests/7/approve', { head: 'head-1', name: 'Alice Two', url: 'https://alice.test' })
    expect(res.headers.get('location')).toContain('already%20exists%20on%20main')
    expect(writes()).toHaveLength(1)
  })

  it('will not approve a request that changed after the page loaded, or invalid details', async () => {
    const { writes } = github(routes())
    const changed = await post('/admin/requests/7/approve', { head: 'head-0', ...carol })
    expect(changed.headers.get('location')).toContain('error=Nothing%20was%20approved')
    const invalid = await post('/admin/requests/7/approve', { head: 'head-1', name: 'Carol', url: 'https://alice.test' })
    expect(invalid.status).toBe(422)
    const html = await invalid.text()
    expect(html).toContain('action="/admin/requests/7/approve"')
    expect(html).toContain('value="https://alice.test"')
    expect(writes()).toHaveLength(0)
  })

  it('ignores pull requests that are not join requests', async () => {
    const { writes } = github({ ...routes(), [`GET ${API}/repos/owner/ring/pulls/8`]: () => json({ ...other, state: 'open' }) })
    const res = await post('/admin/requests/8/approve', { head: 'head-8', ...carol })
    expect(res.headers.get('location')).toContain('error=That%20request%20is%20no%20longer%20open')
    expect(writes()).toHaveLength(0)
  })

  it('rejects with a comment and closes the pull request', async () => {
    const { writes } = github({
      ...routes(),
      [`POST ${API}/repos/owner/ring/issues/7/comments`]: () => json({}),
      [`PATCH ${API}/repos/owner/ring/pulls/7`]: () => json({}),
    })
    const res = await post('/admin/requests/7/reject', { comment: 'Not this time.' })
    expect(res.headers.get('location')).toContain('done=Rejected')
    expect(sent(writes()[0])).toEqual({ body: 'Not this time.' })
    expect(sent(writes()[1])).toEqual({ state: 'closed' })
  })
})
