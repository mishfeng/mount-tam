// Checks every member's site for reachability and a Mount Tam webring embed,
// then updates health.json when the failure map changes.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkMemberHealth, type HealthReport } from '../src/health'
import type { Member } from '../src/members'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const membersDir = join(root, 'members')
const healthPath = join(root, 'health.json')

const members: Member[] = readdirSync(membersDir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((file) => {
    const slug = file.slice(0, -'.json'.length)
    const raw = JSON.parse(readFileSync(join(membersDir, file), 'utf8')) as Omit<Member, 'slug'>
    return { slug, ...raw }
  })

const ringOrigin = process.env.RING_ORIGIN?.trim() || undefined

const results = await Promise.all(
  members.map(async (member) => ({
    slug: member.slug,
    reason: await checkMemberHealth(member, fetch, ringOrigin),
  })),
)

const failures: Record<string, string> = {}
for (const { slug, reason } of results) {
  if (reason) failures[slug] = reason
}

const prev: HealthReport = existsSync(healthPath)
  ? (JSON.parse(readFileSync(healthPath, 'utf8')) as HealthReport)
  : { checkedAt: null, failures: {} }

const changed = JSON.stringify(prev.failures) !== JSON.stringify(failures)
if (changed || process.argv.includes('--force')) {
  const checkedAt = new Date().toISOString()
  const since: Record<string, string> = {}
  for (const slug of Object.keys(failures)) {
    const before = prev.since && Object.hasOwn(prev.since, slug) ? prev.since[slug] : undefined
    since[slug] = Object.hasOwn(prev.failures, slug) && before ? before : checkedAt
  }
  const report: HealthReport = { checkedAt, failures, since }
  writeFileSync(healthPath, JSON.stringify(report, null, 2) + '\n')
  console.log(`Updated health.json (${Object.keys(failures).length}/${members.length} failing).`)
} else {
  console.log(`No healthcheck changes (${Object.keys(failures).length}/${members.length} failing).`)
}
