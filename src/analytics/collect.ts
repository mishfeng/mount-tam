import type { EventInput } from './store'

const KINDS = { view: 'view', leave: 'leave', event: 'event', widget: 'widget' } as const

const text = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : undefined)
const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : undefined)

/**
 * Turns a report from the browser into an event, or null when it is not one. Reports use short
 * keys: t kind, p path, r referrer, g tag, n name, a active ms, m member, w width, l language,
 * z time zone, wd automated browser.
 */
export function parseMessage(raw: unknown): EventInput | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const m = raw as Record<string, unknown>
  const kind = typeof m.t === 'string' && Object.hasOwn(KINDS, m.t) ? KINDS[m.t as keyof typeof KINDS] : null
  if (!kind || m.wd === true) return null
  const path = text(m.p, 200)
  const member = text(m.m, 80)
  return {
    kind,
    path: path?.startsWith('/') ? path : undefined,
    referrer: /^https?:\/\//.test(text(m.r, 300) ?? '') ? text(m.r, 300) : undefined,
    tag: text(m.g, 80),
    name: text(m.n, 80),
    member: member && /^[a-z0-9-]+$/.test(member) ? member : undefined,
    // One view is capped at 30 minutes of active time.
    activeMs: num(m.a, 30 * 60 * 1000),
    width: num(m.w, 20000),
    lang: text(m.l, 20),
    tz: text(m.z, 60),
  }
}
