import type { Member } from './members'

export interface HealthReport {
  checkedAt: string | null
  failures: Record<string, string>
  /** When each failing member first failed (ISO time). */
  since?: Record<string, string>
}

export interface FailedMember {
  member: Member
  reason: string
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Returns true when a member's homepage HTML appears to embed or link back to the ring. */
export function hasWebringEmbed(html: string, slug: string, ringOrigin?: string): boolean {
  const s = escapeRegExp(slug)
  const attr = (name: string, val: string) =>
    `\\b${name}\\s*=\\s*(?:"${val}"|'${val}'|${val}(?=[\\s>]))`
  const webringAttr = attr('data-webring', 'mount-tam')
  const memberAttr = attr('data-member', s)
  const widgetPatterns = [
    new RegExp(`<[^>]*${webringAttr}[^>]*${memberAttr}[^>]*>`, 'i'),
    new RegExp(`<[^>]*${memberAttr}[^>]*${webringAttr}[^>]*>`, 'i'),
  ]
  const originPattern = ringOrigin
    ? escapeRegExp(ringOrigin.replace(/\/+$/, ''))
    : 'https://[^/"\'\\s>]*(?:mount-tam|mounttam|mttam)[^/"\'\\s>]*'
  const linkPattern = new RegExp(`${originPattern}/(?:embed|next|prev)/${s}(?:[?"'#\\s>]|$)`, 'i')
  return widgetPatterns.some((re) => re.test(html)) || linkPattern.test(html)
}

const MAX_BODY_BYTES = 512 * 1024

async function readCappedText(res: Response, maxBytes: number = MAX_BODY_BYTES): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, maxBytes)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  let out = ''
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read()
      if (done) break
      const remaining = maxBytes - total
      const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value
      total += chunk.byteLength
      out += decoder.decode(chunk, { stream: true })
      if (total >= maxBytes) {
        await reader.cancel()
        break
      }
    }
    out += decoder.decode()
  } finally {
    reader.releaseLock()
  }
  return out
}

/** Returns a short failure reason string, or null if the member's site passes. */
export async function checkMemberHealth(
  member: Member,
  fetchFn: typeof fetch = fetch,
  ringOrigin?: string,
): Promise<string | null> {
  try {
    const res = await fetchFn(member.url, {
      redirect: 'follow',
      headers: { 'user-agent': 'mount-tam-webring-healthcheck' },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return `HTTP ${res.status}`
    const html = await readCappedText(res)
    if (!hasWebringEmbed(html, member.slug, ringOrigin)) return 'embed missing from site'
    return null
  } catch {
    return 'site unreachable'
  }
}

/** Splits members into healthy (alive) members and failed members with reasons. */
export function partitionByHealth(
  members: Member[],
  failures: Record<string, string> = {},
): { alive: Member[]; failed: FailedMember[] } {
  const alive: Member[] = []
  const failed: FailedMember[] = []
  for (const member of members) {
    const reason = Object.hasOwn(failures, member.slug) ? failures[member.slug] : undefined
    if (reason) failed.push({ member, reason })
    else alive.push(member)
  }
  return { alive, failed }
}
