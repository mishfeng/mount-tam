import { raw } from 'hono/html'
import { DEFAULT_CONTENT, linkHref, parseAbout, type Block, type SiteContent } from './content'
import type { FailedMember } from './health'
import map from './map.json'
import { siteLabel, todayUtc, type Member } from './members'

const REPO = 'https://github.com/wallacelhtang/mount-tam'

export function joinPrUrl(dateKey: string = todayUtc(), example: SiteContent['join']['example'] = DEFAULT_CONTENT.join.example): string {
  const template = JSON.stringify({ ...example, joined: dateKey }, null, 2) + '\n'
  const params = new URLSearchParams({
    filename: 'members/your-name.json',
    value: template,
  })
  return `${REPO}/new/main?${params.toString()}`
}
/** A value as it must be written between the quotes of a JSON string. */
const inJson = (value: string) => JSON.stringify(value).slice(1, -1)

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

const InstagramIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="2.5" y="2.5" width="19" height="19" rx="5" />
    <circle cx="12" cy="12" r="4.5" />
    <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
  </svg>
)

const XIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
)

const LinkedInIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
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

/** The About panel: the first heading is the panel title, with its last word outlined. */
const About = ({ blocks, contact }: { blocks: Block[]; contact: SiteContent['contact'] }) => (
  <>
    {blocks.map((block, i) => {
      if (block.type === 'heading') {
        if (i > 0) return <h3 class="big">{block.text}</h3>
        const cut = block.text.lastIndexOf(' ')
        return (
          <h2 id="about-title" class="big">
            {cut > 0 && block.text.slice(0, cut + 1)}
            <span class="out">{block.text.slice(cut + 1)}</span>
          </h2>
        )
      }
      return (
        <p>
          {block.inline.map((part) => {
            if (part.type === 'bold') return <b>{part.text}</b>
            if (part.type === 'text') return part.text
            const href = linkHref(part.target, contact)
            if (!href) return part.text
            return href.startsWith('mailto:') ? <a href={href}>{part.text}</a> : <a href={href} target="_blank" rel="noopener noreferrer">{part.text}</a>
          })}
        </p>
      )
    })}
  </>
)

const INTRO_GATE = `(function(){try{if((location.hash===''||location.hash==='#home')&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&!sessionStorage.getItem('intro')){document.documentElement.classList.add('intro');sessionStorage.setItem('intro','1')}}catch(e){}})()`

export const Page = ({
  members,
  failed = [],
  hikers,
  origin,
  dateKey = todayUtc(),
  content = DEFAULT_CONTENT,
}: {
  members: Member[]
  failed?: FailedMember[]
  hikers: number
  origin: string
  dateKey?: string
  content?: SiteContent
}) => {
  const data = {
    members: members.map((m) => ({ slug: m.slug, name: m.name, url: m.url, site: siteLabel(m.url), from: m.from ?? '', placeholder: m.placeholder === true })),
    image: map.image,
    geo: map.geo,
    elev: map.elev,
    peak: map.peak,
    bay: map.bay,
  }
  const { title, description } = content.site
  const example = content.join.example
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <title>{title}</title>
          <meta name="description" content={description} />
          <meta property="og:title" content={title} />
          <meta property="og:description" content={description} />
          <meta property="og:type" content="website" />
          <meta property="og:url" content={`${origin}/`} />
          <meta property="og:image" content={`${origin}/og.jpg`} />
          <meta property="og:image:width" content="1200" />
          <meta property="og:image:height" content="630" />
          <meta property="og:image:alt" content="A shaded relief map of Mount Tamalpais with the webring drawn as a loop trail around the peak." />
          <meta name="twitter:card" content="summary_large_image" />
          <meta name="theme-color" content="#ede5d5" />
          <link rel="icon" href="/favicon.ico" sizes="48x48" />
          <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
          <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
          <link href="https://fonts.googleapis.com/css2?family=Nunito:wght@600;700;800;900;1000&family=IBM+Plex+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
          <link rel="stylesheet" href="/app.css" />
          {/* Decide before first paint whether the opening zoom plays, so the page never flashes in first. */}
          <script dangerouslySetInnerHTML={{ __html: INTRO_GATE }} />
        </head>
        <body data-p="0">
          <Map members={members} />

          <header class="hud mono">
            <a class="brand" href="#home"><Peak />{title}</a>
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
                <About blocks={parseAbout(content.about)} contact={content.contact} />
                <p class="mono credit">Terrain: Mapzen Terrain Tiles, AWS Open Data</p>
              </div>
            </section>

            <section class="page" id="members" aria-labelledby="members-title" inert>
              <div class="glass list">
                <span class="mono">03 / Members · shuffles daily</span>
                <h2 id="members-title" class="big">On the <span class="out">trail</span></h2>
                <label class="search"><span class="sr">Search members</span><input id="q" placeholder="search members" autocomplete="off" /></label>
                <div class="rows-head mono" aria-hidden="true">
                  <span>Name</span>
                  <span>Hometown</span>
                  <span>Site</span>
                  <span>Links</span>
                </div>
                <div id="rows">
                  {members.map((m, i) => {
                    const hasSocials = Boolean(m.instagram || m.x || m.linkedin)
                    return (
                      <div class="row" data-i={i}>
                        <button type="button" class="row-open">
                          <span class="name">{m.name}</span>
                          <span class="from mono">{m.from || '—'}</span>
                          <span class="site mono">{siteLabel(m.url)}</span>
                        </button>
                        <span class="socials">
                          {m.linkedin && (
                            <a href={m.linkedin} target="_blank" rel="noopener noreferrer" aria-label={`${m.name} on LinkedIn`} title="LinkedIn">
                              <LinkedInIcon />
                            </a>
                          )}
                          {m.instagram && (
                            <a href={m.instagram} target="_blank" rel="noopener noreferrer" aria-label={`${m.name} on Instagram`} title="Instagram">
                              <InstagramIcon />
                            </a>
                          )}
                          {m.x && (
                            <a href={m.x} target="_blank" rel="noopener noreferrer" aria-label={`${m.name} on X`} title="X">
                              <XIcon />
                            </a>
                          )}
                          {!hasSocials && <span class="mono dash" aria-hidden="true">—</span>}
                        </span>
                      </div>
                    )
                  })}
                </div>
                <p class="mono" id="none" role="status">{members.length ? '' : 'No members yet.'}</p>
                {failed.length > 0 && (
                  <div class="failures" id="failures">
                    <p class="mono failures-head">Healthcheck failures (hidden from ring)</p>
                    <div class="failures-list">
                      {failed.map(({ member, reason }) => (
                        <div class="failure-row mono">
                          <a href={member.url} target="_blank" rel="noopener noreferrer">{member.name}</a>
                          <span class="reason">{reason}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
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
                  <i># 1. {content.join.steps[0]}</i>{'\n'}
                  {`<iframe src="${origin}/embed/`}<em>you</em>{'" title="Mount Tam Webring" width="100%" height="84" frameborder="0"></iframe>'}{'\n\n'}
                  <i># 2. {content.join.steps[1]}</i>{'\n'}
                  <u>$</u> cat members/<em>you</em>.json{'\n'}
                  {'{ "name": "'}<em>{inJson(example.name)}</em>{'", "url": "'}<em>{inJson(example.url)}</em>{'", "from": "'}<em>{inJson(example.from)}</em>{'", "instagram": "'}<em>{inJson(example.instagram)}</em>{'", "x": "'}<em>{inJson(example.x)}</em>{'", "linkedin": "'}<em>{inJson(example.linkedin)}</em>{'" }'}{'\n\n'}
                  <i># 3. {content.join.steps[2]}</i>
                </pre>
                <div class="go">
                  <a class="btn solid" href={joinPrUrl(dateKey, example)} target="_blank" rel="noopener">Create PR on GitHub →</a>
                  <a class="btn ghost" href={`${REPO}#join-the-ring`} target="_blank" rel="noopener">Docs</a>
                </div>
                <p class="fine">
                  Heads up: the widget counts visits to the pages it is on, for every member.{' '}
                  <a href={`${REPO}#what-the-ring-records`} target="_blank" rel="noopener">What the ring records</a>
                </p>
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
          {/* Before app.js, which removes ?ref= and ?utm_source= from the address. */}
          <script src="/track.js" defer></script>
          <script src="/app.js" defer></script>
        </body>
      </html>
    </>
  )
}
