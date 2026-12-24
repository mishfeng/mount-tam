import { raw } from 'hono/html'
import type { Child } from 'hono/jsx'
import type { WorkflowRun } from './github'
import type { Session } from './session'

const NAV = [
  { id: 'overview', href: '/admin', label: 'Overview' },
  { id: 'members', href: '/admin/members', label: 'Members' },
  { id: 'requests', href: '/admin/requests', label: 'Join requests' },
  { id: 'content', href: '/admin/content', label: 'Content' },
  { id: 'health', href: '/admin/health', label: 'Health' },
  { id: 'analytics', href: '/admin/analytics', label: 'Analytics' },
]

const pacific = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
})

/** An ISO time as Pacific Time, e.g. "Dec 24, 2026, 12:05 AM PST". */
export function when(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : pacific.format(date)
}

export const Notice = ({ kind, children }: { kind: 'ok' | 'info' | 'warn' | 'error'; children?: Child }) => (
  <p class={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</p>
)

export const RunStatus = ({ run }: { run: WorkflowRun }) => {
  if (run.status !== 'completed') return <span class="pill wait">Running</span>
  if (run.conclusion === 'success') return <span class="pill ok">Finished</span>
  return <span class="pill bad">{run.conclusion === 'cancelled' ? 'Cancelled' : 'Did not finish'}</span>
}

export const Layout = ({ title, session, current, children }: { title: string; session?: Session; current?: string; children?: Child }) => (
  <>
    {raw('<!doctype html>')}
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{`${title} · Mount Tam admin`}</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Nunito:wght@600;700;800;900;1000&family=IBM+Plex+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
        <link rel="stylesheet" href="/admin.css" />
      </head>
      <body>
        <header class="top">
          <a class="brand" href="/admin">Mount Tam <span>Admin</span></a>
          {session && (
            <>
              <nav aria-label="Admin sections">
                {NAV.map((item) => (
                  <a href={item.href} aria-current={item.id === current ? 'page' : undefined}>{item.label}</a>
                ))}
              </nav>
              <form class="who" method="post" action="/admin/logout">
                <input type="hidden" name="csrf" value={session.csrf} />
                <span class="mono">@{session.login}</span>
                <button type="submit">Sign out</button>
              </form>
            </>
          )}
          <a class="site" href="/">View site</a>
        </header>
        <main>
          <h1>{title}</h1>
          {children}
        </main>
      </body>
    </html>
  </>
)
