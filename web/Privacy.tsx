import { useTitle } from './ui'

/** Linked from Google's sign-in screen. Keep it true to what the code does. */
export function Privacy() {
  useTitle('Privacy')
  return (
    <main className="page narrow privacy">
      <h1>Privacy</h1>
      <p>
        Ramen Radar is a small site where a group of friends rate the ramen places they visit. Anyone can read it. Only
        people an owner has added can sign in and change things.
      </p>

      <h2>Reading the site</h2>
      <p>
        Reading needs no account and sets no cookies. There are no ads and no analytics. The site runs on Cloudflare,
        which sees each visitor’s IP address in order to deliver the pages and to slow down floods of requests. The map
        loads its pictures from OpenStreetMap, so your browser asks their servers for them.
      </p>

      <h2>Signing in</h2>
      <p>
        Sign-in goes through Google. Google tells the site your name, email address, profile picture and Google account
        number. If an owner added your address, the site keeps it with your account number, the link to your picture and
        when you last signed in. Your name on the site is the one the owner gave you. If your address wasn’t added,
        nothing is kept.
      </p>
      <p>
        Signing in sets one cookie, which keeps you signed in for up to 180 days. Scripts on the page can’t read it. The
        Google button comes from Google, and{' '}
        <a href="https://policies.google.com/privacy" rel="noreferrer">Google’s privacy policy</a> covers it.
      </p>

      <h2>What you add</h2>
      <p>
        Places, visits, scores, notes and photos are public, under your name on the site. They are kept in a Cloudflare
        D1 database, and photos in Cloudflare R2 storage. Photos added on the site are shrunk in your browser first, which
        also drops hidden details such as where the photo was taken.
      </p>
      <p>
        People who can sign in see each other’s email addresses and a list of who changed what. Once a week a copy of
        the data, without sign-in details, is saved next to the photos. The last 26 copies are kept.
      </p>

      <h2>Assistants</h2>
      <p>
        If you connect an assistant such as Claude, it gets a key that lets it make changes as you. You can disconnect it
        on the Assistants page at any time.
      </p>

      <h2>Nothing else</h2>
      <p>No tracking, no advertising, and nothing is sold or given to anyone.</p>

      <h2>Removing your data</h2>
      <p>
        An owner can remove you, which ends your sign-ins and disconnects your assistants. Your reviews stay under your
        name unless you ask for them to go too. For questions or to have your data removed, use the{' '}
        <a href="https://eyalhl.com/#contact">contact page</a>.
      </p>

      <p className="updated">Last changed on 15 December 2026.</p>
    </main>
  )
}
