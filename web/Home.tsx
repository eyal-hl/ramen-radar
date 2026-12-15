import { useState } from 'react'
import { Link } from 'wouter'
import { overall } from '../shared/score'
import { byRecommendation, recommendationLabel, type Place, type Site } from '../shared/types'
import { Bowl } from './Bowl'
import { count, oneDecimal, photoUrl, showDate } from './data'
import { PersonScore, useTitle } from './ui'

/** What each person thinks of a place, over all their visits. */
export function byPerson(p: Place) {
  const reviews = p.visits.flatMap((v) => v.reviews)
  return [...Map.groupBy(reviews, (r) => r.personId)].map(([id, list]) => ({ id, name: list[0].person, score: overall(list) }))
}

export const matches = (p: Place, query: string) => {
  const text = [p.name, p.alternateName, p.address, p.city, p.description, ...p.styles, ...p.tags, ...p.dietary, ...p.meals.map((m) => m.name)].join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word))
}

const ORDERS = {
  best: { label: 'Best first', sort: (a: Place, b: Place) => (a.rank ?? 1e9) - (b.rank ?? 1e9) },
  recent: { label: 'Latest visit first', sort: (a: Place, b: Place) => b.visits[0].date.localeCompare(a.visits[0].date) },
  worst: { label: 'Worst first', sort: (a: Place, b: Place) => (b.rank ?? -1) - (a.rank ?? -1) },
}

export function Home({ site }: { site: Site }) {
  useTitle('Ramen Radar')
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState<keyof typeof ORDERS>('best')
  const best = site.places.find((p) => p.rank === 1)
  const found = site.places.filter((p) => matches(p, query))
  const visited = found.filter((p) => p.visits.length).sort(ORDERS[order].sort)
  // Open places first, then the most strongly recommended, then the newest added.
  const wishes = found
    .filter((p) => !p.visits.length)
    .sort((a, b) => Number(a.closed) - Number(b.closed) || byRecommendation(a, b))

  return (
    <main>
      <section className="hero">
        <div className="hero-words">
          {best ? (
            <>
              <h1>
                The best ramen we’ve found is at <Link href={`/place/${best.id}`}><bdi>{best.name}</bdi></Link>
              </h1>
              <p>
                {oneDecimal(best.score!)} out of 10, after {count(site.places.filter((p) => p.visits.length).length, 'place')} tried and{' '}
                {count(site.places.filter((p) => !p.visits.length).length, 'more', 'more')} to go.
              </p>
            </>
          ) : (
            <>
              <h1>No bowls yet</h1>
              <p>{site.places.length ? 'Pick a place below, eat there, and log the visit.' : 'Add the first place to try.'}</p>
            </>
          )}
        </div>
        <Bowl scores={best?.scores ?? {}} className="hero-bowl" />
      </section>

      <div className="page">
        <div className="tools">
          <input type="search" placeholder="Name, city or style" aria-label="Search places" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select aria-label="Order" value={order} onChange={(e) => setOrder(e.target.value as keyof typeof ORDERS)}>
            {Object.entries(ORDERS).map(([k, o]) => <option key={k} value={k}>{o.label}</option>)}
          </select>
        </div>

        {visited.length > 0 && (
          <section>
            <h2>Tried</h2>
            <ol className="ranking">
              {visited.map((p) => (
                <li key={p.id}>
                  <Link href={`/place/${p.id}`}>
                    <span className="rank">{p.rank ?? ''}</span>
                    <Bowl scores={p.scores} label />
                    <span className="who">
                      <strong><bdi>{p.name}</bdi></strong>
                      <span>{p.closed ? 'Closed for good' : p.city}, visited {showDate(p.visits[0].date)}</span>
                    </span>
                    <span className="people-scores">{byPerson(p).map((x) => <PersonScore key={x.id} {...x} />)}</span>
                    <span className="score">{p.score === null ? <small>No scores</small> : oneDecimal(p.score)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}

        {wishes.length > 0 && (
          <section>
            <h2>Still to try</h2>
            <ul className="wishes">
              {wishes.map((p) => (
                <li key={p.id}>
                  <Link href={`/place/${p.id}`}>
                    {p.coverId ? <img src={photoUrl(p.coverId)} alt="" loading="lazy" /> : <span className="no-photo"><Bowl scores={{}} /></span>}
                    <strong><bdi>{p.name}</bdi></strong>
                    <span>{p.closed ? 'Closed for good' : p.city}</span>
                    {!p.closed && p.recommendation !== null && <span className={`pull pull-${p.recommendation}`}>{recommendationLabel(p.recommendation)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!found.length && query && (
          <div className="nothing">
            <p>No place matches “{query}”.</p>
            <button className="button" onClick={() => setQuery('')}>Show all places</button>
          </div>
        )}
      </div>
    </main>
  )
}
