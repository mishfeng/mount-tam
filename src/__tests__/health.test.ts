import { describe, expect, it } from 'vitest'
import { checkMemberHealth, hasWebringEmbed, partitionByHealth } from '../health'
import type { Member } from '../members'

const jane: Member = { slug: 'jane-doe', name: 'Jane Doe', url: 'https://jane.com' }

describe('hasWebringEmbed', () => {
  it('detects script widget with matching slug, iframe embed, and direct ring links', () => {
    expect(hasWebringEmbed('<div data-webring="mount-tam" data-member="jane-doe"></div>', 'jane-doe')).toBe(true)
    expect(hasWebringEmbed('<div data-member="jane-doe" data-webring="mount-tam"></div>', 'jane-doe')).toBe(true)
    expect(hasWebringEmbed('<div data-webring=mount-tam data-member=jane-doe></div>', 'jane-doe')).toBe(true)
    expect(hasWebringEmbed('<iframe src="https://mount-tam.workers.dev/embed/jane-doe?text_color=%23fff"></iframe>', 'jane-doe')).toBe(true)
    expect(hasWebringEmbed('<a href="https://mount-tam.workers.dev/next/jane-doe">next</a>', 'jane-doe')).toBe(true)
    expect(hasWebringEmbed('<a href="https://ring.example/prev/jane-doe">prev</a>', 'jane-doe', 'https://ring.example')).toBe(true)
  })

  it('rejects broken widgets, wrong slugs, and unrelated hosts', () => {
    expect(hasWebringEmbed('<html><body>Hello world</body></html>', 'jane-doe')).toBe(false)
    expect(hasWebringEmbed('<div data-webring="mount-tam" data-member="your-slug"></div>', 'jane-doe')).toBe(false)
    expect(hasWebringEmbed('<div data-webring=mount-tam data-member=jane-doe/>', 'jane-doe')).toBe(false)
    expect(hasWebringEmbed('<div data-webring="mount-tam"></div>', 'jane-doe')).toBe(false)
    expect(hasWebringEmbed('<iframe src="https://mount-tam.workers.dev/embed/other-person"></iframe>', 'jane-doe')).toBe(false)
    expect(hasWebringEmbed('<iframe src="https://example.com/embed/jane-doe"></iframe>', 'jane-doe')).toBe(false)
    expect(hasWebringEmbed('<a href="https://example.com/next/jane-doe">next</a>', 'jane-doe')).toBe(false)
  })
})

describe('checkMemberHealth', () => {
  it('returns null when site is 200 and embeds the widget', async () => {
    const mockFetch = async () => new Response('<iframe src="https://mount-tam.workers.dev/embed/jane-doe"></iframe>', { status: 200 })
    expect(await checkMemberHealth(jane, mockFetch as unknown as typeof fetch)).toBeNull()
  })

  it('reports missing embed, HTTP errors, and unreachable sites', async () => {
    const noEmbed = async () => new Response('<html>hi</html>', { status: 200 })
    expect(await checkMemberHealth(jane, noEmbed as unknown as typeof fetch)).toBe('embed missing from site')

    const notFound = async () => new Response('nope', { status: 404 })
    expect(await checkMemberHealth(jane, notFound as unknown as typeof fetch)).toBe('HTTP 404')

    const offline = async () => {
      throw new Error('ECONNREFUSED')
    }
    expect(await checkMemberHealth(jane, offline as unknown as typeof fetch)).toBe('site unreachable')
  })

  it('caps buffered response size to avoid unbounded memory use', async () => {
    let chunksRead = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksRead++
        controller.enqueue(new Uint8Array(128 * 1024).fill(65))
      },
    })
    const oversized = async () => new Response(stream, { status: 200 })
    expect(await checkMemberHealth(jane, oversized as unknown as typeof fetch)).toBe('embed missing from site')
    expect(chunksRead).toBeLessThanOrEqual(5)
  })
})

describe('partitionByHealth', () => {
  it('splits alive and failed members and ignores inherited Object properties', () => {
    const john: Member = { slug: 'john-doe', name: 'John Doe', url: 'https://john.com' }
    const ctor: Member = { slug: 'constructor', name: 'Ctor', url: 'https://ctor.com' }
    const { alive, failed } = partitionByHealth([jane, john, ctor], { 'john-doe': 'embed missing from site' })
    expect(alive.map((m) => m.slug)).toEqual(['jane-doe', 'constructor'])
    expect(failed).toEqual([{ member: john, reason: 'embed missing from site' }])
  })
})
