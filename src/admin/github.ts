// The few GitHub calls the admin dashboard makes, always as the signed-in admin.

export const HEALTH_WORKFLOW = 'healthcheck.yml'

export class GitHubError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export function authorizeUrl(clientId: string, redirectUri: string, state: string, scope: string): string {
  const url = new URL('https://github.com/login/oauth/authorize')
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('state', state)
  url.searchParams.set('scope', scope)
  url.searchParams.set('allow_signup', 'false')
  return url.href
}

export async function exchangeCode(clientId: string, clientSecret: string, code: string, redirectUri: string): Promise<string> {
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'mount-tam-admin' },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri }),
  })
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string }
  if (!res.ok || !body.access_token) throw new GitHubError(res.status, body.error_description ?? 'GitHub did not return a token.')
  return body.access_token
}

async function api<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'user-agent': 'mount-tam-admin',
      'x-github-api-version': '2022-11-28',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
    },
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string }
    throw new GitHubError(res.status, body.message ?? `GitHub answered ${res.status}.`)
  }
  return (res.status === 204 ? undefined : await res.json()) as T
}

export interface Viewer {
  id: number
  login: string
}

export const getViewer = (token: string) => api<Viewer>(token, '/user')

export interface WorkflowRun {
  id: number
  status: string | null
  conclusion: string | null
  event: string
  created_at: string
  html_url: string
}

export async function listHealthRuns(token: string, repo: string, count = 5): Promise<WorkflowRun[]> {
  const body = await api<{ workflow_runs: WorkflowRun[] }>(
    token,
    `/repos/${repo}/actions/workflows/${HEALTH_WORKFLOW}/runs?branch=main&per_page=${count}`,
  )
  return body.workflow_runs
}

export const startHealthRun = (token: string, repo: string) =>
  api<void>(token, `/repos/${repo}/actions/workflows/${HEALTH_WORKFLOW}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({ ref: 'main' }),
  })

// --- Repository files -------------------------------------------------------------------------

function encodeBase64(text: string): string {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function decodeBase64(base64: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(base64.replace(/\s/g, '')), (ch) => ch.charCodeAt(0)))
}

export interface RepoFile {
  /** Blob id; GitHub needs it to update or delete the file. */
  sha: string
  text: string
}

export interface MemberFile extends RepoFile {
  name: string
}

/** Every file in members/ on main, read live so the dashboard never shows a stale deploy. */
export async function listMemberFiles(token: string, repo: string): Promise<MemberFile[]> {
  const [owner, name] = repo.split('/')
  const body = await api<{
    data?: { repository?: { object?: { entries?: { name: string; oid: string; object?: { text?: string | null } }[] } | null } }
  }>(token, '/graphql', {
    method: 'POST',
    body: JSON.stringify({
      query:
        'query($owner:String!,$name:String!){repository(owner:$owner,name:$name){object(expression:"main:members"){... on Tree{entries{name oid object{... on Blob{text}}}}}}}',
      variables: { owner, name },
    }),
  })
  const entries = body.data?.repository?.object?.entries
  if (!entries) throw new GitHubError(502, 'GitHub did not return the members folder.')
  return entries.map((e) => ({ name: e.name, sha: e.oid, text: e.object?.text ?? '' }))
}

export async function getFile(token: string, repo: string, path: string, ref: string): Promise<RepoFile | null> {
  try {
    const body = await api<{ sha: string; content?: string }>(token, `/repos/${repo}/contents/${path}?ref=${encodeURIComponent(ref)}`)
    return { sha: body.sha, text: decodeBase64(body.content ?? '') }
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return null
    throw error
  }
}

/** Creates or updates a file in one commit and returns the new commit's id and its parents. */
export async function putFile(
  token: string,
  repo: string,
  path: string,
  text: string,
  message: string,
  options: { sha?: string; branch?: string } = {},
): Promise<{ sha: string; parents: string[] }> {
  const body = await api<{ commit: { sha: string; parents?: { sha: string }[] } }>(token, `/repos/${repo}/contents/${path}`, {
    method: 'PUT',
    body: JSON.stringify({ message, content: encodeBase64(text), sha: options.sha, branch: options.branch ?? 'main' }),
  })
  return { sha: body.commit.sha, parents: (body.commit.parents ?? []).map((p) => p.sha) }
}

export const deleteFile = (token: string, repo: string, path: string, sha: string, message: string) =>
  api<unknown>(token, `/repos/${repo}/contents/${path}`, { method: 'DELETE', body: JSON.stringify({ message, sha, branch: 'main' }) })

// --- Pull requests ----------------------------------------------------------------------------

export interface Pull {
  number: number
  title: string
  html_url: string
  created_at: string
  user: { id: number; login: string } | null
  head: { sha: string; ref: string; repo: { full_name: string } | null }
}

export interface PullFile {
  filename: string
  status: string
}

export const listOpenPulls = (token: string, repo: string) =>
  api<Pull[]>(token, `/repos/${repo}/pulls?state=open&base=main&sort=created&direction=asc&per_page=30`)

export const getPull = (token: string, repo: string, number: number) =>
  api<Pull & { state: string }>(token, `/repos/${repo}/pulls/${number}`)

export const listPullFiles = (token: string, repo: string, number: number) =>
  api<PullFile[]>(token, `/repos/${repo}/pulls/${number}/files?per_page=20`)

/** 'passed', 'failed', 'running', or 'none' when no check has reported on the commit. */
export async function checkState(token: string, repo: string, sha: string): Promise<'passed' | 'failed' | 'running' | 'none'> {
  const body = await api<{ check_runs: { status: string; conclusion: string | null }[] }>(token, `/repos/${repo}/commits/${sha}/check-runs?per_page=50`)
  const runs = body.check_runs
  if (!runs.length) return 'none'
  if (runs.some((r) => r.status !== 'completed')) return 'running'
  return runs.every((r) => ['success', 'neutral', 'skipped'].includes(r.conclusion ?? '')) ? 'passed' : 'failed'
}

export const mergePull = (token: string, repo: string, number: number, sha: string, title: string) =>
  api<unknown>(token, `/repos/${repo}/pulls/${number}/merge`, {
    method: 'PUT',
    body: JSON.stringify({ merge_method: 'squash', sha, commit_title: title }),
  })

export const commentOnPull = (token: string, repo: string, number: number, body: string) =>
  api<unknown>(token, `/repos/${repo}/issues/${number}/comments`, { method: 'POST', body: JSON.stringify({ body }) })

export const closePull = (token: string, repo: string, number: number) =>
  api<unknown>(token, `/repos/${repo}/pulls/${number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) })

/** The commit main points at right now. */
export async function mainSha(token: string, repo: string): Promise<string> {
  const ref = await api<{ object: { sha: string } }>(token, `/repos/${repo}/git/ref/heads/main`)
  return ref.object.sha
}

/**
 * Writes several files to main in a single commit on top of `parent`, the commit the caller read
 * them from. GitHub refuses the update if main has moved since, so a newer save is never undone.
 */
export async function commitFiles(token: string, repo: string, parent: string, files: { path: string; text: string }[], message: string): Promise<void> {
  const commit = await api<{ tree: { sha: string } }>(token, `/repos/${repo}/git/commits/${parent}`)
  const tree = await api<{ sha: string }>(token, `/repos/${repo}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({
      base_tree: commit.tree.sha,
      tree: files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.text })),
    }),
  })
  const next = await api<{ sha: string }>(token, `/repos/${repo}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({ message, tree: tree.sha, parents: [parent] }),
  })
  await api<unknown>(token, `/repos/${repo}/git/refs/heads/main`, { method: 'PATCH', body: JSON.stringify({ sha: next.sha, force: false }) })
}
