// Checks every file in members/ and writes src/generated/ring.json for the Worker.
// With --check it only checks, and exits non-zero if anything is wrong.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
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

if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}

if (process.argv.includes('--check')) {
  console.log(`${members.length} member files look good.`)
} else {
  const out = join(root, 'src', 'generated', 'ring.json')
  const json = JSON.stringify({ hikers: ring.hikers, members: ringOrder(members) }, null, 2) + '\n'
  // Rewriting an unchanged file would make `wrangler dev` rebuild in a loop.
  if (!existsSync(out) || readFileSync(out, 'utf8') !== json) {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, json)
  }
}
