export interface Member {
  slug: string
  name: string
  url: string
  /** Where they're from or based. Free text. */
  from?: string
  /** Optional social profile URLs (https). */
  instagram?: string
  x?: string
  linkedin?: string
  /** YYYY-MM-DD. Sets the member's place in the ring. */
  joined?: string
  /** Stand-in entry to delete once real members join. */
  placeholder?: boolean
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const FIELDS = ['name', 'url', 'from', 'instagram', 'x', 'linkedin', 'joined', 'placeholder']
interface SocialRule {
  hosts: string[]
  path: RegExp
  reserved?: string[]
  hint: string
}

const SOCIAL_RULES: Record<'instagram' | 'x' | 'linkedin', SocialRule> = {
  instagram: {
    hosts: ['instagram.com', 'www.instagram.com'],
    path: /^\/([A-Za-z0-9._]{1,30})\/?$/,
    reserved: ['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'direct', 'tv', 'about', 'legal', 'developer', 'developers'],
    hint: 'https://instagram.com/...',
  },
  x: {
    hosts: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'],
    path: /^\/([A-Za-z0-9_]{1,15})\/?$/,
    reserved: ['home', 'explore', 'notifications', 'messages', 'search', 'settings', 'compose', 'login', 'signup', 'i', 'intent', 'hashtag', 'tos', 'privacy'],
    hint: 'https://x.com/...',
  },
  linkedin: {
    hosts: ['linkedin.com', 'www.linkedin.com'],
    path: /^\/in\/([^/]+)\/?$/,
    hint: 'https://linkedin.com/in/...',
  },
}

export function isValidSlug(slug: string): boolean {
  return slug.length <= 60 && SLUG.test(slug)
}

/** Problems with one member file, as sentences. Empty when the file is fine. */
export function memberProblems(slug: string, raw: unknown): string[] {
  const problems: string[] = []
  if (!isValidSlug(slug)) problems.push('The file name must be lowercase letters, numbers and dashes, like jane-doe.json.')
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return [...problems, 'The file must contain one JSON object.']
  const m = raw as Record<string, unknown>

  for (const key of Object.keys(m)) {
    if (!FIELDS.includes(key)) problems.push(`Unknown field "${key}". Allowed fields: ${FIELDS.join(', ')}.`)
  }
  if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 60) problems.push('"name" is required (60 characters at most).')
  if (typeof m.url !== 'string' || !isHttpsUrl(m.url)) problems.push('"url" is required and must start with https://.')
  if (m.from !== undefined && (typeof m.from !== 'string' || !m.from.trim() || m.from.length > 40)) problems.push('"from" must be text (40 characters at most).')
  for (const [key, rule] of Object.entries(SOCIAL_RULES)) {
    const val = m[key]
    if (val !== undefined && (typeof val !== 'string' || !isSocialUrl(val, rule))) {
      problems.push(`"${key}" must be a profile URL like ${rule.hint}.`)
    }
  }
  if (m.joined !== undefined && (typeof m.joined !== 'string' || !DATE.test(m.joined) || Number.isNaN(Date.parse(m.joined)))) problems.push('"joined" must be a date like 2026-12-16.')
  if (m.placeholder !== undefined && typeof m.placeholder !== 'boolean') problems.push('"placeholder" must be true or false.')
  return problems
}

export function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

export function isSocialUrl(url: string, rule: SocialRule): boolean {
  if (!/^https:\/\//i.test(url)) return false
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' || !rule.hosts.includes(u.hostname.toLowerCase())) return false
    const match = rule.path.exec(u.pathname)
    if (!match) return false
    return !rule.reserved?.includes(match[1].toLowerCase())
  } catch {
    return false
  }
}

/** Ring order: earliest joined first; members without a date go last, by slug. */
export function ringOrder(members: Member[]): Member[] {
  return [...members].sort((a, b) => (a.joined ?? '9999').localeCompare(b.joined ?? '9999') || a.slug.localeCompare(b.slug))
}

/** The member `step` places around the ring from `slug`, or undefined if `slug` isn't in it. */
export function neighbour(members: Member[], slug: string, step: 1 | -1): Member | undefined {
  const i = members.findIndex((m) => m.slug === slug)
  if (i === -1) return undefined
  return members[(i + step + members.length) % members.length]
}

export function siteLabel(url: string): string {
  const { hostname, pathname } = new URL(url)
  return hostname.replace(/^www\./, '') + (pathname === '/' ? '' : pathname.replace(/\/$/, ''))
}
