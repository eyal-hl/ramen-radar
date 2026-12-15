// Reads the whole collection at once. It is small text, and the website filters and sorts it itself.
import { overall, perCategory, reviewScore, type Scores } from '../shared/score'
import type { Meal, Photo, Place, Visit } from '../shared/types'

type Row = Record<string, any>

export async function loadPlaces(db: D1Database): Promise<Place[]> {
  const [places, visits, reviews, photos] = await db.batch<Row>([
    db.prepare('SELECT * FROM places WHERE deleted_at IS NULL ORDER BY created_at DESC, name'),
    db.prepare('SELECT * FROM visits WHERE deleted_at IS NULL ORDER BY date DESC, created_at DESC'),
    db.prepare('SELECT r.*, p.name AS person FROM reviews r JOIN people p ON p.id = r.person_id ORDER BY p.created_at, p.name'),
    db.prepare('SELECT * FROM photos WHERE deleted_at IS NULL ORDER BY created_at, rowid'),
  ])
  const group = (rows: Row[], key: string) => Map.groupBy(rows, (r) => r[key] as string)
  const reviewsOf = group(reviews.results, 'visit_id')
  const visitsOf = group(visits.results, 'place_id')
  const photosOf = group(photos.results, 'place_id')

  const out = places.results.map((p): Place => {
    const allPhotos = (photosOf.get(p.id) ?? []).map((f): Photo => ({ id: f.id, caption: f.caption, visitId: f.visit_id }))
    const placeVisits = (visitsOf.get(p.id) ?? []).map((v): Visit => {
      const list = (reviewsOf.get(v.id) ?? []).map((r) => {
        const scores = JSON.parse(r.scores) as Scores
        return { personId: r.person_id, person: r.person, notes: r.notes, scores, score: reviewScore(scores) }
      })
      return {
        id: v.id, placeId: p.id, date: v.date, notes: v.notes, dishes: JSON.parse(v.dishes),
        photos: allPhotos.filter((f) => f.visitId === v.id), reviews: list, score: overall(list),
      }
    })
    const own = allPhotos.filter((f) => !f.visitId)
    const shown = [...own, ...placeVisits.flatMap((v) => v.photos)]
    const everyReview = placeVisits.flatMap((v) => v.reviews)
    return {
      id: p.id, name: p.name, alternateName: p.alternate_name, description: p.description,
      address: p.address, city: p.city, lat: p.lat, lng: p.lng, mapUrl: p.map_url,
      website: p.website, menuUrl: p.menu_url, reservationsUrl: p.reservations_url, phone: p.phone, hours: p.hours,
      price: p.price, recommendation: p.recommendation ?? null,
      meals: (JSON.parse(p.meals ?? '[]') as Meal[]).sort((a, b) => b.recommendation - a.recommendation),
      styles: JSON.parse(p.styles), dietary: JSON.parse(p.dietary), tags: JSON.parse(p.tags),
      closed: !!p.closed, addedOn: p.created_at.slice(0, 10),
      coverId: shown.find((f) => f.id === p.cover_photo_id)?.id ?? shown[0]?.id ?? null,
      photos: own, visits: placeVisits, score: overall(everyReview), scores: perCategory(everyReview), rank: null,
    }
  })
  const ranked = out.filter((p) => p.score !== null).sort((a, b) => b.score! - a.score! || a.name.localeCompare(b.name))
  // Equal scores share a rank.
  ranked.forEach((p, i) => (p.rank = i && ranked[i - 1].score === p.score ? ranked[i - 1].rank : i + 1))
  return out
}
