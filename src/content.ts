// The site's editable words and widget defaults. They live in content.json at the repo root,
// are checked and bundled at build time, and can be changed from /admin/content.
import defaults from '../content.json'
import { isSafeColor } from './members'

export interface SiteContent {
  site: { title: string; description: string }
  /** About panel text: "# Heading" lines, blank lines between paragraphs, **bold**, [text](link). */
  about: string
  contact: { email: string; subject: string }
  join: {
    /** The three numbered comment lines in the Join panel. */
    steps: string[]
    /** Placeholder values shown in the Join panel and pre-filled in the new-member file. */
    example: Record<(typeof EXAMPLE_FIELDS)[number], string>
  }
  widget: {
    /** --webring-size when a member sets none; the mountain is 2.5x this tall. */
    size: string
    /** Hex colors; empty means the member page's own text color, no hover color, or its background. */
    color: string
    accent: string
    fog: string
    /** Length of the fog-and-sunrise animation. */
    sequenceSeconds: number
    /** How long the sun stays up after the animation when the pointer has already left. */
    holdSeconds: number
  }
}

export const EXAMPLE_FIELDS = ['name', 'url', 'from', 'instagram', 'x', 'linkedin'] as const
export const DEFAULT_CONTENT = defaults as SiteContent

export type Inline = { type: 'text'; text: string } | { type: 'bold'; text: string } | { type: 'link'; text: string; target: string }
export type Block = { type: 'heading'; text: string } | { type: 'paragraph'; inline: Inline[] }

const INLINE = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g

function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) out.push({ type: 'text', text: text.slice(last, match.index) })
    if (match[1] !== undefined) out.push({ type: 'bold', text: match[1] })
    else out.push({ type: 'link', text: match[2], target: match[3] })
    last = match.index + match[0].length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}

/** Splits the About text into headings and paragraphs. A "# " line is always a heading of its own. */
export function parseAbout(text: string): Block[] {
  const blocks: Block[] = []
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', inline: parseInline(paragraph.join(' ')) })
    paragraph = []
  }
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim()
    if (!line) flush()
    else if (line.startsWith('# ')) {
      flush()
      blocks.push({ type: 'heading', text: line.slice(2).trim() })
    } else paragraph.push(line)
  }
  flush()
  return blocks
}

export function contactHref(contact: SiteContent['contact']): string {
  const subject = encodeURIComponent(contact.subject).replace(/'/g, '%27')
  return `mailto:${contact.email}${subject ? `?subject=${subject}` : ''}`
}

/** Where an About link goes, or null when the target is not allowed. */
export function linkHref(target: string, contact: SiteContent['contact']): string | null {
  if (target === 'contact') return contactHref(contact)
  if (/^mailto:[^\s@]+@[^\s@]+$/.test(target)) return target
  try {
    return new URL(target).protocol === 'https:' ? target : null
  } catch {
    return null
  }
}

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/
const SIZE = /^\d+(?:\.\d+)?(?:px|rem|em)$/
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Everything wrong with a content.json value, in words the admin form can show. Empty when it is fine. */
export function contentProblems(raw: unknown): string[] {
  if (!isRecord(raw)) return ['content.json must be an object.']
  const problems: string[] = []
  const line = (value: unknown, label: string, max: number, required = true) => {
    if (typeof value !== 'string' || /[\r\n]/.test(value) || value.length > max || (required && !value.trim())) {
      problems.push(`${label} must be ${required ? '' : 'empty or '}one line of at most ${max} characters.`)
      return false
    }
    return true
  }

  const site = isRecord(raw.site) ? raw.site : {}
  line(site.title, 'Site title', 60)
  line(site.description, 'Share description', 200)

  const contact = isRecord(raw.contact) ? raw.contact : {}
  if (typeof contact.email !== 'string' || !EMAIL.test(contact.email)) problems.push('Contact email must be an email address.')
  line(contact.subject, 'Email subject', 150, false)

  if (typeof raw.about !== 'string' || !raw.about.trim() || raw.about.length > 4000) {
    problems.push('About text must be between 1 and 4000 characters.')
  } else {
    const blocks = parseAbout(raw.about)
    if (blocks[0]?.type !== 'heading' || !blocks[0].text) problems.push('About text must start with a heading line, like "# What’s a webring?".')
    const safeContact = { email: 'a@b.co', subject: '' }
    for (const block of blocks) {
      if (block.type !== 'paragraph') continue
      for (const part of block.inline) {
        if (part.type === 'link' && !linkHref(part.target, safeContact)) {
          problems.push(`About link "${part.text}" must point to an https:// address, a mailto: address, or the word contact.`)
        }
      }
    }
  }

  const join = isRecord(raw.join) ? raw.join : {}
  if (!Array.isArray(join.steps) || join.steps.length !== 3) problems.push('Join instructions must have exactly three steps.')
  else join.steps.forEach((step, i) => line(step, `Join step ${i + 1}`, 120))
  const example = isRecord(join.example) ? join.example : {}
  for (const key of EXAMPLE_FIELDS) line(example[key], `Template example "${key}"`, 100)

  const widget = isRecord(raw.widget) ? raw.widget : {}
  if (typeof widget.size !== 'string' || !SIZE.test(widget.size) || parseFloat(widget.size) <= 0) problems.push('Widget size must be a length like 1rem or 16px.')
  for (const key of ['color', 'accent', 'fog'] as const) {
    const value = widget[key]
    if (value !== '' && !(isSafeColor(value) && HEX.test(value))) problems.push(`Widget ${key} must be empty or a hex color like #244a36.`)
  }
  const between = (value: unknown, label: string, min: number, max: number) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) problems.push(`${label} must be a number from ${min} to ${max}.`)
  }
  between(widget.sequenceSeconds, 'Widget animation length', 3, 12)
  between(widget.holdSeconds, 'Widget sun hold time', 0, 10)
  return problems
}

const WIDGET_BLOCK = /(\/\* widget-defaults:start[^\n]*\*\/\n)[\s\S]*?(\n\s*\/\* widget-defaults:end \*\/)/

/** Returns embed.js with its defaults block rewritten from the site content. */
export function applyWidgetDefaults(source: string, content: SiteContent): string {
  if (!WIDGET_BLOCK.test(source)) throw new Error('embed.js is missing its widget-defaults block.')
  const values = { ringName: content.site.title, ...content.widget }
  return source.replace(WIDGET_BLOCK, (_, start: string, end: string) => `${start}  const DEFAULTS = ${JSON.stringify(values)};${end}`)
}

export const serializeContent = (content: SiteContent) => JSON.stringify(content, null, 2) + '\n'
