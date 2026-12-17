// Mount Tam Webring widget: ← mountain →
//
//   <div data-webring="mount-tam" data-member="your-slug"></div>
//   <script src="https://THE-RING/embed.js" defer></script>
//
// Style it from your own CSS with --webring-size, --webring-color and --webring-accent.
(function () {
  var el = document.querySelector('div[data-webring="mount-tam"]')
  if (!el || el.shadowRoot) return

  var script = document.currentScript
  if (!script || !script.src) return
  var BASE = new URL(script.src).origin

  var slug = el.getAttribute('data-member')
  var valid = slug && /^[a-z0-9-]+$/.test(slug)

  var PEAK =
    '<svg viewBox="0 0 120 80" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="width:1.8em;height:1.2em;fill:currentColor">' +
    '<path d="M2 78 L22 52 L31 58 L52 22 L60 30 L68 10 L76 26 L84 20 L100 50 L108 46 L118 78 Z"/></svg>'

  var STYLES =
    ':host{display:block;font-size:var(--webring-size,1rem);color:var(--webring-color,inherit)}' +
    'nav{display:flex;align-items:center;justify-content:center;gap:0.5em}' +
    'a{color:var(--webring-color,inherit);text-decoration:none;transition:color 0.2s ease}' +
    'a:hover{color:var(--webring-accent,#ff6a3d)}' +
    'a:focus-visible{outline:2px solid var(--webring-accent,#ff6a3d);outline-offset:3px;border-radius:2px}' +
    '.arrow{font-size:0.9em;font-weight:700;line-height:1}' +
    '.peak{display:inline-flex;align-items:center}' +
    '@media (prefers-reduced-motion:reduce){a{transition:none}}'

  function link(href, className, label) {
    var a = document.createElement('a')
    a.href = href
    a.target = '_top'
    a.rel = 'noopener'
    a.className = className
    a.setAttribute('aria-label', label)
    return a
  }

  var root = el.attachShadow({ mode: 'open' })
  var style = document.createElement('style')
  style.textContent = STYLES
  root.appendChild(style)

  var nav = document.createElement('nav')
  nav.setAttribute('aria-label', 'Mount Tam Webring')
  if (valid) {
    var prev = link(BASE + '/prev/' + slug, 'arrow', 'Previous site in the Mount Tam Webring')
    prev.textContent = '\u2190'
    nav.appendChild(prev)
  }
  var home = link(BASE, 'peak', 'Mount Tam Webring')
  home.innerHTML = PEAK
  nav.appendChild(home)
  if (valid) {
    var next = link(BASE + '/next/' + slug, 'arrow', 'Next site in the Mount Tam Webring')
    next.textContent = '\u2192'
    nav.appendChild(next)
  }
  root.appendChild(nav)
})()
