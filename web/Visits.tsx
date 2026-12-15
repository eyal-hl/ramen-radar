import { Link } from 'wouter'
import type { Place, Site, Visit } from '../shared/types'
import { perCategory } from '../shared/score'
import { Bowl } from './Bowl'
import { oneDecimal, shekels, showDate } from './data'
import { PersonScore, Photos, useTitle } from './ui'

const HEBREW = /[\u0590-\u05ff]/

/** One visit: what was eaten, what everyone thought, and the photos. */
export function VisitStory({ visit: v, place, editable }: { visit: Visit; place: Place; editable: boolean }) {
  // A visit told in Hebrew runs from the right as a whole, names and scores included.
  const words = [v.notes, ...v.dishes.map((d) => d.name), ...v.reviews.map((r) => r.notes)].filter(Boolean).join(' ')
  const rtl = HEBREW.test(words || v.reviews.map((r) => r.person).join(''))
  return (
    <>
      <div className="story" dir={rtl ? 'rtl' : 'ltr'}>
        {v.notes && <p className="notes" dir="auto">{v.notes}</p>}
        {v.dishes.length > 0 && (
          <ul className="dishes">
            {v.dishes.map((d, i) => (
              <li key={i} dir="auto"><b>{d.name}</b>{d.price !== undefined && <> <bdi className="price">{shekels(d.price)}</bdi></>}{d.notes && <span>{d.notes}</span>}</li>
            ))}
          </ul>
        )}
        {v.reviews.map((r) => (
          <blockquote key={r.personId}>
            <PersonScore id={r.personId} name={r.person} score={r.score} />
            {r.notes && <p dir="auto">{r.notes}</p>}
          </blockquote>
        ))}
      </div>
      <Photos photos={v.photos} of={place.name} placeId={place.id} coverId={place.coverId} />
      {editable && <Link href={`/place/${place.id}/visit/${v.id}`} className="button quiet">Edit this visit</Link>}
    </>
  )
}

export function Visits({ site }: { site: Site }) {
  useTitle('Visits')
  const all = site.places.flatMap((place) => place.visits.map((visit) => ({ place, visit }))).sort((a, b) => b.visit.date.localeCompare(a.visit.date))
  return (
    <main className="page">
      <h1>Every visit</h1>
      {!all.length && <p>No visits yet. Open a place and log the first one.</p>}
      <ol className="diary">
        {all.map(({ place, visit }) => (
          <li key={visit.id}>
            <Link href={`/place/${place.id}`} className="diary-bowl" tabIndex={-1} aria-hidden="true">
              <Bowl scores={perCategory(visit.reviews)} />
            </Link>
            <article>
              <header>
                <h2 dir="auto"><Link href={`/place/${place.id}`}>{place.name}</Link></h2>
                {visit.score !== null && <span className="score">{oneDecimal(visit.score)}</span>}
              </header>
              <p className="when"><time dateTime={visit.date}>{showDate(visit.date)}</time>{place.city && `, ${place.city}`}</p>
              <VisitStory visit={visit} place={place} editable={!!site.me} />
            </article>
          </li>
        ))}
      </ol>
    </main>
  )
}
