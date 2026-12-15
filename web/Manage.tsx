// The pages for people who are signed in: who can use the site, what changed, and connected assistants.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'wouter'
import type { Activity as Change, Me, Person, Role } from '../shared/types'
import { act, ask, complain, count, reload, request, say, showDate } from './data'
import { Dialog, Field, useSaving, useTitle } from './ui'

function useList<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const again = useCallback(() => load().then(setData, (e: Error) => setError(e.message)), [])
  useEffect(() => void again(), [again])
  return { data, again, waiting: !data && (error ? <p className="problem">{error}</p> : <p className="hint">Loading…</p>) }
}

// ---------- people ----------

function PersonForm({ person, me, onDone }: { person: Person | null; me: Me; onDone: () => void }) {
  const [name, setName] = useState(person?.name ?? '')
  const [email, setEmail] = useState(person?.email ?? '')
  const [role, setRole] = useState<Role>(person?.role ?? 'member')
  const { busy, run, problem } = useSaving()
  const self = person?.id === me.id

  const save = () =>
    run(async () => {
      if (person) await act('update_person', { person: person.id, name, ...(!self && { email: email.trim() || null, role }) })
      else await act('add_person', { name, email: email.trim() || null, role })
      say(person ? 'Changes saved.' : email ? `${name} can now sign in with ${email}.` : `${name} added.`)
      onDone()
    })
  return (
    <Dialog title={person ? `Edit ${person.name}` : 'Add a person'} onClose={onDone}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <h2>{person ? <>Edit <bdi>{person.name}</bdi></> : 'Add a person'}</h2>
        <Field label="Name" hint="Shown on their reviews.">
          <input dir="auto" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {!self && (
          <>
            <Field label="Google account" hint="They can sign in with this address. Leave it empty for someone you review for.">
              <input type="email" placeholder="name@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            {email && (
              <Field label="What they can do">
                <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                  <option value="member">Add and edit everything on the site</option>
                  <option value="owner">The same, and add or remove people</option>
                </select>
              </Field>
            )}
          </>
        )}
        {problem}
        <div className="actions">
          <button className="button" disabled={busy}>{busy ? 'Saving…' : person ? 'Save changes' : 'Add person'}</button>
          <button type="button" className="button quiet" onClick={onDone}>Cancel</button>
          {person && !self && (
            <button
              type="button"
              className="button quiet danger"
              onClick={() => {
                if (!confirm(`Remove ${person.name}? ${person.reviews ? 'Their reviews stay. ' : ''}They won’t be able to sign in.`)) return
                void run(async () => {
                  await act('remove_person', { person: person.id })
                  say(`${person.name} removed.`)
                  onDone()
                })
              }}
            >
              Remove
            </button>
          )}
        </div>
      </form>
    </Dialog>
  )
}

export function People({ me }: { me: Me }) {
  useTitle('People')
  const { data, again, waiting } = useList(() => ask<Person[]>('list_people'))
  const [editing, setEditing] = useState<Person | null | 'new'>(null)
  const owner = me.role === 'owner'
  return (
    <main className="page narrow">
      <div className="heading">
        <h1>People</h1>
        {owner && <button className="button" onClick={() => setEditing('new')}>Add a person</button>}
      </div>
      <p>{owner ? 'Anyone can read the site. Only the people here can change it.' : 'Anyone can read the site. An owner can add more people who can change it.'}</p>
      {waiting}
      <ul className="rows">
        {data?.map((p) => (
          <li key={p.id}>
            <div>
              <strong><bdi>{p.name}</bdi>{p.id === me.id && ' (you)'}</strong>
              <span>{p.email ?? 'Can’t sign in: no address yet'}</span>
              <span>
                {p.role === 'owner' ? 'Owner' : p.email ? 'Member' : 'Reviews only'}, {count(p.reviews, 'review')}
                {p.email && !p.signedInBefore && '. Hasn’t signed in yet'}
              </span>
            </div>
            {owner && <button className="button quiet" onClick={() => setEditing(p)}>Edit</button>}
          </li>
        ))}
      </ul>
      {owner && (
        <button
          className="button quiet"
          onClick={async () => {
            try {
              const blob = new Blob([JSON.stringify(await ask('export_data'), null, 2)], { type: 'application/json' })
              const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'ramen-radar.json' })
              a.click()
              URL.revokeObjectURL(a.href)
            } catch (e) {
              complain(e)
            }
          }}
        >
          Download all the data
        </button>
      )}
      {editing && (
        <PersonForm
          person={editing === 'new' ? null : editing}
          me={me}
          onDone={() => {
            setEditing(null)
            void again()
          }}
        />
      )}
    </main>
  )
}

// ---------- activity ----------

export function Activity() {
  useTitle('Activity')
  const { data, again, waiting } = useList(() => ask<Change[]>('list_activity', { limit: 100 }))
  const days = data && Map.groupBy(data, (c) => new Intl.DateTimeFormat('en-CA').format(new Date(c.at)))
  return (
    <main className="page narrow">
      <h1>Activity</h1>
      {waiting}
      {data?.length === 0 && <p>Nothing has changed yet.</p>}
      {days && [...days].map(([day, list]) => (
        <section key={day}>
          <h2>{showDate(day)}</h2>
          <ul className="rows">
            {list.map((c) => (
              <li key={c.id}>
                <div>
                  <span className="change">
                    <bdi><b>{c.person ?? 'The old site'}</b></bdi> {c.placeId && !c.canRestore ? <Link href={`/place/${c.placeId}`}>{c.did}</Link> : c.did}
                  </span>
                  <span>{new Date(c.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}{c.via === 'assistant' && ', through an assistant'}</span>
                </div>
                {c.canRestore && (
                  <button
                    className="button quiet"
                    onClick={async () => {
                      try {
                        await ask('restore', { type: c.targetType, id: c.targetId })
                        await Promise.all([reload(), again()])
                        say('Restored.')
                      } catch (e) {
                        complain(e)
                      }
                    }}
                  >
                    Restore
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}

// ---------- assistants ----------

interface Connection {
  id: string
  label: string
  at: string
}

export function Assistants() {
  useTitle('Assistants')
  const { data, again, waiting } = useList(() => request<{ connected: Connection[]; keys: Connection[] }>('GET', '/assistants'))
  const [label, setLabel] = useState('')
  const [key, setKey] = useState<string | null>(null)
  const { busy, run, problem } = useSaving()
  const address = `${location.origin}/mcp`
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => say('Copied.'), () => say('Copying didn’t work. Select the text instead.', { bad: true }))
  const cut = async (path: string, name: string) => {
    if (!confirm(`Disconnect ${name}?`)) return
    await request('DELETE', path).then(() => say(`${name} disconnected.`), complain)
    await again()
  }
  const list = (items: Connection[], path: string) => (
    <ul className="rows">
      {items.map((x) => (
        <li key={x.id}>
          <div><strong><bdi>{x.label}</bdi></strong><span>Since {showDate(x.at)}</span></div>
          <button className="button quiet" onClick={() => cut(`${path}/${x.id}`, x.label)}>Disconnect</button>
        </li>
      ))}
    </ul>
  )
  return (
    <main className="page narrow">
      <h1>Assistants</h1>
      <p>Claude, ChatGPT and others can do everything here that you can. Tell one “we went to Torii, the broth was an 8” and it logs the visit.</p>
      <div className="copy"><code>{address}</code><button className="button" onClick={() => copy(address)}>Copy address</button></div>
      <p>Add that address as a custom connector, also called a custom MCP server, in the assistant’s settings. It then asks you to sign in with Google.</p>

      {waiting}
      {!!data?.connected.length && <section><h2>Connected</h2>{list(data.connected, '/assistants')}</section>}

      <section>
        <h2>Keys</h2>
        <p>For programs that can’t open a sign-in page. A key can do everything you can, so treat it like a password.</p>
        {data && list(data.keys, '/keys')}
        {key && (
          <div className="new-key" role="status">
            <p>Copy this key now. It won’t be shown again. Send it as <code>Authorization: Bearer</code> and the key.</p>
            <div className="copy"><code>{key}</code><button className="button" onClick={() => copy(key)}>Copy key</button></div>
          </div>
        )}
        <form
          className="one-line"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              setKey((await request<{ token: string }>('POST', '/keys', { label })).token)
              setLabel('')
              await again()
            })
          }}
        >
          <Field label="What will use it"><input required maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
          <button className="button quiet" disabled={busy}>Make a key</button>
        </form>
        {problem}
      </section>
    </main>
  )
}
