import { createRemoteJWKSet, jwtVerify } from 'jose'
import { AppError, emailKey, isAppOwner, isLocal, newId, now, type Env, type User } from './core'

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))
const SESSION_DAYS = 180
const USER_COLUMNS = 'p.id, p.name, p.email, p.picture, p.role'

export interface Profile {
  sub: string | null
  email: string
  name: string
  picture: string | null
}

export async function verifyGoogle(env: Env, credential: string): Promise<Profile> {
  if (!env.GOOGLE_CLIENT_ID) throw new AppError('Google sign-in is not set up on the server yet.', 502)
  try {
    const { payload } = await jwtVerify(credential, googleKeys, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: env.GOOGLE_CLIENT_ID,
      algorithms: ['RS256'],
    })
    if (payload.email_verified !== true || typeof payload.email !== 'string') throw new Error('unverified')
    return {
      sub: payload.sub!,
      email: payload.email,
      name: String(payload.name || payload.email.split('@')[0]),
      picture: typeof payload.picture === 'string' ? payload.picture : null,
    }
  } catch {
    throw new AppError('Google sign-in could not be verified. Try signing in again.', 401)
  }
}

/** Only people an owner added can sign in. Their name stays as it is on their reviews, not as Google has it. */
export async function signIn(env: Env, profile: Profile): Promise<User> {
  const key = emailKey(profile.email)
  const owner = isAppOwner(env, profile.email)
  const found = await env.DB.prepare(
    `SELECT ${USER_COLUMNS} FROM people p WHERE removed_at IS NULL AND email_key IS NOT NULL AND (google_sub = ?1 OR email_key = ?2)
     ORDER BY google_sub = ?1 DESC LIMIT 1`,
  )
    .bind(profile.sub, key)
    .first<User>()

  if (found) {
    const role = owner ? 'owner' : found.role
    await env.DB.prepare(
      'UPDATE people SET google_sub = COALESCE(?, google_sub), picture = COALESCE(?, picture), role = ?, last_seen_at = ? WHERE id = ?',
    )
      .bind(profile.sub, profile.picture, role, now(), found.id)
      .run()
    return { ...found, role, picture: profile.picture ?? found.picture }
  }
  if (!owner)
    throw new AppError(`${profile.email} hasn't been added to Ramen Radar. Ask an owner to add this address on the People page.`, 403)
  const user: User = { id: newId(), name: profile.name, email: profile.email, picture: profile.picture, role: 'owner' }
  await env.DB.prepare(
    `INSERT INTO people (id, name, email, email_key, google_sub, picture, role, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, 'owner', ?, ?)`,
  )
    .bind(user.id, user.name, user.email, key, profile.sub, user.picture, now(), now())
    .run()
  return user
}

/** Signing in without Google, for local testing only. */
export const devLoginAllowed = (env: Env, url: string) => env.DEV_LOGIN === 'true' && isLocal(url)
export const devProfile = (email: string): Profile => ({ sub: null, email, name: email.split('@')[0], picture: null })

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function issueToken(db: D1Database, personId: string, kind: 'web' | 'key', label: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const random = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  const token = `ramen_${kind}_${random}`
  const id = newId()
  const expires = kind === 'web' ? new Date(Date.now() + SESSION_DAYS * 864e5).toISOString() : null
  await db
    .prepare('INSERT INTO tokens (id, hash, person_id, kind, label, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, await sha256(token), personId, kind, label, now(), expires)
    .run()
  return { id, token }
}

/** Website sessions and assistant keys are separate: neither works in the other's place. */
export async function userFromToken(db: D1Database, token: string | undefined, kind: 'web' | 'key') {
  if (!token?.startsWith(`ramen_${kind}_`)) return null
  return db
    .prepare(
      `SELECT ${USER_COLUMNS}, t.id AS tokenId FROM tokens t JOIN people p ON p.id = t.person_id
       WHERE t.hash = ? AND t.kind = ? AND (t.expires_at IS NULL OR t.expires_at > ?) AND p.removed_at IS NULL AND p.email IS NOT NULL`,
    )
    .bind(await sha256(token), kind, now())
    .first<User & { tokenId: string }>()
}

export const userById = (db: D1Database, id: string) =>
  db
    .prepare(`SELECT ${USER_COLUMNS} FROM people p WHERE p.id = ? AND p.removed_at IS NULL AND p.email IS NOT NULL`)
    .bind(id)
    .first<User>()

/** Ends every website session, key and connected assistant of someone. */
export async function cutAccess(env: Env, personId: string) {
  await env.DB.prepare('DELETE FROM tokens WHERE person_id = ?').bind(personId).run()
  const { items } = await env.OAUTH_PROVIDER.listUserGrants(personId)
  for (const g of items) await env.OAUTH_PROVIDER.revokeGrant(g.id, personId)
}

// The session cookie can't be read by scripts on the page. Over https it is also tied to this exact address.
export const cookieName = (url: string) => (isLocal(url) ? 'session' : '__Host-session')
export const cookieOptions = (url: string) => ({
  httpOnly: true,
  secure: !isLocal(url),
  sameSite: 'Lax' as const,
  path: '/',
  maxAge: SESSION_DAYS * 86400,
})
