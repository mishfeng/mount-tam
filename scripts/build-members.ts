// Checks every file in members/ and writes src/generated/ring.json for the Worker.
// With --check it only checks, and exits non-zero if anything is wrong.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyWidgetDefaults, contentProblems, type SiteContent } from '../src/content'
import { memberProblems, ringOrder, type Member } from '../src/members'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const members: Member[] = []
const errors: string[] = []
const urls = new Map<string, string>()

for (const file of readdirSync(join(root, 'members')).sort()) {
  if (!file.endsWith('.json')) {
    errors.push(`members/${file}: only .json files belong in members/.`)
    continue
  }
  const slug = file.slice(0, -'.json'.length)
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(join(root, 'members', file), 'utf8'))
  } catch (e) {
    errors.push(`members/${file}: not valid JSON (${(e as Error).message}).`)
    continue
  }
  const problems = memberProblems(slug, raw)
  if (problems.length) {
    errors.push(...problems.map((p) => `members/${file}: ${p}`))
    continue
  }
  const member = { slug, ...(raw as Omit<Member, 'slug'>) }
  const taken = urls.get(new URL(member.url).href)
  if (taken) errors.push(`members/${file}: "url" is already used by members/${taken}.json.`)
  urls.set(new URL(member.url).href, slug)
  members.push(member)
}

const ring = JSON.parse(readFileSync(join(root, 'ring.json'), 'utf8')) as { hikers?: unknown }
if (!Number.isInteger(ring.hikers) || (ring.hikers as number) < 0) errors.push('ring.json: "hikers" must be a whole number.')

const healthFile = join(root, 'health.json')
let health: { checkedAt: string | null; failures: Record<string, string>; since?: Record<string, string> } = { checkedAt: null, failures: {} }
if (existsSync(healthFile)) {
  try {
    const rawHealth = JSON.parse(readFileSync(healthFile, 'utf8')) as { checkedAt?: unknown; failures?: unknown; since?: unknown }
    const stringMap = (v: unknown) =>
      typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string')
    if (
      (rawHealth.since !== undefined && !stringMap(rawHealth.since)) ||
      (rawHealth.checkedAt !== null && typeof rawHealth.checkedAt !== 'string') ||
      typeof rawHealth.failures !== 'object' ||
      rawHealth.failures === null ||
      Array.isArray(rawHealth.failures) ||
      Object.values(rawHealth.failures as Record<string, unknown>).some((v) => typeof v !== 'string')
    ) {
      errors.push('health.json: must have "checkedAt" (string or null), "failures" (object of strings) and, optionally, "since" (object of strings).')
    } else {
      health = {
        checkedAt: rawHealth.checkedAt as string | null,
        failures: rawHealth.failures as Record<string, string>,
        ...(rawHealth.since ? { since: rawHealth.since as Record<string, string> } : {}),
      }
    }
  } catch (e) {
    errors.push(`health.json: not valid JSON (${(e as Error).message}).`)
  }
}

let content: SiteContent | undefined
try {
  const rawContent = JSON.parse(readFileSync(join(root, 'content.json'), 'utf8')) as unknown
  const problems = contentProblems(rawContent)
  if (problems.length) errors.push(...problems.map((p) => `content.json: ${p}`))
  else content = rawContent as SiteContent
} catch (e) {
  errors.push(`content.json: not valid JSON (${(e as Error).message}).`)
}

// The script widget is a static file, so its defaults are written into it rather than read at run time.
const embedFile = join(root, 'public', 'embed.js')
if (content) {
  const embed = readFileSync(embedFile, 'utf8')
  const wanted = applyWidgetDefaults(embed, content)
  if (wanted !== embed) {
    if (process.argv.includes('--check')) errors.push('public/embed.js: widget defaults do not match content.json. Run `npm run build` and commit the result.')
    else writeFileSync(embedFile, wanted)
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}

if (process.argv.includes('--check')) {
  console.log(`${members.length} member files look good.`)
} else {
  const out = join(root, 'src', 'generated', 'ring.json')
  const json = JSON.stringify({ hikers: ring.hikers, members: ringOrder(members), health, content }, null, 2) + '\n'
  // Rewriting an unchanged file would make `wrangler dev` rebuild in a loop.
  if (!existsSync(out) || readFileSync(out, 'utf8') !== json) {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, json)
  }
}
