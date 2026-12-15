// The website's entrance. What it can do is in actions.ts; here are only sign-in, uploads and connected assistants.
import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import type { Site } from '../shared/types'
import { photoTarget, runAction, savePhoto } from './actions'
import { cookieName, cookieOptions, devLoginAllowed, devProfile, issueToken, signIn, userFromToken, verifyGoogle } from './auth'
import { AppError, type Ctx, type Env, type User } from './core'
import { loadPlaces } from './site'

export const api = new Hono<{ Bindings: Env; Variables: { ctx: Ctx } }>()

/** A message a person can act on, for anything that was refused. Null when it is our fault. */
export function explain(err: unknown): { message: string; status: AppError['status'] } | null {
  if (err instanceof AppError) return { message: err.message, status: err.status }
  if (err instanceof z.ZodError) {
    const { message, path } = err.issues[0]
    const technical = /^(Invalid|Too|Expected)/.test(message) && path.length
    return { message: technical ? `${path.join('.')}: ${message}` : message, status: 400 }
  }
  return null
}

api.onError((err, c) => {
  const known = explain(err)
  if (known) return c.json({ error: known.message }, known.status)
  console.error(err)
  return c.json({ error: 'Something went wrong on the server. Try again.' }, 500)
})

const asUser = ({ id, name, email, picture, role }: User): User => ({ id, name, email, picture, role })

api.use('*', async (c, next) => {
  // The browser sends the cookie on its own, so changes are only accepted from this website's own pages.
  if (c.req.method !== 'GET' && c.req.header('Origin') !== new URL(c.req.url).origin)
    throw new AppError('This request came from another website.', 403)
  const found = await userFromToken(c.env.DB, getCookie(c, cookieName(c.req.url)), 'web')
  c.set('ctx', { env: c.env, db: c.env.DB, user: found && asUser(found), via: 'site' })
  c.header('Cache-Control', 'no-store')
  await next()
})

const signedIn = (ctx: Ctx) => {
  if (!ctx.user) throw new AppError('Sign in first.', 401)
  return ctx.user
}

api.get('/config', (c) =>
  c.json({ googleClientId: c.env.GOOGLE_CLIENT_ID, devLogin: devLoginAllowed(c.env, c.req.url) }),
)

api.get('/site', async (c) => {
  const { ctx } = c.var
  const people = await ctx.db
    .prepare('SELECT id, name FROM people WHERE removed_at IS NULL ORDER BY created_at, name')
    .all<{ id: string; name: string }>()
  return c.json({ me: ctx.user, places: await loadPlaces(ctx.db), people: people.results } satisfies Site)
})

api.post('/do/:action', async (c) => {
  const result = await runAction(c.var.ctx, c.req.param('action'), await c.req.json().catch(() => ({})))
  return c.json((result ?? null) as {})
})

api.post('/photos', async (c) => {
  signedIn(c.var.ctx)
  const sent = await c.req.formData().catch(() => {
    throw new AppError('The upload did not arrive whole. Try again.')
  })
  const form = sent as unknown as { get(key: string): string | Blob | null }
  const word = (key: string) => {
    const value = form.get(key)
    return typeof value === 'string' && value ? value : undefined
  }
  const file = form.get('file')
  const thumb = form.get('thumb')
  if (!(file instanceof Blob)) throw new AppError('Choose a photo.')
  const target = await photoTarget(c.var.ctx, { place: word('place'), visit: word('visit') })
  const saved = await savePhoto(c.var.ctx, {
    ...target,
    bytes: await file.arrayBuffer(),
    thumb: thumb instanceof Blob ? await thumb.arrayBuffer() : undefined,
    caption: word('caption')?.slice(0, 300) ?? null,
    cover: word('cover') === 'true',
  })
  return c.json(saved, 201)
})

// ---------- sign-in ----------

async function startSession(c: Parameters<typeof setCookie>[0], env: Env, user: User) {
  const { token } = await issueToken(env.DB, user.id, 'web', 'Website')
  setCookie(c, cookieName(c.req.url), token, cookieOptions(c.req.url))
  return c.json(asUser(user))
}

api.post('/auth/google', async (c) => {
  const { credential } = z.object({ credential: z.string() }).parse(await c.req.json())
  return startSession(c, c.env, await signIn(c.env, await verifyGoogle(c.env, credential)))
})

api.post('/auth/dev', async (c) => {
  if (!devLoginAllowed(c.env, c.req.url)) throw new AppError('Not found.', 404)
  const { email } = z.object({ email: z.email() }).parse(await c.req.json())
  return startSession(c, c.env, await signIn(c.env, devProfile(email)))
})

api.post('/auth/sign-out', async (c) => {
  const found = await userFromToken(c.env.DB, getCookie(c, cookieName(c.req.url)), 'web')
  if (found) await c.env.DB.prepare('DELETE FROM tokens WHERE id = ?').bind(found.tokenId).run()
  deleteCookie(c, cookieName(c.req.url), cookieOptions(c.req.url))
  return c.json({ ok: true })
})

/** For a lost phone. */
api.post('/auth/sign-out-everywhere', async (c) => {
  await c.env.DB.prepare(`DELETE FROM tokens WHERE person_id = ? AND kind = 'web'`).bind(signedIn(c.var.ctx).id).run()
  deleteCookie(c, cookieName(c.req.url), cookieOptions(c.req.url))
  return c.json({ ok: true })
})

// ---------- assistants: only on the website, so an assistant can't give itself or others a way in ----------

api.get('/assistants', async (c) => {
  const user = signedIn(c.var.ctx)
  const { items } = await c.env.OAUTH_PROVIDER.listUserGrants(user.id)
  const keys = await c.env.DB.prepare(
    `SELECT id, label, created_at AS at FROM tokens WHERE person_id = ? AND kind = 'key' ORDER BY created_at DESC`,
  )
    .bind(user.id)
    .all<{ id: string; label: string; at: string }>()
  const connected = items.map((g) => ({
    id: g.id,
    label: String((g.metadata as { label?: string } | null)?.label ?? 'Assistant'),
    at: new Date(g.createdAt * 1000).toISOString(),
  }))
  return c.json({ connected, keys: keys.results })
})
api.delete('/assistants/:id', async (c) => {
  await c.env.OAUTH_PROVIDER.revokeGrant(c.req.param('id'), signedIn(c.var.ctx).id)
  return c.json({ ok: true })
})
api.post('/keys', async (c) => {
  const user = signedIn(c.var.ctx)
  const label = z.string().trim().min(1, 'Name the key after what will use it.').max(60)
  const body = z.object({ label }).parse(await c.req.json())
  return c.json(await issueToken(c.env.DB, user.id, 'key', body.label), 201)
})
api.delete('/keys/:id', async (c) => {
  await c.env.DB.prepare(`DELETE FROM tokens WHERE id = ? AND person_id = ? AND kind = 'key'`)
    .bind(c.req.param('id'), signedIn(c.var.ctx).id)
    .run()
  return c.json({ ok: true })
})

api.all('*', (c) => c.json({ error: 'Not found.' }, 404))
