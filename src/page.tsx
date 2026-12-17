import { raw } from 'hono/html'
import map from './map.json'
import { siteLabel, type Member } from './members'

const REPO = 'https://github.com/wallacelhtang/mount-tam'
const PAGES = ['Home', 'About', 'Members', 'Wander', 'Join']
const PEAK_ICON = 'M2 78 L22 52 L31 58 L52 22 L60 30 L68 10 L76 26 L84 20 L100 50 L108 46 L118 78 Z'

// The ring is drawn as a loop trail around the peak, one stop per member.
const LOOP = { cx: 660, cy: 285, rx: 150, ry: 115, start: -100 }

function stops(count: number): [number, number][] {
  return Array.from({ length: count }, (_, i) => {
    const t = ((LOOP.start + (360 / count) * i) * Math.PI) / 180
    return [Math.round(LOOP.cx + Math.cos(t) * LOOP.rx), Math.round(LOOP.cy + Math.sin(t) * LOOP.ry)]
  })
}

function loopPath(points: [number, number][]): string {
  if (points.length < 2) return ''
  // Each leg bows outward a little so the loop reads as a trail, not a polygon.
  return points
    .map((p, i) => {
      const n = points[(i + 1) % points.length]
      const bow = points.length > 2 ? 1.14 : 1
      const qx = LOOP.cx + ((p[0] + n[0]) / 2 - LOOP.cx) * bow
      const qy = LOOP.cy + ((p[1] + n[1]) / 2 - LOOP.cy) * bow
      return `${i ? '' : `M${p[0]},${p[1]}`} Q${qx.toFixed(1)},${qy.toFixed(1)} ${n[0]},${n[1]}`
    })
    .join('')
}

const Peak = () => (
  <svg viewBox="0 0 120 80" aria-hidden="true">
    <path fill="currentColor" d={PEAK_ICON} />
  </svg>
)

const Map = ({ members }: { members: Member[] }) => {
  const points = stops(members.length)
  const d = loopPath(points)
  const [px, py] = map.peak
  const viewBox = `0 0 ${map.box[0]} ${map.box[1]}`
  return (
    <>
      <svg id="terrain" viewBox={viewBox} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <image href="/relief.jpg" x={map.image.x} y={map.image.y} width={map.image.w} height={map.image.h} preserveAspectRatio="none" />
      </svg>
      <div class="map-scrim" aria-hidden="true"></div>
      <svg id="map" viewBox={viewBox} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {Object.entries(map.places).map(([name, [x, y]]) => (
          <g class={x < 450 ? 'place under-title' : 'place'}>
            <circle cx={x} cy={y} r="2" />
            <text x={x + 7} y={y + 3}>{name}</text>
          </g>
        ))}
        <path class="trail-bg" d={d} />
        <path class="trail" d={d} />
        <g class="peak">
          <path d={`M${px - 9},${py + 6} l9,-16 l9,16z`} />
          <text x={px} y={py + 22}>MT TAMALPAIS · 2,571 FT</text>
        </g>
        {members.map((m, i) => {
          const [x, y] = points[i]
          const right = x > LOOP.cx
          return (
            <g class="pin" data-i={i}>
              <circle cx={x} cy={y} r="11" />
              <text class="num" x={x} y={y + 4}>{i + 1}</text>
              <text class="lab" x={x + (right ? 18 : -18)} y={y + 4} text-anchor={right ? 'start' : 'end'}>{siteLabel(m.url)}</text>
            </g>
          )
        })}
      </svg>
    </>
  )
}

const INTRO_GATE = `(function(){try{if((location.hash===''||location.hash==='#home')&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&!sessionStorage.getItem('intro')){document.documentElement.classList.add('intro');sessionStorage.setItem('intro','1')}}catch(e){}})()`

export const Page = ({ members, hikers, origin }: { members: Member[]; hikers: number; origin: string }) => {
  const data = {
    members: members.map((m) => ({ slug: m.slug, name: m.name, url: m.url, site: siteLabel(m.url), from: m.from ?? '', placeholder: m.placeholder === true })),
    image: map.image,
    geo: map.geo,
    elev: map.elev,
    peak: map.peak,
    bay: map.bay,
  }
  const description = 'A small webring that loops around Mount Tam. Visiting the Bay? Come up with me.'
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <title>Mount Tam Webring</title>
          <meta name="description" content={description} />
          <meta property="og:title" content="Mount Tam Webring" />
          <meta property="og:description" content={description} />
          <meta property="og:type" content="website" />
          <meta property="og:url" content={`${origin}/`} />
          <meta property="og:image" content={`${origin}/og.jpg`} />
          <meta property="og:image:width" content="1200" />
          <meta property="og:image:height" content="630" />
          <meta property="og:image:alt" content="A shaded relief map of Mount Tamalpais with the webring drawn as a loop trail around the peak." />
          <meta name="twitter:card" content="summary_large_image" />
          <meta name="theme-color" content="#0b0d0c" />
          <link rel="icon" href="/favicon.ico" sizes="48x48" />
          <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
          <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
          <link href="https://fonts.googleapis.com/css2?family=Mulish:wght@400;600;700;900;1000&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet" />
          <link rel="stylesheet" href="/app.css" />
          {/* Decide before first paint whether the opening zoom plays, so the page never flashes in first. */}
          <script dangerouslySetInnerHTML={{ __html: INTRO_GATE }} />
        </head>
        <body data-p="0">
          <Map members={members} />

          <header class="hud mono">
            <a class="brand" href="#home"><Peak />Mount Tam Webring</a>
            <span class="readouts">
              <span class="cursor-only" id="ll">37.9291° N 122.5778° W</span>
              <span class="cursor-only">Elev <b id="el">2,571</b> ft</span>
              <span><b>{members.length}</b> {members.length === 1 ? 'member' : 'members'}</span>
              <span><b>{hikers}</b> hiked</span>
            </span>
          </header>

          <main>
            <section class="page" id="home" aria-labelledby="home-title">
              <h1 id="home-title" class="big"><span>Mount</span>{' '}<span class="out">Tam</span></h1>
              <nav class="widget glass" aria-label="Visit a member">
                <button id="wp" aria-label="Previous member">←</button>
                <button id="wr" aria-label="Random member"><Peak /></button>
                <button id="wn" aria-label="Next member">→</button>
              </nav>
            </section>

            <section class="page" id="about" aria-labelledby="about-title" inert>
              <div class="glass card">
                <span class="mono">02 / About</span>
                <h2 id="about-title" class="big">What is a <span class="out">webring?</span></h2>
                <p>One of the earliest ways people found new corners of the web. Each site links to the next, forming a loop you can follow from person to person. No algorithm, no feed, no ads.</p>
                <p>This one loops around Mount Tam, my favorite place in the Bay. I grew up in San Francisco and didn’t appreciate it until college. Since then I’ve brought up friends from Singapore, Canada and Ohio, and once 47 people at the same time.</p>
                <p>Visiting, interning here, or just around? <a href="https://wallacetang.com">Hit me up</a> and I’ll take you. Not a big deal.</p>
                <p class="mono credit">Terrain: Mapzen Terrain Tiles, AWS Open Data</p>
              </div>
            </section>

            <section class="page" id="members" aria-labelledby="members-title" inert>
              <div class="glass list">
                <span class="mono">03 / Members</span>
                <h2 id="members-title" class="big">On the <span class="out">trail</span></h2>
                <label class="search"><span class="sr">Search members</span><input id="q" placeholder="search members" autocomplete="off" /></label>
                <div id="rows">
                  {members.map((m, i) => (
                    <button class="row" data-i={i}>
                      <span class="mono">{String(i + 1).padStart(2, '0')}</span>
                      <span><b>{m.name}</b><small>{siteLabel(m.url)}</small></span>
                      <span class="mono">{m.from}</span>
                    </button>
                  ))}
                </div>
                <p class="mono" id="none" role="status">{members.length ? '' : 'No members yet.'}</p>
              </div>
            </section>

            <section class="page" id="wander" aria-labelledby="wander-title" tabindex={-1} inert>
              <h2 id="wander-title" class="sr">Wander</h2>
              <div class="win">
                <div class="bar"><span class="dots"><i></i><i></i><i></i></span><span class="url" id="url"></span></div>
                <div class="view">
                  <div class="fallback" id="fallback">
                    <b id="fb-name"></b>
                    <div class="mono">
                      <div id="fb-note" role="status">{members.length ? '' : 'No members yet.'}</div>
                      <div id="fb-error" role="alert"></div>
                    </div>
                    <a class="btn solid" id="fb-open" target="_blank" rel="noopener" hidden>Open site ↗</a>
                  </div>
                  <iframe id="frame" title="Member site" sandbox="allow-scripts allow-same-origin allow-popups" referrerpolicy="no-referrer" hidden></iframe>
                </div>
              </div>
              <div class="ctl">
                <button class="btn" id="prev">← Prev</button>
                <span class="who" id="who"></span>
                <button class="btn" id="rand">Random</button>
                <a class="btn" id="open" target="_blank" rel="noopener">Open ↗</a>
                <button class="btn solid" id="next">Next →</button>
              </div>
            </section>

            <section class="page" id="join" aria-labelledby="join-title" inert>
              <div class="pitch">
                <h2 id="join-title" class="big">Want<br /><span class="out">in?</span></h2>
                <div class="count"><b>{hikers}</b><span class="mono">people hiked<br />up so far</span></div>
              </div>
              <div class="term glass">
                <div class="bar"><span class="dots"><i></i><i></i><i></i></span>join the ring</div>
                <pre>
                  <i># 1. add the widget to the bottom of your site</i>{'\n'}
                  {'<div data-webring="mount-tam" data-member="'}<em>you</em>{'"></div>'}{'\n'}
                  {`<script src="${origin}/embed.js" defer></script>`}{'\n\n'}
                  <i># 2. create your member file</i>{'\n'}
                  <u>$</u> cat members/<em>you</em>.json{'\n'}
                  {'{ "name": "'}<em>Your Name</em>{'", "url": "'}<em>https://you.com</em>{'", "from": "'}<em>Somewhere</em>{'" }'}{'\n\n'}
                  <i># 3. open a pull request</i>{'\n'}
                  <u>$</u> gh pr create --title "add <em>you</em>"
                </pre>
                <div class="go"><a class="btn solid" href={`${REPO}#join-the-ring`} target="_blank" rel="noopener">Join on GitHub →</a></div>
              </div>
            </section>
          </main>

          <nav class="dock glass" id="dock" aria-label="Pages">
            {PAGES.map((name) => (
              <a href={`#${name.toLowerCase()}`}>{name}</a>
            ))}
          </nav>
          <span class="keys mono">← → to switch</span>

          <script id="data" type="application/json">{raw(JSON.stringify(data).replace(/</g, '\\u003c'))}</script>
          <script src="/intro.js" defer></script>
          <script src="/app.js" defer></script>
        </body>
      </html>
    </>
  )
}
