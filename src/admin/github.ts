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
