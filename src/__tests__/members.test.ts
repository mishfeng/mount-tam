import { describe, expect, it } from 'vitest'
import { memberProblems, neighbour, ringOrder, siteLabel, type Member } from '../members'

const m = (slug: string, joined?: string): Member => ({ slug, name: slug, url: `https://${slug}.com`, joined })

describe('memberProblems', () => {
  it('accepts a minimal member', () => {
    expect(memberProblems('jane-doe', { name: 'Jane', url: 'https://jane.com' })).toEqual([])
  })
  it('rejects bad slugs, non-https urls, unknown fields and bad dates', () => {
    expect(memberProblems('Jane Doe', { name: 'Jane', url: 'https://jane.com' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'http://jane.com' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'javascript:alert(1)' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', city: 'SF' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', joined: '2026-12-110' })).toHaveLength(1)
    expect(memberProblems('jane', [])).toHaveLength(1)
  })
  it('accepts valid social profile URLs and rejects invalid ones', () => {
    expect(
      memberProblems('jane-doe', {
        name: 'Jane',
        url: 'https://jane.com',
        instagram: 'https://instagram.com/jane',
        x: 'https://x.com/jane',
        linkedin: 'https://www.linkedin.com/in/jane/',
      }),
    ).toEqual([])
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', x: 'https://twitter.com/jane' })).toEqual([])
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', instagram: 'http://instagram.com/jane' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', instagram: 'https:instagram.com/jane' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', instagram: 'https:/instagram.com/jane' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', instagram: 'https://instagram.com/' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', instagram: 'https://instagram.com/p/abc123/' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', instagram: 'https://instagram.com/explore' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', x: 'https://example.com/jane' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', x: 'https://x.com/jane/status/12345' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', x: 'https://x.com/home' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', linkedin: 'linkedin.com/in/jane' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', linkedin: 'https://linkedin.com/feed/' })).toHaveLength(1)
    expect(memberProblems('jane', { name: 'Jane', url: 'https://jane.com', linkedin: 'https://linkedin.com/in/' })).toHaveLength(1)
  })
})

describe('ring', () => {
  const ring = ringOrder([m('c'), m('b', '2026-02-01'), m('a', '2026-03-01'), m('d', '2026-01-01')])
  it('orders by join date, undated last', () => {
    expect(ring.map((x) => x.slug)).toEqual(['d', 'b', 'a', 'c'])
  })
  it('wraps around in both directions', () => {
    expect(neighbour(ring, 'c', 1)?.slug).toBe('d')
    expect(neighbour(ring, 'd', -1)?.slug).toBe('c')
    expect(neighbour(ring, 'nope', 1)).toBeUndefined()
  })
})

it('siteLabel drops the scheme, www and trailing slash', () => {
  expect(siteLabel('https://www.jane.com/')).toBe('jane.com')
  expect(siteLabel('https://jane.com/blog/')).toBe('jane.com/blog')
})
