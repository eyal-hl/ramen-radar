// The page an assistant sends the person to: "Let Claude use Ramen Radar?" Signing in with Google is the yes.
import { AuthorizationError } from '@cloudflare/workers-oauth-provider'
import { Hono } from 'hono'
import { html } from 'hono/html'
import { devLoginAllowed, devProfile, signIn, verifyGoogle } from './auth'
import { AppError, type Env } from './core'

export const consent = new Hono<{ Bindings: Env }>()

const page = (title: string, content: unknown) => html`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  body { font: 17px/1.5 system-ui, sans-serif; margin: 0; min-height: 100vh; display: grid; place-content: center;
    padding: 24px; box-sizing: border-box; background: #24308f; color: #fff }
  main { max-width: 26rem } h1 { font-size: 1.7rem; line-height: 1.2; margin: 0 0 .75rem } p { margin: 0 0 1rem }
  small { display: block; margin-top: 1.25rem } .g_id_signin { min-height: 44px; color-scheme: light }
  button, input { font: inherit; padding: .6rem .9rem; border-radius: 8px; border: 0; margin: 0 .4rem .4rem 0 }
  button { background: #ffc02e; color: #151c46; font-weight: 600 }
</style></head><body><main>${content}</main></body></html>`

const csp = [
  "default-src 'none'",
  "style-src 'unsafe-inline' https://accounts.google.com/gsi/style",
  "script-src 'unsafe-inline' https://accounts.google.com/gsi/client",
  'connect-src https://accounts.google.com/gsi/',
  'frame-src https://accounts.google.com/gsi/',
  'img-src data: https://*.gstatic.com https://*.googleusercontent.com',
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join('; ')

consent.get('/authorize', async (c) => {
  const oauth = c.env.OAUTH_PROVIDER
  const request = await oauth.parseAuthRequest(c.req.raw)
  const about = await oauth.describeConsent(request)
  const { handle, headers } = await oauth.beginConsent(request)
  headers.forEach((value, key) => c.header(key, value, { append: true }))
  c.header('Content-Security-Policy', csp)
  // Google's button needs to know which site it is on.
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
  const dev = devLoginAllowed(c.env, c.req.url)

  return c.html(
    page(
      'Connect an assistant',
      html`<h1>Let ${about.clientDomain ?? about.clientName} use Ramen Radar?</h1>
    <p>It will be able to do what you can: add, edit and delete places, visits, reviews and photos. If you are an owner, it
      can also add and remove people.</p>
    ${
      about.redirectIsLoopback
        ? html`<p>This request comes from a program on your own computer. Continue only if you just started it.</p>`
        : html`<p>You'll be sent back to <strong>${about.redirectHost}</strong>. If you didn't start this, close the page.</p>`
    }
    <form method="post" action="/authorize">
      <input type="hidden" name="handle" value="${handle}">
      <input type="hidden" name="credential">
      ${dev ? html`<input name="devEmail" placeholder="Email (local testing)"><button name="allow" value="dev">Allow</button>` : ''}
    </form>
    <script>function allow(r) { const f = document.forms[0]; f.credential.value = r.credential; f.submit() }</script>
    <div id="g_id_onload" data-client_id="${c.env.GOOGLE_CLIENT_ID}" data-callback="allow" data-auto_prompt="false"></div>
    <div class="g_id_signin" data-text="continue_with" data-size="large" data-width="280"></div>
    <small>Signing in with Google allows it. You can disconnect it later on the Assistants page.</small>
    <script src="https://accounts.google.com/gsi/client" async></script>`,
    ),
  )
})

consent.post('/authorize', async (c) => {
  const oauth = c.env.OAUTH_PROVIDER
  const form = await c.req.parseBody()
  const dev = form.allow === 'dev' && devLoginAllowed(c.env, c.req.url)
  const user = await signIn(
    c.env,
    dev ? devProfile(String(form.devEmail ?? '')) : await verifyGoogle(c.env, String(form.credential ?? '')),
  )
  const { request, headers } = await oauth.approveConsent(c.req.raw, String(form.handle ?? ''))
  const about = await oauth.describeConsent(request)
  const { redirectTo } = await oauth.completeAuthorization({
    request,
    userId: user.id,
    scope: request.scope,
    metadata: { label: about.clientDomain ?? about.clientName },
    props: { personId: user.id },
  })
  headers.set('Location', redirectTo)
  return new Response(null, { status: 302, headers })
})

consent.onError((err, c) => {
  if (!(err instanceof AppError) && !(err instanceof AuthorizationError)) console.error(err)
  const [message, status] =
    err instanceof AppError
      ? [err.message, err.status]
      : ['This link is not valid or has expired. Start again from your assistant.', 400 as const]
  return c.html(page('Could not connect', html`<h1>Could not connect</h1><p>${message}</p>`), status)
})
