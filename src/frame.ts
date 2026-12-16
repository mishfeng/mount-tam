/** Whether a site's response headers let another site show it in an iframe. */
export function allowsFraming(headers: Headers): boolean {
  if (headers.has('x-frame-options')) return false
  const csp = headers.get('content-security-policy')
  if (!csp) return true
  const ancestors = csp
    .split(';')
    .map((d) => d.trim().toLowerCase())
    .find((d) => d.startsWith('frame-ancestors'))
  if (!ancestors) return true
  const sources = ancestors.split(/\s+/).slice(1)
  return sources.includes('*') || sources.includes('https:')
}
