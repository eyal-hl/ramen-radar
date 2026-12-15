import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { CATEGORIES, overall, perCategory, type Scores } from '../shared/score'
import type { Dish, Place, Site, Visit } from '../shared/types'
import { Bowl } from './Bowl'
import { ask, oneDecimal, reload, remember, remembered, remove, say, todayHere } from './data'
import { Field, PhotoPicker, usePersonMark, useSaving, useTitle } from './ui'
import { uploadAll } from './upload'

interface Draft {
  date: string
  notes: string
  dishes: Dish[]
  reviews: { person: string; notes: string; scores: Scores }[]
}

const filled = (r: Draft['reviews'][number]) => Object.keys(r.scores).length > 0 || r.notes.trim() !== ''

/** Ten steps to tap. Tapping the chosen one again clears it. */
function Scale({ label, value, onChange }: { label: string; value?: number; onChange: (v?: number) => void }) {
  return (
    <fieldset className="scale">
      <legend>{label}</legend>
      <div>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button
            type="button"
            key={n}
            className={value === undefined || n > value ? '' : n === value ? 'full last' : 'full'}
            aria-pressed={n === value}
            aria-label={`${label} ${n}`}
            onClick={() => onChange(n === value ? undefined : n)}
          >
            {n}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function VisitForm({ place, visit, site }: { place: Place; visit?: Visit; site: Site }) {
  useTitle(visit ? `Visit to ${place.name}` : `Log a visit to ${place.name}`)
  const [, go] = useLocation()
  const mark = usePersonMark()
  const me = site.me!
  const draftKey = `ramen.draft.${place.id}`
  const [saved] = useState(() => (visit ? null : remembered<Draft>(draftKey)))
  const [draft, setDraft] = useState<Draft>(
    () =>
      saved ?? {
        date: visit?.date ?? todayHere(),
        notes: visit?.notes ?? '',
        dishes: visit?.dishes ?? [],
        reviews: visit?.reviews.map((r) => ({ person: r.personId, notes: r.notes ?? '', scores: r.scores })) ?? [],
      },
  )
  const [files, setFiles] = useState<File[]>([])
  const [who, setWho] = useState(draft.reviews.some((r) => r.person === me.id) || !draft.reviews.length ? me.id : draft.reviews[0].person)
  const [progress, setProgress] = useState('')
  const { busy, run, problem } = useSaving()
  const change = (part: Partial<Draft>) => setDraft((d) => ({ ...d, ...part }))

  // Written at the table, on a phone: survives closing the page. Photos can't be kept this way.
  useEffect(() => {
    if (visit) return
    remember(draftKey, draft.notes || draft.dishes.length || draft.reviews.some(filled) ? draft : null)
  }, [draft])

  // Someone who was removed can still have a review here.
  const people = useMemo(() => {
    const gone = visit?.reviews.filter((r) => !site.people.some((p) => p.id === r.personId)) ?? []
    return [...site.people, ...gone.map((r) => ({ id: r.personId, name: r.person }))].sort((a, b) => Number(b.id === me.id) - Number(a.id === me.id))
  }, [site.people, visit, me.id])

  const review = draft.reviews.find((r) => r.person === who) ?? { person: who, notes: '', scores: {} }
  const setReview = (part: Partial<typeof review>) =>
    change({ reviews: [...draft.reviews.filter((r) => r.person !== who), { ...review, ...part }] })
  const score = (key: keyof Scores, value?: number) => {
    const { [key]: _, ...rest } = review.scores
    setReview({ scores: value === undefined ? rest : { ...rest, [key]: value } })
  }
  const total = overall(draft.reviews)

  async function save() {
    const reviews = draft.reviews.filter(filled)
    const dishes = draft.dishes
      .filter((d) => d.name.trim())
      .map((d) => ({ name: d.name, ...(d.notes?.trim() && { notes: d.notes }), ...(d.price !== undefined && { price: d.price }) }))
    const about = { date: draft.date, notes: draft.notes, dishes }
    let id = visit?.id
    if (id) {
      await ask('update_visit', { visit: id, ...about })
      for (const r of reviews) {
        const before = visit!.reviews.find((x) => x.personId === r.person)
        if (!before || (before.notes ?? '') !== r.notes || JSON.stringify(before.scores) !== JSON.stringify(r.scores))
          await ask('save_review', { visit: id, ...r })
      }
      for (const r of visit!.reviews) if (!reviews.some((x) => x.person === r.personId)) await ask('delete_review', { visit: id, person: r.personId })
    } else {
      id = (await ask<{ visit: string }>('add_visit', { place: place.id, ...about, reviews })).visit
      remember(draftKey, null)
    }
    const failed = await uploadAll(files, { visit: id }, setProgress)
    setProgress('')
    await reload()
    go(`/place/${place.id}`)
    if (failed.length) say(`The visit is saved, but ${failed.length === 1 ? 'a photo is' : `${failed.length} photos are`} missing: ${failed[0].why}`, { bad: true })
    else say('Visit saved.')
  }

  return (
    <main className="page form-page">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run(save)
        }}
      >
        <h1>{visit ? 'Edit the visit to' : 'Log a visit to'} <bdi>{place.name}</bdi></h1>
        {saved && (
          <p className="hint">
            Picked up where you left off.{' '}
            <button type="button" className="text" onClick={() => setDraft({ date: todayHere(), notes: '', dishes: [], reviews: [] })}>Start over</button>
          </p>
        )}

        <Field label="Date">
          <input type="date" required max={todayHere()} value={draft.date} onChange={(e) => change({ date: e.target.value })} />
        </Field>

        <section className="review">
          <h2>What did you think?</h2>
          <p className="hint">Tap a number. Leave out anything you didn’t have.</p>
          <div className="who-tabs">
            {people.map((p) => {
              const done = overall(draft.reviews.filter((r) => r.person === p.id))
              return (
                <button type="button" key={p.id} className={p.id === who ? 'on' : ''} aria-pressed={p.id === who} onClick={() => setWho(p.id)}>
                  <i className={mark(p.id)} /><bdi>{p.name}</bdi>{done !== null && <b>{oneDecimal(done)}</b>}
                </button>
              )
            })}
          </div>
          {CATEGORIES.map(({ key, label }) => (
            <Scale key={`${who}${key}`} label={label} value={review.scores[key]} onChange={(v) => score(key, v)} />
          ))}
          <Field label="In a few words">
            <textarea dir="auto" rows={3} value={review.notes} onChange={(e) => setReview({ notes: e.target.value })} />
          </Field>
        </section>

        <section>
          <h2>Photos</h2>
          {visit && visit.photos.length > 0 && <p className="hint">{visit.photos.length} already saved. Open one on the place’s page to change or delete it.</p>}
          <PhotoPicker files={files} onChange={setFiles} />
        </section>

        <section>
          <h2>What you ate</h2>
          {draft.dishes.map((d, i) => {
            const edit = (part: Partial<Dish>) => change({ dishes: draft.dishes.map((x, k) => (k === i ? { ...x, ...part } : x)) })
            return (
              <div className="dish" key={i}>
                <input dir="auto" aria-label={`Dish ${i + 1}`} placeholder="Dish" value={d.name} autoFocus={!d.name} onChange={(e) => edit({ name: e.target.value })} />
                <label className="price-input">
                  <span aria-hidden="true">₪</span>
                  <input
                    type="number" inputMode="decimal" min="0" step="any" aria-label={`Price of dish ${i + 1}, in shekels`} placeholder="Price"
                    value={d.price ?? ''}
                    onChange={(e) => edit({ price: e.target.value === '' || Number.isNaN(e.target.valueAsNumber) ? undefined : e.target.valueAsNumber })}
                  />
                </label>
                <input dir="auto" aria-label={`Notes on dish ${i + 1}`} placeholder="How it was" value={d.notes ?? ''} onChange={(e) => edit({ notes: e.target.value })} />
                <button type="button" className="text" aria-label={`Remove dish ${i + 1}`} onClick={() => change({ dishes: draft.dishes.filter((_, k) => k !== i) })}>Remove</button>
              </div>
            )
          })}
          <button type="button" className="button quiet" onClick={() => change({ dishes: [...draft.dishes, { name: '' }] })}>Add a dish</button>
        </section>

        <Field label="About the visit as a whole">
          <textarea dir="auto" rows={4} value={draft.notes} onChange={(e) => change({ notes: e.target.value })} />
        </Field>

        {problem}
        <div className="actions save-bar">
          <button className="button" disabled={busy}>{progress || (busy ? 'Saving…' : 'Save visit')}</button>
          <Link href={`/place/${place.id}`} className="button quiet">Cancel</Link>
          {visit && (
            <button
              type="button"
              className="button quiet danger"
              onClick={async () => {
                go(`/place/${place.id}`)
                await remove('visit', visit.id, 'Visit deleted.')
              }}
            >
              Delete visit
            </button>
          )}
        </div>
      </form>
      <div className="form-bowl" aria-hidden="true">
        <Bowl scores={perCategory(draft.reviews)} />
        <span className="score">{total === null ? '' : oneDecimal(total)}</span>
      </div>
    </main>
  )
}
