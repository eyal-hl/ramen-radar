import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider'
import type { Role } from '../shared/types'

export interface Env {
  DB: D1Database
  PHOTOS: R2Bucket
  OAUTH_KV: KVNamespace
  OAUTH_PROVIDER: OAuthHelpers
  ASSETS: Fetcher
  GOOGLE_CLIENT_ID: string
  /** Comma-separated. They can always sign in and are always owners, so nobody can be locked out. */
  OWNER_EMAILS?: string
  /** 'true' only in .dev.vars: allows signing in without Google on localhost. */
  DEV_LOGIN?: string
  LIMIT?: RateLimit
  SIGN_IN_LIMIT?: RateLimit
}

export interface User {
  id: string
  name: string
  email: string
  picture: string | null
  role: Role
}

/** Who is asking, and through which entrance. `user` is null for visitors who aren't signed in. */
export interface Ctx {
  env: Env
  db: D1Database
  user: User | null
  via: 'site' | 'assistant'
}

/** An error whose message is safe and useful to show to the person. */
export class AppError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502 = 400,
  ) {
    super(message)
  }
}

export const now = () => new Date().toISOString()
/** The date in Israel, where the bowls are. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
export const newId = () => crypto.randomUUID()

/** Gmail ignores dots and +tags, so dana.levi@gmail.com and danalevi@gmail.com are one person. */
export function emailKey(email: string): string {
  const [local, domain] = email.trim().toLowerCase().split('@')
  if (domain === 'gmail.com' || domain === 'googlemail.com')
    return `${local.split('+')[0].replaceAll('.', '')}@gmail.com`
  return `${local}@${domain}`
}

export function isAppOwner(env: Env, email: string): boolean {
  const owners = (env.OWNER_EMAILS ?? '').split(',').filter((e) => e.includes('@'))
  return owners.map(emailKey).includes(emailKey(email))
}

export const isLocal = (url: string) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname)
