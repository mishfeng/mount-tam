// The admin dashboard at /admin. Only the GitHub account named by ADMIN_GITHUB_ID can sign in.
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { checkMemberHealth, partitionByHealth, type HealthReport } from '../health'
import type { Member } from '../members'
import { GitHubError, authorizeUrl, exchangeCode, getViewer, listHealthRuns, startHealthRun, type WorkflowRun } from './github'
import { registerAnalytics } from './analytics'
import { registerContent } from './content'
import { registerManage } from './manage'
import { SESSION_COOKIE, SESSION_SECONDS, STATE_COOKIE, openSession, randomToken, sameText, sealSession, type Session } from './session'
import { Layout, Notice, RunStatus, when } from './ui'

export interface AdminEnv {
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
  SESSION_SECRET?: string
  /** Numeric GitHub user id of the only account allowed in. */
  ADMIN_GITHUB_ID?: string
  GITHUB_REPO?: string
  RING_ORIGIN?: string
  /** Analytics database; everything works without it, with analytics off. */
  DB?: D1Database
  /** Recording pauses for the day after this many events. */
  ANALYTICS_DAILY_EVENT_LIMIT?: string
}

export interface AdminData {
  hikers: number
  members: Member[]
  health?: HealthReport
}

type Env = { Bindings: AdminEnv; Variables: { session: Session } }
type Ctx = Context<Env>

const DEFAULT_REPO = 'wallacelhtang/mount-tam'
// Enough to start workflows now and, later, commit to and merge pull requests on this public repository.
const SCOPE = 'public_repo'
// A Worker on the free plan may make 50 outgoing requests per page.
const LIVE_CHECK_LIMIT = 40

const repoOf = (c: Ctx) => c.env.GITHUB_REPO || DEFAULT_REPO
const isSecure = (c: Ctx) => new URL(c.req.url).protocol === 'https:'
const cookieOptions = (c: Ctx, maxAge: number) =>
  ({ path: '/', httpOnly: true, secure: isSecure(c), sameSite: 'Lax', maxAge }) as const

function configured(env: AdminEnv): env is Required<Pick<AdminEnv, 'GITHUB_CLIENT_ID' | 'GITHUB_CLIENT_SECRET' | 'SESSION_SECRET' | 'ADMIN_GITHUB_ID'>> & AdminEnv {
  return Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.SESSION_SECRET && env.ADMIN_GITHUB_ID)
}

export function createAdmin(data: AdminData) {
  const failures = data.health?.failures ?? {}
  const since = data.health?.since ?? {}
  const listed = data.members.filter((m) => !m.paused)
  const { alive, failed } = partitionByHealth(listed, failures)
  const admin = new Hono<Env>()

  admin.use('*', async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
    c.header('X-Robots-Tag', 'noindex, nofollow')
    c.header('Referrer-Policy', 'same-origin')
    c.header('X-Frame-Options', 'DENY')
  })

  admin.use('*', async (c, next) => {
    if (!configured(c.env)) {
      return c.html(
        <Layout title="Admin is not set up">
          <Notice kind="warn">
            The dashboard needs <code>GITHUB_CLIENT_ID</code>, <code>GITHUB_CLIENT_SECRET</code>, <code>SESSION_SECRET</code> and{' '}
            <code>ADMIN_GITHUB_ID</code>. The README explains how to add them.
          </Notice>
        </Layout>,
        503,
      )
    }
    await next()
  })

  const signIn = (c: Ctx, status: 401 | 403 = 401, message?: string) =>
    c.html(
      <Layout title="Sign in">
        {message && <Notice kind="error">{message}</Notice>}
        <p>The dashboard is private. Sign in with the GitHub account that owns the ring.</p>
        <p><a class="button" href="/admin/login">Sign in with GitHub</a></p>
      </Layout>,
      status,
    )

  admin.get('/login', (c) => {
    const state = randomToken()
    setCookie(c, STATE_COOKIE, state, cookieOptions(c, 600))
    const redirectUri = `${new URL(c.req.url).origin}/admin/callback`
    return c.redirect(authorizeUrl(c.env.GITHUB_CLIENT_ID!, redirectUri, state, SCOPE), 302)
  })

  admin.get('/callback', async (c) => {
    const expected = getCookie(c, STATE_COOKIE)
    deleteCookie(c, STATE_COOKIE, { path: '/' })
    const state = c.req.query('state')
    const code = c.req.query('code')
    if (!expected || !state || !code || !sameText(expected, state)) {
      return signIn(c, 401, 'That sign-in attempt expired or did not start here. Try again.')
    }
    try {
      const token = await exchangeCode(c.env.GITHUB_CLIENT_ID!, c.env.GITHUB_CLIENT_SECRET!, code, `${new URL(c.req.url).origin}/admin/callback`)
      const viewer = await getViewer(token)
      if (String(viewer.id) !== c.env.ADMIN_GITHUB_ID) {
        return signIn(c, 403, `@${viewer.login} is not allowed to use this dashboard.`)
      }
      const session: Session = { id: viewer.id, login: viewer.login, token, csrf: randomToken(), exp: Date.now() + SESSION_SECONDS * 1000 }
      setCookie(c, SESSION_COOKIE, await sealSession(session, c.env.SESSION_SECRET!), cookieOptions(c, SESSION_SECONDS))
      return c.redirect('/admin', 302)
    } catch (error) {
      console.error('admin: sign-in failed', error)
      return signIn(c, 401, 'GitHub could not complete the sign-in. Try again.')
    }
  })

  // Everything below needs a signed-in admin.
  admin.use('*', async (c, next) => {
    const session = await openSession(getCookie(c, SESSION_COOKIE), c.env.SESSION_SECRET!)
    if (!session || String(session.id) !== c.env.ADMIN_GITHUB_ID) return signIn(c)
    c.set('session', session)
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      const origin = c.req.header('origin')
      const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)
      const sent = typeof form.csrf === 'string' ? form.csrf : ''
      if ((origin && origin !== new URL(c.req.url).origin) || !sameText(sent, session.csrf)) {
        return c.html(<Layout title="Not allowed" session={session}><Notice kind="error">That request did not come from the dashboard.</Notice></Layout>, 403)
      }
    }
    await next()
  })

  /** A GitHub 401 means the saved token was revoked or expired: ask for a fresh sign-in. */
  function signedOutBy(c: Ctx, error: unknown): Response | Promise<Response> | null {
    if (!(error instanceof GitHubError) || error.status !== 401) return null
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return signIn(c, 401, 'Your GitHub sign-in expired. Sign in again.')
  }

  admin.post('/logout', (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.redirect('/admin', 302)
  })

  admin.get('/', async (c) => {
    const session = c.get('session')
    let lastRun: WorkflowRun | undefined
    try {
      lastRun = (await listHealthRuns(session.token, repoOf(c), 1))[0]
    } catch (error) {
      const out = signedOutBy(c, error)
      if (out) return out
      console.error('admin: could not list health runs', error)
    }
    return c.html(
      <Layout title="Overview" session={session} current="overview">
        <div class="cards">
          <a class="card" href="/admin/health">
            <span class="label">In the ring</span>
            <b>{alive.length}</b>
            <span class="sub">of {listed.length} members</span>
          </a>
          <a class={`card${failed.length ? ' bad' : ''}`} href="/admin/health">
            <span class="label">Failing checks</span>
            <b>{failed.length}</b>
            <span class="sub">{failed.length ? failed.map((f) => f.member.name).join(', ') : 'Everyone passes'}</span>
          </a>
          <a class="card" href="/admin/health">
            <span class="label">Last check ran</span>
            <b class="small">{lastRun ? when(lastRun.created_at) : 'Unknown'}</b>
            <span class="sub">{lastRun ? <RunStatus run={lastRun} /> : 'Could not reach GitHub'}</span>
          </a>
          <div class="card">
            <span class="label">Hiked up so far</span>
            <b>{data.hikers}</b>
            <span class="sub">people</span>
          </div>
        </div>
      </Layout>,
    )
  })

  admin.get('/health', async (c) => {
    const session = c.get('session')
    let runs: WorkflowRun[] = []
    let runsError = false
    try {
      runs = await listHealthRuns(session.token, repoOf(c))
    } catch (error) {
      const out = signedOutBy(c, error)
      if (out) return out
      console.error('admin: could not list health runs', error)
      runsError = true
    }

    const live = new Map<string, string | null>()
    const wantsLive = c.req.query('live') === '1'
    if (wantsLive) {
      // Failing members first, so they are always inside the limit.
      const order = [...failed.map((f) => f.member), ...alive].slice(0, LIVE_CHECK_LIMIT)
      const origin = c.env.RING_ORIGIN?.trim() || undefined
      const results = await Promise.all(order.map((m) => checkMemberHealth(m, fetch, origin)))
      order.forEach((m, i) => live.set(m.slug, results[i]))
    }

    const started = c.req.query('started') === '1'
    const failedStart = c.req.query('error')
    const running = runs.some((r) => r.status !== 'completed')
    return c.html(
      <Layout title="Health" session={session} current="health">
        {started && (
          <Notice kind="ok">Check started. Results reach the ring a minute or two after it finishes; reload this page to follow it.</Notice>
        )}
        {failedStart && <Notice kind="error">The check could not be started: {failedStart}</Notice>}
        {runsError && <Notice kind="warn">Could not load recent checks from GitHub.</Notice>}

        <div class="bar">
          <p>
            <b>{failed.length}</b> of <b>{listed.length}</b> members failing.
            {data.health?.checkedAt ? <> Results last changed {when(data.health.checkedAt)}.</> : ' No check has changed the ring yet.'}
          </p>
          <div class="actions">
            <a class="button ghost" href="/admin/health?live=1">Test sites now</a>
            <form method="post" action="/admin/health/rerun">
              <input type="hidden" name="csrf" value={session.csrf} />
              <button class="button" type="submit" disabled={running}>{running ? 'Check running…' : 'Re-run check'}</button>
            </form>
          </div>
        </div>
        {wantsLive && (
          <Notice kind="info">
            “Right now” shows a test made from this page just now. It does not change the ring; use Re-run check for that.
            {listed.length > LIVE_CHECK_LIMIT && ` Only the first ${LIVE_CHECK_LIMIT} members were tested.`}
          </Notice>
        )}

        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>Member</th>
                <th>Site</th>
                <th>Last check</th>
                <th>Failing since</th>
                {wantsLive && <th>Right now</th>}
              </tr>
            </thead>
            <tbody>
              {[...failed.map((f) => f.member), ...alive].map((m) => {
                const reason = Object.hasOwn(failures, m.slug) ? failures[m.slug] : undefined
                const now = live.get(m.slug)
                return (
                  <tr>
                    <td><b>{m.name}</b><span class="slug">{m.slug}</span></td>
                    <td><a href={m.url} target="_blank" rel="noopener noreferrer">{new URL(m.url).host}</a></td>
                    <td>{reason ? <span class="pill bad">Failing: {reason}</span> : <span class="pill ok">Passing</span>}</td>
                    <td>{reason ? (Object.hasOwn(since, m.slug) ? when(since[m.slug]) : 'Unknown') : ''}</td>
                    {wantsLive && (
                      <td>
                        {now === undefined ? 'Not tested' : now ? <span class="pill bad">{now}</span> : <span class="pill ok">Passing</span>}
                      </td>
                    )}
                  </tr>
                )
              })}
              {listed.length === 0 && <tr><td colspan={wantsLive ? 5 : 4}>No members yet.</td></tr>}
            </tbody>
          </table>
        </div>

        <h2>Recent checks</h2>
        {runs.length === 0 ? (
          <p class="muted">{runsError ? 'Unavailable.' : 'No checks have run yet.'}</p>
        ) : (
          <ul class="runs">
            {runs.map((run) => (
              <li>
                <RunStatus run={run} />
                <span>{when(run.created_at)}</span>
                <span class="muted">{run.event === 'schedule' ? 'Daily schedule' : 'Started by hand'}</span>
                <a href={run.html_url} target="_blank" rel="noopener noreferrer">View on GitHub</a>
              </li>
            ))}
          </ul>
        )}
      </Layout>,
    )
  })

  admin.post('/health/rerun', async (c) => {
    try {
      await startHealthRun(c.get('session').token, repoOf(c))
      return c.redirect('/admin/health?started=1', 303)
    } catch (error) {
      const out = signedOutBy(c, error)
      if (out) return out
      console.error('admin: could not start the healthcheck', error)
      const message = error instanceof GitHubError ? error.message : 'GitHub could not be reached.'
      return c.redirect(`/admin/health?error=${encodeURIComponent(message)}`, 303)
    }
  })

  registerManage(admin, { repoOf, signedOutBy, failures })
  registerContent(admin, { repoOf, signedOutBy })
  registerAnalytics(admin, { members: data.members })

  admin.notFound((c) => c.html(<Layout title="Not found"><p>Nothing here. <a href="/admin">Back to the dashboard</a></p></Layout>, 404))

  return admin
}
