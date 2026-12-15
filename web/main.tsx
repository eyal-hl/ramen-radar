import '@fontsource/karantina/latin-700.css'
import '@fontsource/karantina/hebrew-700.css'
import '@fontsource/ibm-plex-sans-hebrew/latin-400.css'
import '@fontsource/ibm-plex-sans-hebrew/hebrew-400.css'
import '@fontsource/ibm-plex-sans-hebrew/latin-600.css'
import '@fontsource/ibm-plex-sans-hebrew/hebrew-600.css'
import './style.css'
import { Component, StrictMode, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Link, Route, Switch, useLocation } from 'wouter'
import { Privacy } from './Privacy'
import { loadError, reload, request, site, useFreshSite } from './data'
import { Home } from './Home'
import { Activity, Assistants, People } from './Manage'
import { PlaceForm } from './PlaceForm'
import { PlacePage } from './PlacePage'
import { SignIn } from './SignIn'
import { Toast, useTitle } from './ui'
import { VisitForm } from './VisitForm'
import { Visits } from './Visits'

const MapPage = lazy(() => import('./MapPage'))

function Account({ onSignIn }: { onSignIn: () => void }) {
  const me = site.use()?.me
  const menu = useRef<HTMLDetailsElement>(null)
  const [path] = useLocation()
  useEffect(() => menu.current?.removeAttribute('open'), [path])
  useEffect(() => {
    const away = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) menu.current?.removeAttribute('open')
    }
    document.addEventListener('click', away)
    return () => document.removeEventListener('click', away)
  }, [])

  if (!me) return <button className="quiet" onClick={onSignIn}>Sign in</button>
  const signOut = async (path: string) => {
    await request('POST', `/auth/${path}`)
    await reload()
  }
  return (
    <details className="account" ref={menu} onKeyDown={(e) => e.key === 'Escape' && menu.current?.removeAttribute('open')}>
      <summary aria-label={`Account of ${me.name}`}>
        {me.picture ? <img src={me.picture} alt="" referrerPolicy="no-referrer" /> : <span>{[...me.name][0]}</span>}
      </summary>
      <div className="menu">
        <p><bdi>{me.name}</bdi><small>{me.email}</small></p>
        <Link href="/people">People</Link>
        <Link href="/activity">Activity</Link>
        <Link href="/assistants">Assistants</Link>
        <button onClick={() => signOut('sign-out')}>Sign out</button>
        <button onClick={() => confirm('Sign out on all your devices?') && signOut('sign-out-everywhere')}>Sign out everywhere</button>
      </div>
    </details>
  )
}

function NotFound() {
  useTitle('Page not found')
  return (
    <main className="page narrow">
      <h1>There’s nothing here</h1>
      <p>The link may be old, or the place was deleted.</p>
      <Link href="/" className="button">See the ranking</Link>
    </main>
  )
}

/** If a page breaks, say so instead of showing nothing. */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="page narrow">
        <h1>This page broke</h1>
        <p>Nothing you saved is lost. Reloading usually fixes it.</p>
        <button className="button" onClick={() => location.reload()}>Reload</button>
      </main>
    )
  }
}

function App() {
  const data = useFreshSite()
  const problem = loadError.use()
  const [signingIn, setSigningIn] = useState(false)
  const [path] = useLocation()
  useEffect(() => void window.scrollTo(0, 0), [path])

  const tab = (href: string, text: string) => (
    <Link href={href} className={path === href ? 'on' : ''} aria-current={path === href ? 'page' : undefined}>
      {text}
    </Link>
  )
  return (
    <>
      <header className="top">
        <Link href="/" className="name">Ramen Radar</Link>
        <nav aria-label="Main">
          {tab('/', 'Ranking')}
          {tab('/visits', 'Visits')}
          {tab('/map', 'Map')}
          {data?.me && tab('/add', 'Add a place')}
        </nav>
        <Account onSignIn={() => setSigningIn(true)} />
      </header>
      {problem && data && <p className="stale" role="status">{problem} This is what was saved last time.</p>}
      {path === '/privacy' ? (
        <Privacy />
      ) : !data ? (
        <main className="page narrow loading">{problem ? <><p>{problem}</p><button className="button" onClick={reload}>Try again</button></> : <p>Loading the bowls…</p>}</main>
      ) : (
        <Suspense fallback={<main className="page narrow loading"><p>Loading the map…</p></main>}>
          <Switch>
            <Route path="/"><Home site={data} /></Route>
            <Route path="/visits"><Visits site={data} /></Route>
            <Route path="/map"><MapPage site={data} /></Route>
            {data.me && <Route path="/add"><PlaceForm /></Route>}
            {data.me && <Route path="/people"><People me={data.me} /></Route>}
            {data.me && <Route path="/activity"><Activity /></Route>}
            {data.me && <Route path="/assistants"><Assistants /></Route>}
            <Route path="/place/:id/*?">
              {(params) => {
                const place = data.places.find((p) => p.id === params.id)
                const [what, visitId] = (params['*'] ?? '').split('/')
                if (!place) return <NotFound />
                if (!what) return <PlacePage place={place} site={data} />
                if (!data.me) return <NotFound />
                if (what === 'edit') return <PlaceForm key={place.id} place={place} />
                const visit = place.visits.find((v) => v.id === visitId)
                if (what === 'visit' && (visit || !visitId)) return <VisitForm key={visitId ?? 'new'} place={place} visit={visit} site={data} />
                return <NotFound />
              }}
            </Route>
            <Route>{['/add', '/people', '/activity', '/assistants'].includes(path) ? <NeedsSignIn onSignIn={() => setSigningIn(true)} /> : <NotFound />}</Route>
          </Switch>
        </Suspense>
      )}
      <footer className="foot">
        <Link href="/privacy">Privacy</Link>
      </footer>
      {signingIn && <SignIn onClose={() => setSigningIn(false)} />}
      <Toast />
    </>
  )
}

function NeedsSignIn({ onSignIn }: { onSignIn: () => void }) {
  useTitle('Sign in')
  return (
    <main className="page narrow">
      <h1>Sign in to see this page</h1>
      <p>Anyone can read the reviews. Adding and changing things is for people an owner has added.</p>
      <button className="button" onClick={onSignIn}>Sign in</button>
    </main>
  )
}

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <Guard>
      <App />
    </Guard>
  </StrictMode>,
)
