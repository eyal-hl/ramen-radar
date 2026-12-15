import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import { CATEGORIES, mean, perCategory } from '../shared/score'
import { MEAL_RECOMMENDATION, RECOMMENDATION, type Place, type Site } from '../shared/types'
import { BOWL_KEY, Bowl } from './Bowl'
import { complain, count, mapsLink, oneDecimal, paidRange, reload, remove, say, shekels, showDate } from './data'
import { PersonScore, Photos, usePersonMark, useTitle } from './ui'
import { uploadAll } from './upload'
import { byPerson } from './Home'
import { VisitStory } from './Visits'

/** Every category as a line from 1 to 10, with a mark for each person: where they agree and where they don't. */
function Scores({ place }: { place: Place }) {
  const mark = usePersonMark()
  const reviews = place.visits.flatMap((v) => v.reviews)
  const people = byPerson(place).map((p) => ({ ...p, scores: perCategory(reviews.filter((r) => r.personId === p.id)) }))
  const rows = CATEGORIES.filter(({ key }) => place.scores[key] !== undefined)
  if (!rows.length) return null
  return (
    <section>
      <h2>Scores</h2>
      <p className="legend">{people.map((p) => <PersonScore key={p.id} id={p.id} name={p.name} score={p.score} />)}</p>
      <table className="scores">
        <thead className="unseen"><tr><th>Category</th><th>Each person</th><th>Average</th></tr></thead>
        <tbody>
          {rows.map(({ key, label }) => {
            const given = people.filter((p) => p.scores[key] !== undefined)
            const values = given.map((p) => p.scores[key]!)
            const at = (v: number) => `${((v - 1) / 9) * 100}%`
            return (
              <tr key={key}>
                <th scope="row">{label}</th>
                <td>
                  <span className="track">
                    <i className="span" style={{ left: at(Math.min(...values)), right: `calc(100% - ${at(Math.max(...values))})` }} />
                    {given.map((p, i) => {
                      // The same score twice: side by side instead of one hiding the other.
                      const twins = given.filter((o) => o.scores[key] === p.scores[key])
                      const shift = (twins.indexOf(p) - (twins.length - 1) / 2) * 15
                      return (
                        <span key={p.id} className="dot" style={{ left: `calc(${at(p.scores[key]!)} + ${shift}px)`, zIndex: i }} title={`${p.name}: ${oneDecimal(p.scores[key]!)}`}>
                          <i className={mark(p.id)} />
                          <span className="unseen">{p.name} {oneDecimal(p.scores[key]!)}. </span>
                        </span>
                      )
                    })}
                  </span>
                </td>
                <td>{oneDecimal(mean(values)!)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <details className="bowl-key">
        <summary>How to read the bowl</summary>
        <dl>{BOWL_KEY.map(([what, how]) => <div key={what}><dt>{what}</dt><dd>{how}</dd></div>)}</dl>
      </details>
    </section>
  )
}

export function PlacePage({ place: p, site }: { place: Place; site: Site }) {
  useTitle(p.name)
  const [, go] = useLocation()
  const [uploading, setUploading] = useState('')
  const maps = mapsLink(p)
  const ranked = site.places.filter((x) => x.rank !== null).length
  const address = [p.address, p.city].filter(Boolean).join(', ')
  const facts: [string, string][] = [
    ['Price', p.price ? '₪'.repeat(p.price) : ''],
    ['Recommended', p.recommendation ? RECOMMENDATION[p.recommendation - 1] : ''],
    ['What we paid', paidRange(p)],
    ['Open', p.hours ?? ''],
    ['Ramen', p.styles.join(', ')],
    ['Diet', p.dietary.join(', ')],
    ['Tags', p.tags.join(', ')],
  ]
  const shown = facts.filter(([, v]) => v)

  async function addPhotos(files: File[]) {
    const failed = await uploadAll(files, { place: p.id }, setUploading)
    setUploading('')
    await reload()
    if (failed.length) complain(new Error(failed[0].why))
    else say(files.length > 1 ? 'Photos added.' : 'Photo added.')
  }

  return (
    <main>
      <section className="hero place-hero">
        <div className="hero-words">
          <h1 dir="auto">{p.name}</h1>
          {p.alternateName && <p className="alternate" dir="auto">{p.alternateName}</p>}
          <p>
            {p.closed && 'Closed for good. '}
            {p.score === null
              ? p.visits.length ? 'Visited, but nobody scored it.' : 'We haven’t eaten here yet.'
              : `${oneDecimal(p.score)} out of 10. Number ${p.rank} of the ${count(ranked, 'place')} we’ve tried.`}
          </p>
          {address && <p>{address}</p>}
          <div className="actions">
            {site.me && <Link href={`/place/${p.id}/visit`} className="button">Log a visit</Link>}
            {maps && <a className={site.me ? 'button quiet' : 'button'} href={maps} target="_blank" rel="noreferrer">Open in Google Maps</a>}
            {p.reservationsUrl && <a className="button quiet" href={p.reservationsUrl} target="_blank" rel="noreferrer">Book a table</a>}
            {p.menuUrl && <a className="button quiet" href={p.menuUrl} target="_blank" rel="noreferrer">Menu</a>}
            {p.website && <a className="button quiet" href={p.website} target="_blank" rel="noreferrer">Website</a>}
            {p.phone && <a className="button quiet" href={`tel:${p.phone.replace(/[^+\d]/g, '')}`}>Call</a>}
          </div>
        </div>
        <Bowl scores={p.scores} className="hero-bowl" label />
      </section>

      <div className="page place">
        <div className="place-main">
          {p.meals.length > 0 && (
            <section>
              <h2>What to order</h2>
              <ol className="meals">
                {p.meals.map((m, i) => (
                  <li key={i}>
                    <span className={`pull pull-${m.recommendation}`}>{MEAL_RECOMMENDATION[m.recommendation - 1]}</span>
                    <b dir="auto">{m.name}</b>
                    {m.price !== undefined && <bdi className="price">{shekels(m.price)}</bdi>}
                    {m.notes && <span className="tip" dir="auto">{m.notes}</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}
          <Scores place={p} />
          {p.visits.length > 0 && (
            <section>
              <h2>{p.visits.length > 1 ? 'Visits' : 'The visit'}</h2>
              {p.visits.map((v) => (
                <article key={v.id} className="visit">
                  <header>
                    <h3><time dateTime={v.date}>{showDate(v.date)}</time></h3>
                    {p.visits.length > 1 && v.score !== null && <span className="score">{oneDecimal(v.score)}</span>}
                  </header>
                  <VisitStory visit={v} place={p} editable={!!site.me} />
                </article>
              ))}
            </section>
          )}
          {!p.visits.length && !p.photos.length && !p.description && <p>Nothing here yet besides the name.</p>}
        </div>

        <aside>
          {p.description && <p dir="auto">{p.description}</p>}
          {shown.length > 0 && <dl className="facts">{shown.map(([k, v]) => <div key={k}><dt>{k}</dt><dd dir="auto">{v}</dd></div>)}</dl>}
          <Photos photos={p.photos} of={p.name} placeId={p.id} coverId={p.coverId} />
          {site.me && (
            <div className="actions">
              <label className={uploading ? 'button quiet busy' : 'button quiet'}>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={!!uploading}
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])]
                    e.target.value = ''
                    if (files.length) void addPhotos(files)
                  }}
                />
                {uploading || 'Add photos of the place'}
              </label>
              <Link href={`/place/${p.id}/edit`} className="button quiet">Edit details</Link>
              <button
                className="button quiet danger"
                onClick={async () => {
                  if (await remove('place', p.id, `${p.name} deleted.`)) go('/')
                }}
              >
                Delete place
              </button>
            </div>
          )}
        </aside>
      </div>
    </main>
  )
}
