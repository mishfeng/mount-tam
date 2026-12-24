import { raw } from 'hono/html'
import { isSafeColor, isSafeFontSize, isSafeFontStack, type EmbedColors, type Member } from './members'

const DEFAULTS = {
  border: '#c7b89c',
  text: '#1c3829',
  links: '#27536e',
  on_links: '#f6f0e3',
  background: 'transparent',
  font_stack: "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  font_size: '13px',
}

function pickColor(override: string | undefined, configured: string | undefined, fallback: string): string {
  if (isSafeColor(override)) return override.trim()
  if (isSafeColor(configured)) return configured.trim()
  return fallback
}

export function EmbedPage(props: {
  member: Member
  origin: string
  overrides?: EmbedColors
}) {
  const { member, origin, overrides } = props
  const cfg = member.embed
  const colors = {
    border: pickColor(overrides?.border, cfg?.colors?.border, DEFAULTS.border),
    text: pickColor(overrides?.text, cfg?.colors?.text, DEFAULTS.text),
    links: pickColor(overrides?.links, cfg?.colors?.links, DEFAULTS.links),
    on_links: pickColor(overrides?.on_links, cfg?.colors?.on_links, DEFAULTS.on_links),
    background: pickColor(overrides?.background, cfg?.colors?.background, DEFAULTS.background),
  }
  const fontStack = isSafeFontStack(cfg?.font_stack) ? cfg.font_stack.trim() : DEFAULTS.font_stack
  const fontSize = isSafeFontSize(cfg?.font_size) ? cfg.font_size.trim() : DEFAULTS.font_size
  const stylesheets = cfg?.stylesheets ?? []

  const css = [
    `*{box-sizing:border-box}`,
    `html,body{height:100%;margin:0;overflow:hidden;background:${colors.background}}`,
    `body{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border:1.5px solid ${colors.border};border-radius:10px;color:${colors.text};font-family:${fontStack};font-size:${fontSize};line-height:1.35;text-align:center;user-select:none}`,
    `nav{flex:1;min-width:0}`,
    `.title{display:inline-flex;align-items:center;justify-content:center;gap:6px;margin:0 0 6px;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`,
    `.title svg{width:1.45em;height:0.98em;fill:currentColor;flex-shrink:0}`,
    `.links{display:flex;justify-content:center;gap:12px}`,
    `a{color:${colors.links};text-decoration:none;padding:1px 3px;border-radius:3px;white-space:nowrap;transition:color .15s,background .15s}`,
    `a:hover,a:focus-visible{color:${colors.on_links};background:${colors.links};outline:none}`,
    `a::before{content:"["}`,
    `a::after{content:"]"}`,
    `@media (max-width:360px){body{padding:10px;gap:6px}.title span{display:none}}`,
  ].join('')

  return (
    <>
      {raw('<!DOCTYPE html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <meta name="robots" content="noindex" />
          <title>{`Mount Tam Webring — ${member.name}`}</title>
          {stylesheets.map((href) => (
            <link rel="stylesheet" href={href} />
          ))}
          <style>{raw(css)}</style>
        </head>
        <body>
          <a href={`${origin}/prev/${member.slug}`} target="_parent" rel="noopener">
            ← prev
          </a>
          <nav aria-label="Mount Tam Webring">
            <p class="title">
              <svg viewBox="0 0 120 80" aria-hidden="true">
                <path d="M2 78 L22 52 L31 58 L52 22 L60 30 L68 10 L76 26 L84 20 L100 50 L108 46 L118 78 Z" />
              </svg>
              <span>{`${member.name} @ mount tam`}</span>
            </p>
            <div class="links">
              <a href={`${origin}/#members`} target="_blank" rel="noopener">
                list
              </a>
              <a href={`${origin}/random?from=${member.slug}`} target="_parent" rel="noopener">
                rand
              </a>
            </div>
          </nav>
          <a href={`${origin}/next/${member.slug}`} target="_parent" rel="noopener">
            next →
          </a>
        </body>
      </html>
    </>
  )
}
