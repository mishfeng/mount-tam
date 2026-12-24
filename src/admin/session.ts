// The admin session lives in an encrypted, HttpOnly cookie: there is no database to keep it in.

export interface Session {
  id: number
  login: string
  /** GitHub token used to act on the repository as the signed-in admin. */
  token: string
  /** Echoed in every form so another site cannot submit admin actions. */
  csrf: string
  /** Expiry, in ms since the epoch. */
  exp: number
}

export const SESSION_COOKIE = 'tam_admin'
export const STATE_COOKIE = 'tam_oauth'
export const SESSION_SECONDS = 60 * 60 * 24 * 7

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
}

async function keyFrom(secret: string): Promise<CryptoKey> {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(secret))
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export function randomToken(bytes = 24): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)))
}

export async function sealSession(session: Session, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(secret), encoder.encode(JSON.stringify(session)))
  const out = new Uint8Array(iv.length + sealed.byteLength)
  out.set(iv)
  out.set(new Uint8Array(sealed), iv.length)
  return toBase64Url(out)
}

/** Returns the session, or null when the cookie is missing, tampered with or expired. */
export async function openSession(cookie: string | undefined, secret: string, now = Date.now()): Promise<Session | null> {
  if (!cookie) return null
  try {
    const bytes = fromBase64Url(cookie)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await keyFrom(secret), bytes.slice(12))
    const session = JSON.parse(decoder.decode(plain)) as Session
    if (typeof session.exp !== 'number' || session.exp <= now) return null
    if (typeof session.id !== 'number' || typeof session.token !== 'string' || typeof session.csrf !== 'string') return null
    return session
  } catch {
    return null
  }
}

/** Compares two strings without stopping at the first difference. */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
