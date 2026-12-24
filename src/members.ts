export interface EmbedColors {
  border?: string
  text?: string
  links?: string
  on_links?: string
  background?: string
}

export interface EmbedConfig {
  colors?: EmbedColors
  stylesheets?: string[]
  font_stack?: string
  font_size?: string
}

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
  /** Optional iframe embed styling overrides. */
  embed?: EmbedConfig
  /** YYYY-MM-DD. Sets the member's place in the ring. */
  joined?: string
  /** Stand-in entry to delete once real members join. */
  placeholder?: boolean
  /** Kept out of the ring and the public directory until the owner resumes them. */
  paused?: boolean
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const COLOR = /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|transparent)$/i
const FONT_STACK = /^[A-Za-z0-9 ,"'_-]+$/
const FONT_SIZE = /^\d+(?:\.\d+)?(?:px|rem|em|%)$/
const FIELDS = ['name', 'url', 'from', 'instagram', 'x', 'linkedin', 'embed', 'joined', 'placeholder', 'paused']
const EMBED_FIELDS = ['colors', 'stylesheets', 'font_stack', 'font_size']
const EMBED_COLOR_FIELDS = ['border', 'text', 'links', 'on_links', 'background']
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
  if (m.embed !== undefined) problems.push(...embedProblems(m.embed))
  if (m.joined !== undefined && (typeof m.joined !== 'string' || !DATE.test(m.joined) || Number.isNaN(Date.parse(m.joined)))) problems.push('"joined" must be a date like 2026-12-16.')
  if (m.placeholder !== undefined && typeof m.placeholder !== 'boolean') problems.push('"placeholder" must be true or false.')
  if (m.paused !== undefined && typeof m.paused !== 'boolean') problems.push('"paused" must be true or false.')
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

export function isSafeColor(val: unknown): val is string {
  return typeof val === 'string' && COLOR.test(val.trim())
}

export function isSafeFontStack(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0 && val.length <= 120 && FONT_STACK.test(val)
}

export function isSafeFontSize(val: unknown): val is string {
  return typeof val === 'string' && val.length <= 20 && FONT_SIZE.test(val.trim())
}

function embedProblems(raw: unknown): string[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return ['"embed" must be a JSON object.']
  }
  const problems: string[] = []
  const e = raw as Record<string, unknown>
  for (const key of Object.keys(e)) {
    if (!EMBED_FIELDS.includes(key)) {
      problems.push(`Unknown embed field "${key}". Allowed fields: ${EMBED_FIELDS.join(', ')}.`)
    }
  }
  if (e.colors !== undefined) {
    if (typeof e.colors !== 'object' || e.colors === null || Array.isArray(e.colors)) {
      problems.push('"embed.colors" must be an object of hex colors.')
    } else {
      const c = e.colors as Record<string, unknown>
      for (const key of Object.keys(c)) {
        if (!EMBED_COLOR_FIELDS.includes(key)) {
          problems.push(`Unknown embed.colors field "${key}". Allowed fields: ${EMBED_COLOR_FIELDS.join(', ')}.`)
        } else if (c[key] !== undefined && !isSafeColor(c[key])) {
          problems.push(`"embed.colors.${key}" must be a hex color (like #1c3829) or transparent.`)
        }
      }
    }
  }
  if (e.stylesheets !== undefined) {
    if (!Array.isArray(e.stylesheets) || e.stylesheets.length > 3 || e.stylesheets.some((s) => typeof s !== 'string' || !/^https:\/\//i.test(s) || !isHttpsUrl(s))) {
      problems.push('"embed.stylesheets" must be a list of up to 3 https:// URLs.')
    }
  }
  if (e.font_stack !== undefined && !isSafeFontStack(e.font_stack)) {
    problems.push('"embed.font_stack" must be a valid CSS font-family list (120 characters at most).')
  }
  if (e.font_size !== undefined && !isSafeFontSize(e.font_size)) {
    problems.push('"embed.font_size" must be a CSS size like 13px, 0.9rem, or 1em.')
  }
  return problems
}

/** Ring order: earliest joined first; members without a date go last, by slug. */
export function ringOrder(members: Member[]): Member[] {
  return [...members].sort((a, b) => (a.joined ?? '9999').localeCompare(b.joined ?? '9999') || a.slug.localeCompare(b.slug))
}

export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}

function hashSeed(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Deterministic daily shuffle of the ring, changing once per UTC day. */
export function dailyRingOrder(members: Member[], dateKey: string = todayUtc()): Member[] {
  const list = ringOrder(members)
  const rand = mulberry32(hashSeed(`mount-tam:${dateKey}`))
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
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
