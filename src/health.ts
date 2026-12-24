import type { Member } from './members'

export interface HealthReport {
  checkedAt: string | null
  failures: Record<string, string>
}

export interface FailedMember {
  member: Member
  reason: string
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Returns true when a member's homepage HTML appears to embed or link back to the ring. */
export function hasWebringEmbed(html: string, slug: string): boolean {
  const s = escapeRegExp(slug)
  const patterns = [
    /data-webring\s*=\s*["']mount-tam["']/i,
    new RegExp(`/embed/${s}(?:[?"'#\\s>]|$)`, 'i'),
    new RegExp(`/(?:next|prev)/${s}(?:[?"'#\\s>]|$)`, 'i'),
  ]
  return patterns.some((re) => re.test(html))
}

/** Returns a short failure reason string, or null if the member's site passes. */
export async function checkMemberHealth(
  member: Member,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const res = await fetchFn(member.url, {
      redirect: 'follow',
      headers: { 'user-agent': 'mount-tam-webring-healthcheck' },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return `HTTP ${res.status}`
    const html = await res.text()
    if (!hasWebringEmbed(html, member.slug)) return 'embed missing from site'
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
    const reason = failures[member.slug]
    if (reason) failed.push({ member, reason })
    else alive.push(member)
  }
  return { alive, failed }
}
