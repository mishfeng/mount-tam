// Site content: the words on the public page, the hiker count and the widget's defaults.
// Saving writes content.json, ring.json and public/embed.js to main in one commit.
import type { Context, Hono } from 'hono'
import { EXAMPLE_FIELDS, applyWidgetDefaults, contentProblems, serializeContent, type SiteContent } from '../content'
import { GitHubError, commitFiles, getFile, mainSha } from './github'
import type { Session } from './session'
import { Layout, Notice } from './ui'

type Env = { Bindings: { GITHUB_REPO?: string }; Variables: { session: Session } }
type Ctx = Context<Env>

export interface ContentOptions {
  repoOf: (c: Ctx) => string
  signedOutBy: (c: Ctx, error: unknown) => Response | Promise<Response> | null
}

const CONTENT_PATH = 'content.json'
const RING_PATH = 'ring.json'
const EMBED_PATH = 'public/embed.js'
const EXAMPLE_LABELS: Record<(typeof EXAMPLE_FIELDS)[number], string> = {
  name: 'Name',
  url: 'Site URL',
  from: 'Hometown',
  instagram: 'Instagram',
  x: 'X (Twitter)',
  linkedin: 'LinkedIn',
}

/** What the form edits: the content file plus the hiker count, kept as typed so mistakes can be shown back. */
interface Draft {
  content: SiteContent
  hikers: string
}

const text = (v: unknown) => (typeof v === 'string' ? v : '')
const line = (v: unknown) => text(v).trim()

function draftFromForm(form: Record<string, unknown>): Draft {
  const example = {} as SiteContent['join']['example']
  for (const key of EXAMPLE_FIELDS) example[key] = line(form[`example_${key}`])
  return {
    hikers: line(form.hikers),
    content: {
      site: { title: line(form.title), description: line(form.description) },
      about: text(form.about).replace(/\r\n/g, '\n').trim(),
      contact: { email: line(form.email), subject: line(form.subject) },
      join: { steps: [line(form.step_1), line(form.step_2), line(form.step_3)], example },
      widget: {
        size: line(form.size),
        color: line(form.color),
        accent: line(form.accent),
        fog: line(form.fog),
        sequenceSeconds: Number(line(form.sequenceSeconds) || NaN),
        holdSeconds: Number(line(form.holdSeconds) || NaN),
      },
    },
  }
}

function draftProblems(draft: Draft): string[] {
  const problems = contentProblems(draft.content)
  if (!/^\d{1,7}$/.test(draft.hikers)) problems.unshift('Hiker count must be a whole number.')
  return problems
}

const Field = ({ label, name, value, hint, type = 'text', step }: { label: string; name: string; value: string | number; hint?: string; type?: string; step?: string }) => (
  <label>
    <span class="label">{label}</span>
    <input name={name} value={Number.isNaN(value) ? '' : String(value)} type={type} step={step} placeholder={hint} autocomplete="off" />
  </label>
)

export function registerContent(admin: Hono<any>, { repoOf, signedOutBy }: ContentOptions) {
  const app = admin as Hono<Env>

  const page = (c: Ctx, draft: Draft, shas: { content: string; ring: string }, problems: string[] = [], status: 200 | 422 = 200) => {
    const session = c.get('session')
    const { content } = draft
    const done = c.req.query('done')
    const failed = c.req.query('error')
    return c.html(
      <Layout title="Content" session={session} current="content">
        {failed && <Notice kind="error">{failed}</Notice>}
        {done && <Notice kind="ok">{done}</Notice>}
        {problems.length > 0 && (
          <Notice kind="error">
            Nothing was saved. Fix {problems.length === 1 ? 'this' : 'these'}:
            <ul>{problems.map((p) => <li>{p}</li>)}</ul>
          </Notice>
        )}
        <form class="stack" method="post" action="/admin/content">
          <input type="hidden" name="csrf" value={session.csrf} />
          <input type="hidden" name="content_sha" value={shas.content} />
          <input type="hidden" name="ring_sha" value={shas.ring} />

          <section class="panel">
            <h2>Site</h2>
            <div class="fields">
              <Field label="Site title" name="title" value={content.site.title} />
              <Field label="Hiked up so far" name="hikers" value={draft.hikers} type="number" step="1" />
            </div>
            <Field label="Share description (search results and link previews)" name="description" value={content.site.description} />
            <p class="muted">The title shows in the browser tab, link previews, the top-left corner and the widget's labels. The big “Mount Tam” on the home page is artwork and stays as it is.</p>
          </section>

          <section class="panel">
            <h2>About panel</h2>
            <label>
              <span class="label">Text</span>
              <textarea name="about" rows={14}>{content.about}</textarea>
            </label>
            <p class="muted">
              Start a line with <code># </code> for a heading; the first one is the panel title. Leave a blank line between paragraphs. <code>**bold**</code> makes bold text. <code>[words](https://example.com)</code> makes a link, and <code>[words](contact)</code> opens an email to you with the subject below.
            </p>
            <div class="fields">
              <Field label="Contact email" name="email" value={content.contact.email} type="email" />
              <Field label="Email subject" name="subject" value={content.contact.subject} />
            </div>
          </section>

          <section class="panel">
            <h2>Join panel</h2>
            <Field label="Step 1" name="step_1" value={content.join.steps[0] ?? ''} />
            <Field label="Step 2" name="step_2" value={content.join.steps[1] ?? ''} />
            <Field label="Step 3" name="step_3" value={content.join.steps[2] ?? ''} />
            <p class="muted">Example values shown in the Join panel and pre-filled in a new member's file:</p>
            <div class="fields">
              {EXAMPLE_FIELDS.map((key) => (
                <Field label={EXAMPLE_LABELS[key]} name={`example_${key}`} value={content.join.example[key]} />
              ))}
            </div>
          </section>

          <section class="panel">
            <h2>Widget defaults</h2>
            <div class="fields">
              <Field label="Size" name="size" value={content.widget.size} hint="1rem" />
              <Field label="Animation length (seconds)" name="sequenceSeconds" value={content.widget.sequenceSeconds} type="number" step="0.1" />
              <Field label="Sun stays up (seconds)" name="holdSeconds" value={content.widget.holdSeconds} type="number" step="0.1" />
              <Field label="Mountain and arrow color" name="color" value={content.widget.color} hint="empty: the member page's text color" />
              <Field label="Arrow hover color" name="accent" value={content.widget.accent} hint="empty: no change on hover" />
              <Field label="Fog color" name="fog" value={content.widget.fog} hint="empty: the member page's background" />
            </div>
            <p class="muted">These apply to the script widget on every member site. Colors are hex, like <code>#244a36</code>. A member's own <code>--webring-*</code> settings still win, and browsers may keep the old widget for a while after a change.</p>
          </section>

          <div class="savebar">
            <button class="button" type="submit">Save changes</button>
            <span class="muted">One commit under your name. The site updates in about a minute.</span>
          </div>
        </form>
      </Layout>,
      status,
    )
  }

  async function guarded(c: Ctx, run: () => Promise<Response>): Promise<Response> {
    try {
      return await run()
    } catch (error) {
      const out = signedOutBy(c, error)
      if (out) return out
      console.error('admin: content failed', error)
      const message = error instanceof GitHubError ? error.message : 'GitHub could not be reached.'
      return c.html(
        <Layout title="Content" session={c.get('session')} current="content">
          <Notice kind="error">That did not work: {message}</Notice>
          <p><a href="/admin/content">Go back</a></p>
        </Layout>,
        502,
      )
    }
  }

  /** The content and hiker count at a commit, or on main right now. */
  async function current(c: Ctx, ref = 'main') {
    const token = c.get('session').token
    const [contentFile, ringFile] = await Promise.all([getFile(token, repoOf(c), CONTENT_PATH, ref), getFile(token, repoOf(c), RING_PATH, ref)])
    if (!contentFile || !ringFile) throw new GitHubError(502, 'content.json or ring.json is missing on main.')
    let content: SiteContent
    let ring: { hikers?: unknown }
    try {
      content = JSON.parse(contentFile.text) as SiteContent
      ring = JSON.parse(ringFile.text) as { hikers?: unknown }
    } catch {
      throw new GitHubError(502, 'content.json or ring.json on main is not valid JSON. Fix it on GitHub first.')
    }
    if (contentProblems(content).length) throw new GitHubError(502, 'content.json on main is not valid. Fix it on GitHub first.')
    return { contentFile, ringFile, content, hikers: String(ring.hikers ?? '') }
  }

  app.get('/content', (c) =>
    guarded(c, async () => {
      const now = await current(c)
      return page(c, { content: now.content, hikers: now.hikers }, { content: now.contentFile.sha, ring: now.ringFile.sha })
    }),
  )

  app.post('/content', (c) =>
    guarded(c, async () => {
      const token = c.get('session').token
      const repo = repoOf(c)
      const form = await c.req.parseBody()
      // Everything is read from, and committed on top of, this one commit. If main moves before
      // the save lands, GitHub rejects it instead of letting it overwrite the newer change.
      const parent = await mainSha(token, repo)
      const now = await current(c, parent)
      if (form.content_sha !== now.contentFile.sha || form.ring_sha !== now.ringFile.sha) {
        return c.redirect('/admin/content?error=' + encodeURIComponent('Nothing was saved: the content changed on GitHub after this page loaded. Check it and try again.'), 303)
      }
      const draft = draftFromForm(form)
      const problems = draftProblems(draft)
      if (problems.length) return page(c, draft, { content: now.contentFile.sha, ring: now.ringFile.sha }, problems, 422)

      const files: { path: string; text: string }[] = []
      const contentText = serializeContent(draft.content)
      if (contentText !== serializeContent(now.content)) files.push({ path: CONTENT_PATH, text: contentText })
      if (draft.hikers !== now.hikers) files.push({ path: RING_PATH, text: `{ "hikers": ${Number(draft.hikers)} }\n` })
      // The widget is a static file with its defaults written in, so it is updated in the same commit.
      const embed = await getFile(token, repo, EMBED_PATH, parent)
      if (!embed) throw new GitHubError(502, `${EMBED_PATH} is missing on main.`)
      const embedText = applyWidgetDefaults(embed.text, draft.content)
      if (embedText !== embed.text) files.push({ path: EMBED_PATH, text: embedText })

      if (!files.length) return c.redirect('/admin/content?done=' + encodeURIComponent('Nothing changed, so nothing was saved.'), 303)
      try {
        await commitFiles(token, repo, parent, files, 'Update site content')
      } catch (error) {
        // 422: main moved while this save was being made.
        if (!(error instanceof GitHubError) || error.status !== 422) throw error
        return c.redirect('/admin/content?error=' + encodeURIComponent('Nothing was saved: the repository changed while saving. Check the content and try again.'), 303)
      }
      return c.redirect('/admin/content?done=' + encodeURIComponent('Saved. The site updates in about a minute.'), 303)
    }),
  )
}
