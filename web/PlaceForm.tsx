import { Suspense, lazy, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { MEAL_RECOMMENDATION, RECOMMENDATION, type Found, type Meal, type Place } from '../shared/types'
import { ask, reload, say } from './data'
import { Field, useSaving, useTitle } from './ui'

const PinMap = lazy(() => import('./MapPage').then((m) => ({ default: m.PinMap })))

const TEXTS = [
  'name', 'alternateName', 'address', 'city', 'description', 'mapUrl', 'website', 'menuUrl', 'reservationsUrl', 'phone', 'hours',
] as const
const LISTS = ['styles', 'dietary', 'tags'] as const
type Fields = Record<(typeof TEXTS)[number] | (typeof LISTS)[number], string>

const toFields = (p?: Partial<Place>): Fields =>
  Object.fromEntries([
    ...TEXTS.map((k) => [k, p?.[k] ?? '']),
    ...LISTS.map((k) => [k, (p?.[k] ?? []).join(', ')]),
  ]) as Fields

export function PlaceForm({ place }: { place?: Place }) {
  useTitle(place ? `Edit ${place.name}` : 'Add a place')
  const [, go] = useLocation()
  const [f, setF] = useState(() => toFields(place))
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(place?.lat && place.lng ? { lat: place.lat, lng: place.lng } : null)
  const [price, setPrice] = useState(place?.price ?? null)
  const [recommendation, setRecommendation] = useState(place?.recommendation ?? null)
  const [meals, setMeals] = useState<Meal[]>(place?.meals ?? [])
  const [closed, setClosed] = useState(place?.closed ?? false)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found[] | null>(null)
  const [writing, setWriting] = useState(!!place) // the form itself is hidden until there is something to put in it
  const looking = useSaving()
  const saving = useSaving()

  const input = (key: keyof Fields, label: string, more: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string } = {}) => {
    const { hint, ...rest } = more
    return (
      <Field label={label} hint={hint}>
        <input dir="auto" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...rest} />
      </Field>
    )
  }

  const use = (hit: Found) => {
    setF({ ...f, name: hit.name || f.name, address: hit.address ?? f.address, city: hit.city ?? f.city, mapUrl: hit.mapUrl ?? f.mapUrl })
    if (hit.lat && hit.lng) setPin({ lat: hit.lat, lng: hit.lng })
    setFound(null)
    setWriting(true)
  }
  const look = () =>
    looking.run(async () => {
      const hits = await ask<Found[]>('find_place_details', { query })
      if (hits.length === 1) use(hits[0])
      else setFound(hits)
    })

  const save = () =>
    saving.run(async () => {
      const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
      const details = {
        ...Object.fromEntries(TEXTS.map((k) => [k, f[k]])),
        ...Object.fromEntries(LISTS.map((k) => [k, list(f[k])])),
        price, recommendation,
        meals: meals.filter((m) => m.name.trim()).map((m) => ({ ...m, notes: m.notes?.trim() || undefined })),
        lat: pin?.lat ?? null, lng: pin?.lng ?? null,
      }
      const { place: id } = place
        ? await ask('update_place', { place: place.id, ...details, closed })
        : await ask('add_place', details)
      await reload()
      go(`/place/${id}`)
      say(place ? 'Changes saved.' : `${f.name} added.`)
    })

  return (
    <main className="page narrow">
      <h1>{place ? <>Edit <bdi>{place.name}</bdi></> : 'Add a place'}</h1>

      {!place && (
        <form
          className="lookup"
          onSubmit={(e) => {
            e.preventDefault()
            void look()
          }}
        >
          <Field label="Google Maps link, or the name and city" hint="In Google Maps, press Share and copy the link.">
            <input dir="auto" required minLength={2} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
          </Field>
          <div className="actions">
            <button className="button" disabled={looking.busy}>{looking.busy ? 'Looking…' : 'Find it'}</button>
            {!writing && <button type="button" className="button quiet" onClick={() => { setF({ ...f, name: query.startsWith('http') ? '' : query }); setWriting(true) }}>Type it in myself</button>}
          </div>
          {looking.problem}
          {found && (
            found.length ? (
              <ul className="found">
                {found.map((hit, i) => (
                  <li key={i}><button type="button" onClick={() => use(hit)}><strong><bdi>{hit.name}</bdi></strong><span>{[hit.address, hit.city].filter(Boolean).join(', ') || 'No address'}</span></button></li>
                ))}
              </ul>
            ) : <p className="hint">The map doesn’t know that name. Paste its Google Maps link, or type it in yourself.</p>
          )}
        </form>
      )}

      {writing && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          {input('name', 'Name', { required: true, maxLength: 120 })}
          <div className="pair">
            {input('address', 'Street and number')}
            {input('city', 'City')}
          </div>
          <div className="field">
            <span>Where it is</span>
            <Suspense fallback={<div className="pin-map" />}><PinMap pin={pin} onMove={setPin} /></Suspense>
            <small>{pin ? 'Check the pin. Drag it, or tap the map to move it.' : 'We couldn’t tell the exact spot. Tap the map to put a pin.'}</small>
          </div>

          <div className="field">
            <span id="recommendation">How strongly was it recommended?</span>
            <div className="prices levels" role="group" aria-labelledby="recommendation">
              {RECOMMENDATION.map((text, i) => (
                <button type="button" key={text} className={recommendation === i ? `on pick-${i}` : `pick-${i}`} aria-pressed={recommendation === i} onClick={() => setRecommendation(recommendation === i ? null : i)}>{text}</button>
              ))}
            </div>
            <small className="hint">Places you haven’t tried yet are listed with the strongest first, and ones to avoid last.</small>
          </div>

          <div className="field">
            <span>What to order</span>
            {meals.map((m, i) => {
              const edit = (part: Partial<Meal>) => setMeals(meals.map((x, k) => (k === i ? { ...x, ...part } : x)))
              return (
                <div className="meal" key={i}>
                  <input className="meal-name" dir="auto" aria-label={`Meal ${i + 1}`} placeholder="Meal" value={m.name} autoFocus={!m.name} onChange={(e) => edit({ name: e.target.value })} />
                  <select className="meal-level" aria-label={`How strongly meal ${i + 1} is recommended`} value={m.recommendation} onChange={(e) => edit({ recommendation: Number(e.target.value) })}>
                    {MEAL_RECOMMENDATION.map((text, k) => <option key={text} value={k + 1}>{text}</option>).reverse()}
                  </select>
                  <label className="price-input meal-price">
                    <span aria-hidden="true">₪</span>
                    <input
                      type="number" inputMode="decimal" min="0" step="any" aria-label={`Price of meal ${i + 1}, in shekels`} placeholder="Price"
                      value={m.price ?? ''}
                      onChange={(e) => edit({ price: e.target.value === '' || Number.isNaN(e.target.valueAsNumber) ? undefined : e.target.valueAsNumber })}
                    />
                  </label>
                  <input className="meal-notes" dir="auto" aria-label={`Notes on meal ${i + 1}`} placeholder="Tip, like extra spicy" value={m.notes ?? ''} onChange={(e) => edit({ notes: e.target.value })} />
                  <button type="button" className="text meal-remove" aria-label={`Remove meal ${i + 1}`} onClick={() => setMeals(meals.filter((_, k) => k !== i))}>Remove</button>
                </div>
              )
            })}
            <div><button type="button" className="button quiet" onClick={() => setMeals([...meals, { name: '', recommendation: 2 }])}>Add a meal</button></div>
            <small className="hint">The place page lists them with the strongest recommendation first.</small>
          </div>

          <details className="more" open={!!place}>
            <summary>More details</summary>
            {input('alternateName', 'Name in another language')}
            <Field label="About the place"><textarea dir="auto" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
            <div className="field">
              <span>Price</span>
              <div className="prices">
                {[1, 2, 3, 4].map((n) => (
                  <button type="button" key={n} className={price === n ? 'on' : ''} aria-pressed={price === n} aria-label={`Price ${n} of 4`} onClick={() => setPrice(price === n ? null : n)}>{'₪'.repeat(n)}</button>
                ))}
              </div>
            </div>
            {input('styles', 'Kinds of ramen', { hint: 'Separate with commas, such as tonkotsu, shoyu.' })}
            {input('dietary', 'Diet', { hint: 'Such as vegetarian, vegan, kosher.' })}
            {input('tags', 'Tags')}
            {input('hours', 'Opening hours')}
            {input('phone', 'Phone', { type: 'tel' })}
            {input('website', 'Website', { type: 'url', placeholder: 'https://' })}
            {input('menuUrl', 'Menu link', { type: 'url', placeholder: 'https://' })}
            {input('reservationsUrl', 'Booking link', { type: 'url', placeholder: 'https://' })}
            {input('mapUrl', 'Google Maps link', { type: 'url' })}
            {place && <label className="check"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> It closed for good</label>}
          </details>

          {saving.problem}
          <div className="actions">
            <button className="button" disabled={saving.busy}>{saving.busy ? 'Saving…' : place ? 'Save changes' : 'Add place'}</button>
            <Link href={place ? `/place/${place.id}` : '/'} className="button quiet">Cancel</Link>
          </div>
        </form>
      )}
    </main>
  )
}
