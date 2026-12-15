import { useEffect, useRef, useState } from 'react'
import { reload, request } from './data'
import { Dialog, Field, useSaving } from './ui'

interface GoogleId {
  initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void
  renderButton(el: HTMLElement, o: Record<string, unknown>): void
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } }
  }
}

let script: Promise<void> | null = null
/** Google's script loads only when someone wants to sign in. */
const loadGoogle = () =>
  (script ??= new Promise((done, fail) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.onload = () => done()
    s.onerror = () => {
      script = null
      fail(new Error('Google’s sign-in couldn’t load. Check your connection, or a browser extension that blocks it.'))
    }
    document.head.append(s)
  }))

export function SignIn({ onClose }: { onClose: () => void }) {
  const spot = useRef<HTMLDivElement>(null)
  const [config, setConfig] = useState<{ googleClientId: string; devLogin: boolean } | null>(null)
  const { run, problem, busy } = useSaving()

  const finish = (how: string, body: unknown) =>
    run(async () => {
      await request('POST', `/auth/${how}`, body)
      await reload()
      onClose()
    })

  useEffect(() => {
    void run(async () => {
      const c = await request<{ googleClientId: string; devLogin: boolean }>('GET', '/config')
      setConfig(c)
      if (!c.googleClientId) return
      await loadGoogle()
      const { id } = window.google!.accounts
      id.initialize({ client_id: c.googleClientId, callback: (r) => void finish('google', r) })
      if (spot.current) id.renderButton(spot.current, { theme: 'outline', size: 'large', text: 'continue_with', width: 280, locale: 'en' })
    })
  }, [])

  return (
    <Dialog title="Sign in" onClose={onClose}>
      <h2>Sign in</h2>
      <p>For people an owner has added. Use the Google account with the address they added. <a href="/privacy">What this shares</a></p>
      <div ref={spot} className="google" />
      {config && !config.googleClientId && <p>Google sign-in isn’t set up yet. The steps are in SETUP.md.</p>}
      {config?.devLogin && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void finish('dev', { email: new FormData(e.currentTarget).get('email') })
          }}
        >
          <Field label="Email, for local testing">
            <input name="email" type="email" required autoComplete="off" />
          </Field>
          <button className="button" disabled={busy}>Sign in for testing</button>
        </form>
      )}
      {problem}
      <form method="dialog"><button className="quiet">Cancel</button></form>
    </Dialog>
  )
}
