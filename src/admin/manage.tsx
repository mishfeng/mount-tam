// Members and join requests. Every change here is a commit or pull-request action on GitHub,
// made as the signed-in admin; the ring redeploys from main about a minute later.
import type { Context, Hono } from 'hono'
import { checkMemberHealth } from '../health'
import { isValidSlug, memberProblems, type Member } from '../members'
import {
  GitHubError,
  checkState,
  closePull,
  commentOnPull,
  deleteFile,
  getFile,
  getPull,
  listMemberFiles,
  listOpenPulls,
  listPullFiles,
  mergePull,
  putFile,
  type MemberFile,
  type Pull,
} from './github'
import type { Session } from './session'
import { Layout, Notice, when } from './ui'

type Env = { Bindings: { GITHUB_REPO?: string; RING_ORIGIN?: string }; Variables: { session: Session } }
type Ctx = Context<Env>

export interface ManageOptions {
  repoOf: (c: Ctx) => string
  /** Turns a GitHub 401 into a fresh sign-in page; null for any other error. */
  signedOutBy: (c: Ctx, error: unknown) => Response | Promise<Response> | null
  failures: Record<string, string>
}

const EDITABLE = ['name', 'url', 'from', 'instagram', 'x', 'linkedin'] as const
const LABELS: Record<(typeof EDITABLE)[number], string> = {
  name: 'Full name',
  url: 'Site URL',
  from: 'Hometown',
  instagram: 'Instagram',
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
}
const HINTS: Partial<Record<(typeof EDITABLE)[number], string>> = {
  from: 'City, State or Province',
  instagram: 'https://www.instagram.com/handle',
  x: 'https://x.com/handle',
  linkedin: 'https://www.linkedin.com/in/handle',
}
// A page may make 50 outgoing requests on the free plan; each request costs up to four.
const REQUEST_LIMIT = 10
const DEFAULT_REJECTION = 'Thanks for wanting to join the Mount Tam Webring. I am not adding this site right now.'

type Raw = Record<string, unknown>

interface Entry {
  slug: string
  sha: string
  raw: Raw | null
}

const slugOf = (fileName: string) => fileName.replace(/\.json$/, '')
const serialize = (raw: Raw) => JSON.stringify(raw, null, 2) + '\n'
const text = (v: unknown) => (typeof v === 'string' ? v : '')

function parse(textValue: string): Raw | null {
  try {
    const raw = JSON.parse(textValue) as unknown
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Raw) : null
  } catch {
    return null
  }
}

const toEntries = (files: MemberFile[]): Entry[] =>
  files.filter((f) => f.name.endsWith('.json')).map((f) => ({ slug: slugOf(f.name), sha: f.sha, raw: parse(f.text) }))

/** Applies the form's fields to a member file, dropping the ones left blank. */
function applyForm(raw: Raw, form: Record<string, unknown>): Raw {
  const next: Raw = { ...raw }
  for (const key of EDITABLE) {
    const value = text(form[key]).trim()
    if (value) next[key] = value
    else delete next[key]
  }
  return next
}

function sameUrl(a: unknown, b: unknown): boolean {
  try {
    return new URL(text(a)).href === new URL(text(b)).href
  } catch {
    return false
  }
}

/** Everything that would make the build reject this member file. */
function problemsFor(slug: string, raw: Raw, others: Entry[]): string[] {
  const problems = memberProblems(slug, raw)
  const clash = others.find((o) => o.slug !== slug && o.raw && sameUrl(o.raw.url, raw.url))
  if (clash) problems.push(`"url" is already used by ${clash.slug}.`)
  return problems
}

const Fields = ({ raw }: { raw: Raw }) => (
  <div class="fields">
    {EDITABLE.map((key) => (
      <label>
        <span class="label">{LABELS[key]}</span>
        <input name={key} value={text(raw[key])} placeholder={HINTS[key]} required={key === 'name' || key === 'url'} autocomplete="off" />
      </label>
    ))}
  </div>
)

const Problems = ({ problems }: { problems: string[] }) =>
  problems.length ? (
    <Notice kind="error">
      {problems.length === 1 ? problems[0] : <ul>{problems.map((p) => <li>{p}</li>)}</ul>}
    </Notice>
  ) : null

export function registerManage(admin: Hono<any>, { repoOf, signedOutBy, failures }: ManageOptions) {
  const app = admin as Hono<Env>

  /** Runs a GitHub-backed page; a failure becomes a sign-in page or a plain error page. */
  async function guarded(c: Ctx, title: string, current: string, run: () => Promise<Response>): Promise<Response> {
    try {
      return await run()
    } catch (error) {
      const out = signedOutBy(c, error)
      if (out) return out
      console.error(`admin: ${title} failed`, error)
      const message = error instanceof GitHubError ? error.message : 'GitHub could not be reached.'
      return c.html(
        <Layout title={title} session={c.get('session')} current={current}>
          <Notice kind="error">That did not work: {message}</Notice>
          <p><a href={c.req.path.startsWith('/admin/requests') ? '/admin/requests' : '/admin/members'}>Go back</a></p>
        </Layout>,
        502,
      )
    }
  }

  // --- Members ---------------------------------------------------------------------------------

  app.get('/members', (c) =>
    guarded(c, 'Members', 'members', async () => {
      const session = c.get('session')
      const entries = toEntries(await listMemberFiles(session.token, repoOf(c)))
      const done = c.req.query('done')
      const failed = c.req.query('error')
      return c.html(
        <Layout title="Members" session={session} current="members">
          {failed && <Notice kind="error">{failed}</Notice>}
          {done && <Notice kind="ok">{done} The ring updates in about a minute.</Notice>}
          <p class="muted">Read live from GitHub. Each change is a commit under your name.</p>
          <div class="scroll">
            <table>
              <thead>
                <tr><th>Member</th><th>Hometown</th><th>Site</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {entries.map(({ slug, sha, raw }) => {
                  const paused = raw?.paused === true
                  const failing = Object.hasOwn(failures, slug) ? failures[slug] : undefined
                  return (
                    <tr>
                      <td><b>{text(raw?.name) || slug}</b><span class="slug">{slug}</span></td>
                      <td>{text(raw?.from)}</td>
                      <td>{raw && <a href={text(raw.url)} target="_blank" rel="noopener noreferrer">{text(raw.url).replace(/^https?:\/\//, '')}</a>}</td>
                      <td>
                        {!raw ? <span class="pill bad">Unreadable file</span>
                          : paused ? <span class="pill wait">Paused</span>
                          : failing ? <span class="pill bad">Failing: {failing}</span>
                          : <span class="pill ok">In the ring</span>}
                      </td>
                      <td>
                        <div class="actions">
                          <a class="button ghost small" href={`/admin/members/${slug}`}>Edit</a>
                          {raw && (
                            <form method="post" action={`/admin/members/${slug}/pause`}>
                              <input type="hidden" name="csrf" value={session.csrf} />
                              <input type="hidden" name="sha" value={sha} />
                              <input type="hidden" name="paused" value={paused ? '0' : '1'} />
                              <button class="button ghost small" type="submit">{paused ? 'Resume' : 'Pause'}</button>
                            </form>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {entries.length === 0 && <tr><td colspan={5}>No members yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </Layout>,
      )
    }),
  )

  const EditPage = ({ c, entry, raw, problems = [] }: { c: Ctx; entry: Entry; raw: Raw; problems?: string[] }) => {
    const session = c.get('session')
    const name = text(entry.raw?.name) || entry.slug
    return (
      <Layout title={`Edit ${name}`} session={session} current="members">
        <p><a href="/admin/members">All members</a></p>
        <Problems problems={problems} />
        <form class="panel" method="post" action={`/admin/members/${entry.slug}`}>
          <input type="hidden" name="csrf" value={session.csrf} />
          <input type="hidden" name="sha" value={entry.sha} />
          <Fields raw={raw} />
          <p class="muted">File: <code>members/{entry.slug}.json</code>{text(raw.joined) && <> · joined {text(raw.joined)}</>}</p>
          <button class="button" type="submit">Save changes</button>
        </form>
        <h2>Remove from the ring</h2>
        <form class="panel danger" method="post" action={`/admin/members/${entry.slug}/remove`}>
          <input type="hidden" name="csrf" value={session.csrf} />
          <input type="hidden" name="sha" value={entry.sha} />
          <p>This deletes the member's file. To take someone out for a while, pause them instead.</p>
          <label class="check"><input type="checkbox" name="confirm" value="yes" required /> Yes, remove {name}</label>
          <button class="button bad" type="submit">Remove member</button>
        </form>
      </Layout>
    )
  }

  async function findEntry(c: Ctx): Promise<{ entry: Entry | undefined; entries: Entry[] }> {
    const slug = c.req.param('slug') ?? ''
    const entries = toEntries(await listMemberFiles(c.get('session').token, repoOf(c)))
    return { entry: isValidSlug(slug) ? entries.find((e) => e.slug === slug) : undefined, entries }
  }

  const missing = (c: Ctx) =>
    c.html(<Layout title="Member not found" session={c.get('session')} current="members"><p><a href="/admin/members">All members</a></p></Layout>, 404)

  /** The file changed on GitHub after the form was loaded, so the form's copy is out of date. */
  const stale = (c: Ctx) => c.redirect('/admin/members?error=' + encodeURIComponent('Nothing was saved: that member changed on GitHub in the meantime. Try again.'), 303)

  app.get('/members/:slug', (c) =>
    guarded(c, 'Members', 'members', async () => {
      const { entry } = await findEntry(c)
      if (!entry) return missing(c)
      return c.html(<EditPage c={c} entry={entry} raw={entry.raw ?? {}} />)
    }),
  )

  app.post('/members/:slug', (c) =>
    guarded(c, 'Members', 'members', async () => {
      const { entry, entries } = await findEntry(c)
      if (!entry) return missing(c)
      const form = await c.req.parseBody()
      if (form.sha !== entry.sha) return stale(c)
      const next = applyForm(entry.raw ?? {}, form)
      const problems = problemsFor(entry.slug, next, entries)
      if (problems.length) return c.html(<EditPage c={c} entry={entry} raw={next} problems={problems} />, 422)
      if (serialize(next) !== serialize(entry.raw ?? {})) {
        await putFile(c.get('session').token, repoOf(c), `members/${entry.slug}.json`, serialize(next), `Update ${text(next.name)}`, { sha: entry.sha })
      }
      return c.redirect('/admin/members?done=' + encodeURIComponent(`Saved ${text(next.name)}.`), 303)
    }),
  )

  app.post('/members/:slug/pause', (c) =>
    guarded(c, 'Members', 'members', async () => {
      const { entry } = await findEntry(c)
      if (!entry?.raw) return missing(c)
      const form = await c.req.parseBody()
      if (form.sha !== entry.sha) return stale(c)
      const pause = form.paused === '1'
      const next: Raw = { ...entry.raw }
      if (pause) next.paused = true
      else delete next.paused
      const name = text(next.name) || entry.slug
      await putFile(c.get('session').token, repoOf(c), `members/${entry.slug}.json`, serialize(next), `${pause ? 'Pause' : 'Resume'} ${name}`, { sha: entry.sha })
      return c.redirect('/admin/members?done=' + encodeURIComponent(`${pause ? 'Paused' : 'Resumed'} ${name}.`), 303)
    }),
  )

  app.post('/members/:slug/remove', (c) =>
    guarded(c, 'Members', 'members', async () => {
      const { entry, entries } = await findEntry(c)
      if (!entry) return missing(c)
      const form = await c.req.parseBody()
      if (form.sha !== entry.sha) return stale(c)
      const name = text(entry.raw?.name) || entry.slug
      // Git drops an empty members/ folder, and the build cannot run without it.
      if (entries.length <= 1) return c.html(<EditPage c={c} entry={entry} raw={entry.raw ?? {}} problems={['The ring needs at least one member. Pause them instead.']} />, 422)
      if (form.confirm !== 'yes') return c.html(<EditPage c={c} entry={entry} raw={entry.raw ?? {}} problems={['Tick the box to confirm the removal.']} />, 422)
      await deleteFile(c.get('session').token, repoOf(c), `members/${entry.slug}.json`, entry.sha, `Remove ${name}`)
      return c.redirect('/admin/members?done=' + encodeURIComponent(`Removed ${name}.`), 303)
    }),
  )

  // --- Join requests ---------------------------------------------------------------------------

  interface JoinRequest {
    pull: Pull
    slug: string
    path: string
    raw: Raw | null
    problems: string[]
    checks: Awaited<ReturnType<typeof checkState>>
    /** True when main already has a member file with this name. */
    existing: boolean
    /** null when the site is up and shows the widget; otherwise why not. */
    site: string | null
  }

  const ApproveForm = ({ session, number, head, raw, path }: { session: Session; number: number; head: string; raw: Raw; path: string }) => (
    <form method="post" action={`/admin/requests/${number}/approve`}>
      <input type="hidden" name="csrf" value={session.csrf} />
      <input type="hidden" name="head" value={head} />
      <Fields raw={raw} />
      <p class="muted">File: <code>{path}</code>. Edits you make here are saved with the approval.</p>
      <button class="button" type="submit">Approve and add to the ring</button>
    </form>
  )

  const MEMBER_PATH = /^members\/([a-z0-9-]+)\.json$/

  /** A join request is a pull request that adds or changes exactly one member file and nothing else. */
  async function memberPathOf(token: string, repo: string, number: number): Promise<string | null> {
    const files = await listPullFiles(token, repo, number)
    return files.length === 1 && MEMBER_PATH.test(files[0].filename) && files[0].status !== 'removed' ? files[0].filename : null
  }

  async function describe(c: Ctx, pull: Pull, path: string, entries: Entry[]): Promise<JoinRequest> {
    const token = c.get('session').token
    const slug = MEMBER_PATH.exec(path)![1]
    const [file, checks] = await Promise.all([
      pull.head.repo ? getFile(token, pull.head.repo.full_name, path, pull.head.sha) : null,
      checkState(token, repoOf(c), pull.head.sha),
    ])
    const raw = file ? parse(file.text) : null
    const problems = raw ? problemsFor(slug, raw, entries) : ['The member file is missing or is not valid JSON.']
    const member = raw && !memberProblems(slug, raw).length ? ({ slug, ...raw } as unknown as Member) : null
    const site = member ? await checkMemberHealth(member, fetch, c.env.RING_ORIGIN?.trim() || undefined) : 'not tested'
    return { pull, slug, path, raw, problems, checks, site, existing: entries.some((e) => e.slug === slug) }
  }

  app.get('/requests', (c) =>
    guarded(c, 'Join requests', 'requests', async () => {
      const session = c.get('session')
      const repo = repoOf(c)
      const [pulls, files] = await Promise.all([listOpenPulls(session.token, repo), listMemberFiles(session.token, repo)])
      const entries = toEntries(files)
      const shown = pulls.slice(0, REQUEST_LIMIT)
      const paths = await Promise.all(shown.map((p) => memberPathOf(session.token, repo, p.number)))
      const requests = await Promise.all(shown.flatMap((p, i) => (paths[i] ? [describe(c, p, paths[i]!, entries)] : [])))
      const others = shown.filter((_, i) => !paths[i])
      const done = c.req.query('done')
      const failed = c.req.query('error')
      return c.html(
        <Layout title="Join requests" session={session} current="requests">
          {failed && <Notice kind="error">{failed}</Notice>}
          {done && <Notice kind="ok">{done}</Notice>}
          {pulls.length > REQUEST_LIMIT && <Notice kind="info">Showing the {REQUEST_LIMIT} oldest of {pulls.length} open pull requests.</Notice>}
          {requests.length === 0 && <p class="muted">No one is waiting to join.</p>}
          {requests.map((r) => (
            <section class="panel request">
              <header>
                <h2>{text(r.raw?.name) || r.slug}</h2>
                <span class="muted">
                  from @{r.pull.user?.login ?? 'unknown'} · {when(r.pull.created_at)} · <a href={r.pull.html_url} target="_blank" rel="noopener noreferrer">#{r.pull.number} on GitHub</a>
                </span>
              </header>
              <p class="pills">
                {r.existing && <span class="pill wait">Changes an existing member</span>}
                {r.problems.length ? <span class="pill bad">Details need fixing</span> : <span class="pill ok">Details valid</span>}
                {r.checks === 'passed' ? <span class="pill ok">Checks passed</span>
                  : r.checks === 'failed' ? <span class="pill bad">Checks failed</span>
                  : <span class="pill wait">{r.checks === 'running' ? 'Checks running' : 'No checks yet'}</span>}
                {r.site === null ? <span class="pill ok">Widget installed</span>
                  : <span class="pill wait">{r.site === 'embed missing from site' ? 'Widget not on their site yet' : `Site: ${r.site}`}</span>}
              </p>
              <Problems problems={r.problems} />
              <ApproveForm session={session} number={r.pull.number} head={r.pull.head.sha} raw={r.raw ?? {}} path={r.path} />
              {isHttps(r.raw?.url) && (
                <details>
                  <summary>Preview their site</summary>
                  <iframe src={text(r.raw!.url)} title={`Preview of ${text(r.raw!.url)}`} sandbox="" loading="lazy" referrerpolicy="no-referrer"></iframe>
                  <p class="muted">Scripts are off in this preview, and some sites refuse to be framed. <a href={text(r.raw!.url)} target="_blank" rel="noopener noreferrer">Open it in a new tab</a>.</p>
                </details>
              )}
              <details>
                <summary>Reject</summary>
                <form method="post" action={`/admin/requests/${r.pull.number}/reject`}>
                  <input type="hidden" name="csrf" value={session.csrf} />
                  <label><span class="label">Comment posted on the pull request</span><textarea name="comment" rows={3}>{DEFAULT_REJECTION}</textarea></label>
                  <button class="button bad" type="submit">Reject and close</button>
                </form>
              </details>
            </section>
          ))}
          {others.length > 0 && (
            <>
              <h2>Other open pull requests</h2>
              <ul class="runs">
                {others.map((p) => (
                  <li><span>{p.title}</span><span class="muted">@{p.user?.login ?? 'unknown'}</span><a href={p.html_url} target="_blank" rel="noopener noreferrer">#{p.number} on GitHub</a></li>
                ))}
              </ul>
            </>
          )}
        </Layout>,
      )
    }),
  )

  const back = (c: Ctx, message: string, ok = true) => c.redirect(`/admin/requests?${ok ? 'done' : 'error'}=` + encodeURIComponent(message), 303)

  async function openRequest(c: Ctx): Promise<{ pull: Pull; path: string } | null> {
    const number = Number(c.req.param('number'))
    if (!Number.isInteger(number) || number <= 0) return null
    const token = c.get('session').token
    const pull = await getPull(token, repoOf(c), number)
    if (pull.state !== 'open') return null
    const path = await memberPathOf(token, repoOf(c), number)
    return path ? { pull, path } : null
  }

  app.post('/requests/:number/approve', (c) =>
    guarded(c, 'Join requests', 'requests', async () => {
      const token = c.get('session').token
      const repo = repoOf(c)
      const found = await openRequest(c)
      if (!found) return back(c, 'That request is no longer open.', false)
      const { pull, path } = found
      const form = await c.req.parseBody()
      // Never approve content the admin has not seen.
      if (form.head !== pull.head.sha) return back(c, `Nothing was approved: #${pull.number} changed after this page loaded. Review it again.`, false)

      const slug = MEMBER_PATH.exec(path)![1]
      const file = pull.head.repo ? await getFile(token, pull.head.repo.full_name, path, pull.head.sha) : null
      const original = file ? parse(file.text) : null
      const next = applyForm(original ?? {}, form)
      const entries = toEntries(await listMemberFiles(token, repo))
      const problems = problemsFor(slug, next, entries)
      if (problems.length) {
        return c.html(
          <Layout title="Join requests" session={c.get('session')} current="requests">
            <Notice kind="error">#{pull.number} was not approved. Fix these and approve again:</Notice>
            <Problems problems={problems} />
            <section class="panel request">
              <ApproveForm session={c.get('session')} number={pull.number} head={pull.head.sha} raw={next} path={path} />
            </section>
            <p><a href="/admin/requests">Back to join requests</a></p>
          </Layout>,
          422,
        )
      }
      const name = text(next.name)
      const title = `Add ${name} to the ring (#${pull.number})`
      // Compare the details, not the bytes: their file may be formatted differently.
      const edited = !original || serialize(next) !== serialize(original)

      let head = pull.head.sha
      if (edited) {
        try {
          if (!pull.head.repo || !file) throw new GitHubError(404, 'The branch is gone.')
          const commit = await putFile(token, pull.head.repo.full_name, path, serialize(next), `Tidy ${name}'s details`, { sha: file.sha, branch: pull.head.ref })
          // If they pushed in the meantime, the edit landed on top of commits the admin has not seen.
          if (commit.parents.length !== 1 || commit.parents[0] !== pull.head.sha) {
            return back(c, `Nothing was approved: #${pull.number} changed while your edits were being saved. Review it again.`, false)
          }
          head = commit.sha
        } catch (error) {
          if (!(error instanceof GitHubError) || error.status === 401) throw error
          // Their branch does not accept edits from maintainers: add the file to main directly and credit them.
          const credit = pull.user ? `\n\nCo-authored-by: ${pull.user.login} <${pull.user.id}+${pull.user.login}@users.noreply.github.com>` : ''
          if (entries.some((e) => e.slug === slug)) {
            return back(c, `Nothing was approved: ${path} already exists on main and their branch does not accept your edits. Handle #${pull.number} on GitHub.`, false)
          }
          await putFile(token, repo, path, serialize(next), title + credit)
          await commentOnPull(token, repo, pull.number, 'Welcome to the ring! I added your site to `main` with a few small edits to your details, so I am closing this pull request.')
          await closePull(token, repo, pull.number)
          return back(c, `Added ${name} with your edits and closed #${pull.number}. The ring updates in about a minute.`)
        }
      }
      // GitHub needs a moment to accept a merge right after a new commit lands on the branch.
      for (let attempt = 0; ; attempt++) {
        try {
          await mergePull(token, repo, pull.number, head, title)
          break
        } catch (error) {
          if (!edited || attempt >= 2 || !(error instanceof GitHubError) || ![405, 409].includes(error.status)) throw error
          await new Promise((resolve) => setTimeout(resolve, 1500))
        }
      }
      return back(c, `Approved ${name}. The ring updates in about a minute.`)
    }),
  )

  app.post('/requests/:number/reject', (c) =>
    guarded(c, 'Join requests', 'requests', async () => {
      const token = c.get('session').token
      const found = await openRequest(c)
      if (!found) return back(c, 'That request is no longer open.', false)
      const form = await c.req.parseBody()
      const comment = text(form.comment).trim().slice(0, 2000)
      if (comment) await commentOnPull(token, repoOf(c), found.pull.number, comment)
      await closePull(token, repoOf(c), found.pull.number)
      return back(c, `Rejected and closed #${found.pull.number}.`)
    }),
  )
}

function isHttps(value: unknown): boolean {
  try {
    return new URL(text(value)).protocol === 'https:'
  } catch {
    return false
  }
}
