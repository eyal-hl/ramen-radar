import { OAuthProvider } from '@cloudflare/workers-oauth-provider'
import { Hono } from 'hono'
import { exportData } from './actions'
import { api } from './api'
import { userFromToken } from './auth'
import { consent } from './consent'
import { isLocal, today, type Env } from './core'
import { mcp } from './mcp'
import { servePhoto } from './photos'
import { loadPlaces } from './site'

const HALF_YEAR = 180 * 86400
const BACKUPS_KEPT = 26

const app = new Hono<{ Bindings: Env }>()
app.route('/api', api)
app.route('/', consent)
app.get('/photos/:id/:size', (c) => servePhoto(c.env, c.req.param('id'), c.req.param('size')))

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** The app itself, with the place's name and photo filled in, so a link shared in a chat shows what it is. */
app.get('/place/*', async (c) => {
  const { origin } = new URL(c.req.url)
  const page = await c.env.ASSETS.fetch(new Request(`${origin}/`, { headers: c.req.raw.headers }))
  const id = c.req.path.split('/')[2]
  const place = (await loadPlaces(c.env.DB)).find((p) => p.id === id)
  if (!place) return new Response(page.body, { status: 404, headers: page.headers })
  const score = place.score === null ? 'Not visited yet' : `${place.score.toFixed(1)} out of 10`
  const tags: Record<string, string> = {
    'og:title': place.name,
    'og:description': [score, place.city].filter(Boolean).join(', '),
    'og:url': `${origin}/place/${place.id}`,
  }
  if (place.coverId) tags['og:image'] = `${origin}/photos/${place.coverId}/full`
  return new HTMLRewriter()
    .on('title', { element: (e) => void e.setInnerContent(`${place.name} on Ramen Radar`) })
    .on('meta[property]', {
      element(e) {
        if (tags[e.getAttribute('property') ?? '']) e.remove()
      },
    })
    .on('head', {
      element(e) {
        for (const [property, content] of Object.entries(tags))
          e.append(`<meta property="${property}" content="${escape(content)}">`, { html: true })
      },
    })
    .transform(page as unknown as Response)
})
app.notFound((c) => c.text('Not found.', 404))

// The public address is part of the OAuth metadata, so there is one provider per address.
const providers = new Map<string, OAuthProvider<Env>>()

function providerFor(origin: string): OAuthProvider<Env> {
  let p = providers.get(origin)
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: '/mcp',
      apiHandler: mcp,
      defaultHandler: app as ExportedHandler<Env>,
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      clientIdMetadataDocumentEnabled: true,
      resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin], resource_name: 'Ramen Radar' },
      scopesSupported: ['ramen', 'offline_access'],
      requiredScopes: ['ramen'],
      refreshTokenTTL: HALF_YEAR,
      refreshTokenIdleTTL: HALF_YEAR,
      clientRegistrationTTL: undefined,
      // Assistants that can't do a sign-in can use a personal key on /mcp instead.
      resolveExternalToken: async ({ token, env }) => {
        const user = await userFromToken(env.DB, token, 'key')
        return user && { props: { personId: user.id }, audience: `${origin}/mcp` }
      },
    })
    providers.set(origin, p)
  }
  return p
}

const TIGHT = /^\/(authorize|oauth\/|api\/auth\/(google|dev))/

/** Slows down floods and guessing. Approximate: Cloudflare counts separately in each of its locations. */
async function tooMany(request: Request, env: Env, path: string): Promise<boolean> {
  const from = request.headers.get('CF-Connecting-IP')
  const limiter = TIGHT.test(path) ? env.SIGN_IN_LIMIT : env.LIMIT
  if (!from || !limiter || request.method === 'OPTIONS' || path.startsWith('/photos/')) return false
  return !(await limiter.limit({ key: from })).success
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (await tooMany(request, env, url.pathname))
      return Response.json(
        { error: 'Too many requests. Wait a minute and try again.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      )
    // Everything public is https, even if a request slips in over http.
    const origin = isLocal(request.url) ? url.origin : `https://${url.host}`
    return providerFor(origin).fetch(request, env, ctx)
  },

  /** A weekly copy of all the data, next to the photos. It is never served to anyone. */
  async scheduled(_, env) {
    const copy = JSON.stringify(await exportData(env.DB))
    await env.PHOTOS.put(`backups/${today()}.json`, copy, { httpMetadata: { contentType: 'application/json' } })
    const { objects } = await env.PHOTOS.list({ prefix: 'backups/' })
    const old = objects.map((o) => o.key).sort().slice(0, -BACKUPS_KEPT)
    if (old.length) await env.PHOTOS.delete(old)
  },
} satisfies ExportedHandler<Env>
