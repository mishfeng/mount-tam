import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const client = readFileSync(new URL('../../public/app.js', import.meta.url), 'utf8')
const members = [
  { slug: 'one', site: 'one.test', name: 'One', url: 'https://one.test/', from: '', placeholder: false },
  { slug: 'two', site: 'two.test', name: 'Two', url: 'https://two.test/', from: '', placeholder: false },
]

function element() {
  const classes = new Set<string>()
  return Object.assign(new EventTarget(), {
    classes,
    classList: { toggle: (name: string, on: boolean) => on ? classes.add(name) : classes.delete(name) },
    dataset: {},
    hidden: false,
    textContent: '',
    src: '',
    focus: vi.fn(),
    onclick: () => {},
    removeAttribute: () => {},
    setAttribute: () => {},
    contains: () => false,
  })
}

function startClient(checkPreview: (url: string) => Promise<Response>, hash = '#wander') {
  const ids = ['data', 'home', 'about', 'members', 'wander', 'join', 'url', 'who', 'frame', 'open',
    'fallback', 'fb-open', 'fb-name', 'fb-note', 'fb-error', 'prev', 'next', 'rand', 'wp', 'wn', 'wr', 'q', 'none', 'map']
  const nodes = Object.fromEntries(ids.map((id) => [id, element()]))
  nodes.data.textContent = JSON.stringify({ members })
  nodes.frame.hidden = true
  const rows = members.map(element)
  const pins = members.map(element)
  const dock = Array.from({ length: 5 }, element)
  runInNewContext(client, {
    document: {
      body: element(),
      getElementById: (id: string) => nodes[id],
      querySelector: (selector: string) => selector === '.brand' ? element() : nodes[selector.slice(1)],
      querySelectorAll: (selector: string) => ({ '#rows .row': rows, '#map .pin': pins, '#dock a': dock })[selector],
    },
    location: { hash },
    history: { replaceState() {} },
    addEventListener() {},
    fetch: (url: string) => url === '/elev.bin' ? Promise.resolve(new Response(null, { status: 404 })) : checkPreview(url),
  })
  return { nodes, rows, pins, dock }
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

describe('Wander controls', () => {
  it('shows a loading status, then hides the fallback once the iframe is shown', async () => {
    const { nodes } = startClient(async () => Response.json({ frameable: true }))
    expect(nodes['fb-note'].textContent).toBe('Loading one.test…')
    expect(nodes.frame.hidden).toBe(true)
    await settle()
    expect(nodes.frame.src).toBe('https://one.test/')
    expect(nodes.frame.hidden).toBe(false)
    expect(nodes.fallback.hidden).toBe(true)
  })

  it('keeps the fallback and gives an ordinary status when a site cannot be embedded', async () => {
    const { nodes } = startClient(async () => Response.json({ frameable: false }))
    await settle()
    expect(nodes.fallback.hidden).toBe(false)
    expect(nodes.frame.hidden).toBe(true)
    expect(nodes['fb-note'].textContent).toBe('one.test can’t be shown inside another page.')
    expect(nodes['fb-error'].textContent).toBe('')
  })

  it('announces a failed preview check without removing the link', async () => {
    const { nodes } = startClient(async () => new Response(null, { status: 500 }))
    await settle()
    expect(nodes['fb-note'].textContent).toBe('')
    expect(nodes['fb-error'].textContent).toContain('Couldn’t check the preview.')
    expect(nodes['fb-open'].hidden).toBe(false)
  })

  it('does not replace the latest status with an earlier preview failure', async () => {
    let rejectEarlier!: (error: Error) => void
    const earlier = new Promise<Response>((_, reject) => { rejectEarlier = reject })
    const { nodes } = startClient((url) => url.endsWith('/one') ? earlier : Promise.resolve(Response.json({ frameable: false })))
    nodes.next.onclick()
    rejectEarlier(new Error('Offline'))
    await settle()
    expect(nodes['fb-note'].textContent).toBe('two.test can’t be shown inside another page.')
    expect(nodes['fb-error'].textContent).toBe('')
  })

  it('pairs pin and row focus styles and only moves focus when the trigger is hidden', () => {
    const { nodes, rows, pins, dock } = startClient(async () => Response.json({ frameable: false }), '#members')
    rows[0].dispatchEvent(new Event('focusin'))
    rows[0].dispatchEvent(new Event('mouseleave'))
    expect(rows[0].classes.has('hot')).toBe(true)
    expect(pins[0].classes.has('hot')).toBe(true)
    rows[0].dispatchEvent(new Event('focusout'))
    expect(pins[0].classes.has('hot')).toBe(false)

    dock[3].dispatchEvent(new Event('click', { cancelable: true }))
    expect(nodes.wander.focus).not.toHaveBeenCalled()
    dock[2].dispatchEvent(new Event('click', { cancelable: true }))
    rows[1].dispatchEvent(new Event('click'))
    expect(nodes.wander.focus).toHaveBeenCalledWith({ preventScroll: true })
    dock[0].dispatchEvent(new Event('click', { cancelable: true }))
    nodes.wn.onclick()
    expect(nodes.wander.focus).toHaveBeenCalledTimes(2)
  })
})
