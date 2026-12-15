// Everything that can be done in Ramen Radar, each thing written once. The website calls these through /api/do/<name> and
// assistants through MCP, so whatever one can do, so can the other.
import { z } from 'zod'
import { CATEGORIES, type Category, type Scores } from '../shared/score'
import { MEAL_RECOMMENDATION, byRecommendation, recommendationLabel, type Activity, type Person, type Place } from '../shared/types'
import { cutAccess } from './auth'
import { AppError, emailKey, isAppOwner, newId, now, today, type Ctx, type User } from './core'
import { findPlace, sameCity } from './lookup'
import { downloadPhoto, storePhoto } from './photos'
import { loadPlaces } from './site'

export interface Action {
  name: string
  title: string
  /** Written for assistants: what it does and when to use it. */
  description: string
  who: 'anyone' | 'member' | 'owner'
  kind: 'read' | 'change' | 'delete'
  input: z.ZodObject
  run: (ctx: Ctx, args: any) => Promise<unknown>
}

/** Ties each action's `run` arguments to its own input. */
function action<S extends z.ZodObject>(
  a: Omit<Action, 'input' | 'run'> & { input: S; run: (ctx: Ctx, args: z.infer<S>) => Promise<unknown> },
): Action {
  return a as unknown as Action
}

export async function runAction(ctx: Ctx, name: string, args: unknown): Promise<unknown> {
  const a = actions.find((x) => x.name === name)
  if (!a) throw new AppError('There is no such action.', 404)
  if (a.who !== 'anyone' && !ctx.user) throw new AppError('Sign in first.', 401)
  if (a.who === 'owner' && ctx.user!.role !== 'owner') throw new AppError('Only an owner can do that.', 403)
  return a.run(ctx, a.input.parse(args))
}

// ---------- helpers ----------

const me = (ctx: Ctx): User => ctx.user!

/** Finds one thing by id or by the words a person would use. */
function pick<T>(items: T[], query: string, labels: (item: T) => (string | null)[], what: string): T {
  const q = query.trim().toLowerCase()
  const name = (item: T) => labels(item)[1] ?? labels(item)[0]
  const where = (test: (label: string) => boolean) => items.filter((i) => labels(i).some((l) => l && test(l.toLowerCase())))
  for (const found of [where((l) => l === q), where((l) => l.includes(q))]) {
    if (found.length === 1) return found[0]
    if (found.length > 1) throw new AppError(`"${query}" matches several: ${found.map(name).join(', ')}. Say which one.`)
  }
  throw new AppError(`There is no ${what} called "${query}".`, 404)
}

async function placeRow(ctx: Ctx, query: string) {
  const { results } = await ctx.db
    .prepare('SELECT id, name, alternate_name FROM places WHERE deleted_at IS NULL')
    .all<{ id: string; name: string; alternate_name: string | null }>()
  return pick(results, query, (p) => [p.id, p.name, p.alternate_name], 'place')
}

interface VisitRow {
  id: string
  place_id: string
  date: string
  place: string
}
async function visitRow(ctx: Ctx, id: string): Promise<VisitRow> {
  const row = await ctx.db
    .prepare(
      `SELECT v.id, v.place_id, v.date, p.name AS place FROM visits v JOIN places p ON p.id = v.place_id
       WHERE v.id = ? AND v.deleted_at IS NULL AND p.deleted_at IS NULL`,
    )
    .bind(id)
    .first<VisitRow>()
  if (!row) throw new AppError('That visit no longer exists.', 404)
  return row
}

interface PhotoRow {
  id: string
  place_id: string
  place: string
}
async function photoRow(ctx: Ctx, id: string): Promise<PhotoRow> {
  const row = await ctx.db
    .prepare('SELECT f.id, f.place_id, p.name AS place FROM photos f JOIN places p ON p.id = f.place_id WHERE f.id = ? AND f.deleted_at IS NULL')
    .bind(id)
    .first<PhotoRow>()
  if (!row) throw new AppError('That photo no longer exists.', 404)
  return row
}

/** Someone who was removed is only found by id, so that their old reviews can still be corrected. */
async function personRow(ctx: Ctx, query: string) {
  const { results } = await ctx.db
    .prepare('SELECT id, name, email, role FROM people WHERE removed_at IS NULL OR id = ?')
    .bind(query)
    .all<{ id: string; name: string; email: string | null; role: string }>()
  if (['me', 'myself'].includes(query.trim().toLowerCase())) return results.find((p) => p.id === me(ctx).id)!
  return pick(results, query, (p) => [p.id, p.name, p.email], 'person')
}

interface Target {
  type: 'place' | 'visit' | 'photo'
  id: string
  placeId: string
  deleted?: boolean
}
function note(ctx: Ctx, did: string, t?: Target): D1PreparedStatement {
  return ctx.db
    .prepare('INSERT INTO activity (at, person_id, via, did, target_type, target_id, place_id, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(now(), ctx.user?.id ?? null, ctx.via, did, t?.type ?? null, t?.id ?? null, t?.placeId ?? null, t?.deleted ? 1 : 0)
}

async function freeId(db: D1Database, name: string): Promise<string> {
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
  const base = slug || `place-${newId().slice(0, 6)}` // a name in Hebrew only
  const { results } = await db.prepare('SELECT id FROM places').all<{ id: string }>()
  const taken = new Set(results.map((r) => r.id))
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

/** "a = ?, b = ?" for only the fields that were given. */
function changes(values: Record<string, unknown>) {
  const given = Object.entries(values).filter(([, v]) => v !== undefined)
  if (!given.length) throw new AppError('Nothing to change.')
  return { sql: given.map(([k]) => `${k} = ?`).join(', '), values: given.map(([, v]) => v) }
}

// ---------- inputs ----------

const text = (max: number) =>
  z.string().trim().max(max).transform((s) => s || null).nullish()
const link = z
  .union([z.literal('').transform(() => null), z.url({ protocol: /^https?$/ })], { error: 'Use a full link that starts with https://' })
  .nullish()
const list = z.array(z.string().trim().min(1).max(40)).max(20).optional()

const placeDetails = {
  alternateName: text(120).describe('The name in another language, such as Hebrew.'),
  description: text(2000),
  address: text(200).describe('Street and number.'),
  city: text(80),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
  mapUrl: link.describe('Google Maps link.'),
  website: link,
  menuUrl: link,
  reservationsUrl: link,
  phone: text(40),
  hours: text(300).describe('Opening hours, as a short note.'),
  price: z.number().int().min(1).max(4).nullish().describe('1 is cheap, 4 is expensive.'),
  recommendation: z
    .number()
    .int()
    .min(0)
    .max(4)
    .nullish()
    .describe('How strongly it was recommended: 0 avoid, 1 heard of it, 2 recommended, 3 highly recommended, 4 must go. Orders the places still to try; null when nobody said.'),
  meals: z
    .array(
      z.object({
        name: z.string().trim().min(1, 'Give the meal a name.').max(120),
        recommendation: z
          .number()
          .int()
          .min(1)
          .max(4)
          .default(2)
          .describe('1 worth a try, 2 recommended, 3 highly recommended, 4 must order.'),
        notes: z.string().trim().max(300).optional().describe('Such as "ask for extra spicy".'),
        price: z.number().min(0).max(5000).transform((n) => Math.round(n * 100) / 100).optional().describe('In shekels (₪).'),
      }),
    )
    .max(30)
    .optional()
    .describe('Meals worth ordering here, each with how strongly it is recommended. Replaces the list, so send every meal.'),
  styles: list.describe('Ramen styles, such as tonkotsu or shoyu. Replaces the list.'),
  dietary: list.describe('Such as vegetarian, vegan, kosher. Replaces the list.'),
  tags: list.describe('Anything else worth searching by. Replaces the list.'),
}
type Details = { [K in keyof typeof placeDetails]?: unknown } & { name?: string; closed?: boolean; city?: string | null }

const placeColumns = (a: Details) => ({
  name: a.name,
  alternate_name: a.alternateName,
  description: a.description,
  address: a.address,
  city: a.city === undefined ? undefined : sameCity(a.city),
  lat: a.lat,
  lng: a.lng,
  map_url: a.mapUrl,
  website: a.website,
  menu_url: a.menuUrl,
  reservations_url: a.reservationsUrl,
  phone: a.phone,
  hours: a.hours,
  price: a.price,
  recommendation: a.recommendation,
  meals: a.meals && JSON.stringify(a.meals),
  styles: a.styles && JSON.stringify(a.styles),
  dietary: a.dietary && JSON.stringify(a.dietary),
  tags: a.tags && JSON.stringify(a.tags),
  closed: a.closed === undefined ? undefined : Number(a.closed),
})

const name = z.string().trim().min(1, 'Give it a name.').max(120)
const personName = z.string().trim().min(1, 'Give the person a name.').max(60)
const email = z.email({ error: 'That email address does not look right.' }).nullish()
const placeArg = z.string().min(1).describe('The place: its name or id.')
const visitArg = z.string().min(1).describe('The id of the visit, from get_place.')
const photoArg = z.string().min(1).describe('The id of the photo, from get_place.')
const personArg = z.string().min(1).describe('Name, email, or "me".')
const date = z.iso
  .date({ error: 'Use a date like 2026-12-31.' })
  .refine((d) => d <= today(), 'A visit can’t be in the future.')
const dishes = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(120),
      notes: z.string().trim().max(500).optional(),
      price: z
        .number({ error: 'A price is a number of shekels, like 62.' })
        .min(0, 'A price can’t be below zero.')
        .max(5000, 'That price looks too high. Use shekels, like 62.')
        .transform((n) => Math.round(n * 100) / 100)
        .optional()
        .describe('What it cost, in shekels (₪). Leave it out if nobody said.'),
    }),
  )
  .max(30)
  .describe('What was eaten. Give each dish its own price when it is known, e.g. two ramens at 58 and 64.')
const score = z.number().int().min(1).max(10).nullish()
const scores = z
  .object(Object.fromEntries(CATEGORIES.map(({ key }) => [key, score])) as Record<Category, typeof score>)
  .describe('Whole numbers from 1 to 10. Leave out whatever the person did not mention. Never guess a score.')
const review = { person: personArg.default('me'), scores: scores.default({}), notes: text(4000) }
type ReviewInput = { person: string; scores: z.infer<typeof scores>; notes?: string | null }

async function putReview(ctx: Ctx, visitId: string, r: ReviewInput) {
  const person = await personRow(ctx, r.person)
  const given = Object.fromEntries(Object.entries(r.scores).filter(([, v]) => typeof v === 'number')) as Scores
  if (!Object.keys(given).length && !r.notes)
    throw new AppError(`The review by ${person.name} is empty. Add a score or a few words.`)
  return {
    person,
    save: ctx.db
      .prepare(
        `INSERT INTO reviews (id, visit_id, person_id, notes, scores, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT (visit_id, person_id) DO UPDATE SET notes = ?4, scores = ?5, updated_at = ?6`,
      )
      .bind(newId(), visitId, person.id, r.notes ?? null, JSON.stringify(given), now()),
  }
}

async function keepAnOwner(ctx: Ctx, without: string) {
  const row = await ctx.db
    .prepare(`SELECT COUNT(*) AS n FROM people WHERE role = 'owner' AND email IS NOT NULL AND removed_at IS NULL AND id <> ?`)
    .bind(without)
    .first<{ n: number }>()
  if (!row!.n) throw new AppError('There has to be at least one owner. Make someone else an owner first.')
}

async function emailFree(ctx: Ctx, address: string | null | undefined, exceptId: string) {
  if (!address) return
  const taken = await ctx.db
    .prepare('SELECT name FROM people WHERE email_key = ? AND id <> ?')
    .bind(emailKey(address), exceptId)
    .first<{ name: string }>()
  if (taken) throw new AppError(`${address} already belongs to ${taken.name}.`, 409)
}

const summary = (p: Place) => ({
  id: p.id,
  name: p.name,
  city: p.city,
  address: p.address,
  rank: p.rank,
  score: p.score === null ? null : Number(p.score.toFixed(1)),
  visits: p.visits.length,
  last_visit: p.visits[0]?.date ?? null,
  recommendation: recommendationLabel(p.recommendation),
  what_to_order: p.meals.map((m) => `${m.name} (${MEAL_RECOMMENDATION[m.recommendation - 1].toLowerCase()})`),
  styles: p.styles,
  tags: p.tags,
  closed: p.closed,
})

// ---------- actions ----------

export const actions: Action[] = [
  action({
    name: 'list_places',
    title: 'List places',
    description:
      'Every ramen place with its rank, score and number of visits. Places without visits are the wish list, ' +
      'listed after the ranked ones with the most strongly recommended first, the same order the website shows.',
    who: 'anyone',
    kind: 'read',
    input: z.object({
      search: z.string().optional().describe('Only places with this text in the name, address, city, styles, tags or description.'),
      visited: z.boolean().optional().describe('True for places already visited, false for the wish list.'),
    }),
    run: async (ctx, a) => {
      const q = a.search?.trim().toLowerCase()
      const words = (p: Place) =>
        [p.name, p.alternateName, p.address, p.city, p.description, ...p.styles, ...p.tags, ...p.dietary, ...p.meals.map((m) => m.name)]
          .join(' ')
          .toLowerCase()
      return (await loadPlaces(ctx.db))
        .filter((p) => a.visited === undefined || p.visits.length > 0 === a.visited)
        .filter((p) => !q || words(p).includes(q))
        .sort(
          (x, y) =>
            (x.rank ?? 1e9) - (y.rank ?? 1e9) ||
            Number(x.closed) - Number(y.closed) ||
            byRecommendation(x, y),
        )
        .map(summary)
    },
  }),
  action({
    name: 'get_place',
    title: 'Get a place',
    description:
      'Everything about one place: details, photos, and every visit with its dishes, reviews and scores. Gives the ids other actions need.',
    who: 'anyone',
    kind: 'read',
    input: z.object({ place: placeArg }),
    run: async (ctx, a) => {
      const { id } = await placeRow(ctx, a.place)
      return (await loadPlaces(ctx.db)).find((p) => p.id === id)
    },
  }),
  action({
    name: 'find_place_details',
    title: 'Look up a place on the map',
    description:
      'Gets the name, address and coordinates of a place from a Google Maps link or its name. Use it before add_place. Saves nothing.',
    who: 'member',
    kind: 'read',
    input: z.object({
      query: z.string().trim().min(2, 'Type a name or paste a link.').max(2000).describe('A Google Maps link, or a name with the city.'),
    }),
    run: (_, a) => findPlace(a.query),
  }),
  action({
    name: 'add_place',
    title: 'Add a place',
    description: 'Adds a ramen place. Only the name is required. Check list_places first so nothing is added twice.',
    who: 'member',
    kind: 'change',
    input: z.object({ name, ...placeDetails }),
    run: async (ctx, a) => {
      // Two branches of one chain are fine, as long as the address tells them apart.
      const { results } = await ctx.db
        .prepare('SELECT address FROM places WHERE deleted_at IS NULL AND lower(name) = lower(?)')
        .bind(a.name)
        .all<{ address: string | null }>()
      // Only the house number counts: "Katzenelson St 62" and "Katzenelson Street 62" are one place.
      const number = (address?: string | null) => address?.match(/\d+/)?.[0]
      if (results.some((r) => !number(r.address) || !number(a.address) || number(r.address) === number(a.address)))
        throw new AppError(`${a.name} is already on the list.`, 409)
      const id = await freeId(ctx.db, a.name)
      const given = Object.entries(placeColumns(a)).filter(([, v]) => v !== undefined)
      await ctx.db.batch([
        ctx.db
          .prepare(
            `INSERT INTO places (id, created_by, created_at, updated_at, ${given.map(([k]) => k).join(', ')})
             VALUES (?, ?, ?, ?, ${given.map(() => '?').join(', ')})`,
          )
          .bind(id, me(ctx).id, now(), now(), ...given.map(([, v]) => v)),
        note(ctx, `added ${a.name}`, { type: 'place', id, placeId: id }),
      ])
      return { place: id }
    },
  }),
  action({
    name: 'update_place',
    title: 'Edit a place',
    description: 'Changes the details of a place. Only what you give changes; null clears a field.',
    who: 'member',
    kind: 'change',
    input: z.object({
      place: placeArg,
      name: name.optional(),
      ...placeDetails,
      closed: z.boolean().optional().describe('True when the place has shut down for good.'),
      coverPhoto: photoArg.nullish().describe('The photo to show for this place.'),
    }),
    run: async (ctx, a) => {
      const { id, name: old } = await placeRow(ctx, a.place)
      if (a.coverPhoto && (await photoRow(ctx, a.coverPhoto)).place_id !== id)
        throw new AppError('That photo belongs to another place.')
      const set = changes({ ...placeColumns(a), cover_photo_id: a.coverPhoto })
      await ctx.db.batch([
        ctx.db.prepare(`UPDATE places SET ${set.sql}, updated_at = ? WHERE id = ?`).bind(...set.values, now(), id),
        note(ctx, `edited ${a.name ?? old}`, { type: 'place', id, placeId: id }),
      ])
      return { place: id }
    },
  }),
  action({
    name: 'delete_place',
    title: 'Delete a place',
    description: 'Takes a place off the site with its visits, reviews and photos. It can be brought back with restore.',
    who: 'member',
    kind: 'delete',
    input: z.object({ place: placeArg }),
    run: async (ctx, a) => {
      const p = await placeRow(ctx, a.place)
      await ctx.db.batch([
        ctx.db.prepare('UPDATE places SET deleted_at = ? WHERE id = ?').bind(now(), p.id),
        note(ctx, `deleted ${p.name}`, { type: 'place', id: p.id, placeId: p.id, deleted: true }),
      ])
      return { deleted: 'place', id: p.id }
    },
  }),

  action({
    name: 'add_visit',
    title: 'Log a visit',
    description: 'Records going to a place: the date, what was eaten, and what each person thought.',
    who: 'member',
    kind: 'change',
    input: z.object({
      place: placeArg,
      date: date.optional().describe('Leave out for today.'),
      notes: text(4000).describe('About the visit as a whole. What one person thought goes in their review.'),
      dishes: dishes.default([]),
      reviews: z.array(z.object(review)).max(20).default([]),
    }),
    run: async (ctx, a) => {
      const p = await placeRow(ctx, a.place)
      const id = newId()
      const reviews = []
      for (const r of a.reviews) reviews.push(await putReview(ctx, id, r))
      if (new Set(reviews.map((r) => r.person.id)).size < reviews.length)
        throw new AppError('Each person can have one review per visit.')
      await ctx.db.batch([
        ctx.db
          .prepare(
            'INSERT INTO visits (id, place_id, date, notes, dishes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(id, p.id, a.date ?? today(), a.notes ?? null, JSON.stringify(a.dishes), me(ctx).id, now(), now()),
        ...reviews.map((r) => r.save),
        note(ctx, `logged a visit to ${p.name}`, { type: 'visit', id, placeId: p.id }),
      ])
      return { visit: id, place: p.id }
    },
  }),
  action({
    name: 'update_visit',
    title: 'Edit a visit',
    description: 'Changes the date, notes or dishes of a visit. Only what you give changes. Reviews are changed with save_review.',
    who: 'member',
    kind: 'change',
    input: z.object({ visit: visitArg, date: date.optional(), notes: text(4000), dishes: dishes.optional() }),
    run: async (ctx, a) => {
      const v = await visitRow(ctx, a.visit)
      const set = changes({ date: a.date, notes: a.notes, dishes: a.dishes && JSON.stringify(a.dishes) })
      await ctx.db.batch([
        ctx.db.prepare(`UPDATE visits SET ${set.sql}, updated_at = ? WHERE id = ?`).bind(...set.values, now(), v.id),
        note(ctx, `edited a visit to ${v.place}`, { type: 'visit', id: v.id, placeId: v.place_id }),
      ])
      return { visit: v.id, place: v.place_id }
    },
  }),
  action({
    name: 'delete_visit',
    title: 'Delete a visit',
    description: 'Deletes a visit with its reviews and photos. It can be brought back with restore.',
    who: 'member',
    kind: 'delete',
    input: z.object({ visit: visitArg }),
    run: async (ctx, a) => {
      const v = await visitRow(ctx, a.visit)
      await ctx.db.batch([
        ctx.db.prepare('UPDATE visits SET deleted_at = ? WHERE id = ?').bind(now(), v.id),
        note(ctx, `deleted the visit to ${v.place} on ${v.date}`, { type: 'visit', id: v.id, placeId: v.place_id, deleted: true }),
      ])
      return { deleted: 'visit', id: v.id }
    },
  }),
  action({
    name: 'save_review',
    title: 'Add or edit a review',
    description:
      "Saves one person's review of a visit. If they already have one it is replaced as a whole, so include the scores that stay.",
    who: 'member',
    kind: 'change',
    input: z.object({ visit: visitArg, ...review }),
    run: async (ctx, a) => {
      const v = await visitRow(ctx, a.visit)
      const { person, save } = await putReview(ctx, v.id, a)
      const whose = person.id === me(ctx).id ? '' : ` for ${person.name}`
      await ctx.db.batch([save, note(ctx, `reviewed ${v.place}${whose}`, { type: 'visit', id: v.id, placeId: v.place_id })])
      return { visit: v.id, place: v.place_id }
    },
  }),
  action({
    name: 'delete_review',
    title: 'Delete a review',
    description: "Deletes one person's review of a visit. This can't be undone.",
    who: 'member',
    kind: 'delete',
    input: z.object({ visit: visitArg, person: personArg }),
    run: async (ctx, a) => {
      const v = await visitRow(ctx, a.visit)
      const person = await personRow(ctx, a.person)
      const { meta } = await ctx.db
        .prepare('DELETE FROM reviews WHERE visit_id = ? AND person_id = ?')
        .bind(v.id, person.id)
        .run()
      if (!meta.changes) throw new AppError(`${person.name} has no review of that visit.`, 404)
      await note(ctx, `deleted ${person.name}'s review of ${v.place}`, { type: 'visit', id: v.id, placeId: v.place_id }).run()
      return { visit: v.id, place: v.place_id }
    },
  }),

  action({
    name: 'add_photo',
    title: 'Add a photo',
    description: 'Adds a photo to a place, or to one visit, from a link to an image file.',
    who: 'member',
    kind: 'change',
    input: z.object({
      place: placeArg.optional().describe('For a photo of the place itself.'),
      visit: visitArg.optional().describe('For a photo from one visit.'),
      url: z
        .url({ protocol: /^https$/, error: 'Use a link that starts with https://' })
        .describe('Direct link to a JPEG, PNG, WebP or AVIF file, up to 12 MB.'),
      caption: text(300),
      cover: z.boolean().optional().describe('True to show this photo for the place.'),
    }),
    run: async (ctx, a) => {
      const target = await photoTarget(ctx, a)
      return savePhoto(ctx, { ...target, bytes: await downloadPhoto(a.url), caption: a.caption ?? null, cover: a.cover })
    },
  }),
  action({
    name: 'update_photo',
    title: 'Edit a photo caption',
    description: 'Changes the caption of a photo. To choose the photo shown for a place, use update_place.',
    who: 'member',
    kind: 'change',
    input: z.object({ photo: photoArg, caption: text(300) }),
    run: async (ctx, a) => {
      const f = await photoRow(ctx, a.photo)
      await ctx.db.prepare('UPDATE photos SET caption = ? WHERE id = ?').bind(a.caption ?? null, f.id).run()
      return { photo: f.id, place: f.place_id }
    },
  }),
  action({
    name: 'delete_photo',
    title: 'Delete a photo',
    description: 'Takes a photo off the site. It can be brought back with restore.',
    who: 'member',
    kind: 'delete',
    input: z.object({ photo: photoArg }),
    run: async (ctx, a) => {
      const f = await photoRow(ctx, a.photo)
      await ctx.db.batch([
        ctx.db.prepare('UPDATE photos SET deleted_at = ? WHERE id = ?').bind(now(), f.id),
        note(ctx, `deleted a photo of ${f.place}`, { type: 'photo', id: f.id, placeId: f.place_id, deleted: true }),
      ])
      return { deleted: 'photo', id: f.id }
    },
  }),

  action({
    name: 'restore',
    title: 'Restore something deleted',
    description: 'Brings back a deleted place, visit or photo. list_activity shows what was deleted and its id.',
    who: 'member',
    kind: 'change',
    input: z.object({ type: z.enum(['place', 'visit', 'photo']), id: z.string().min(1) }),
    run: async (ctx, a) => {
      const table = `${a.type}s` // one of the three names above
      const { meta } = await ctx.db
        .prepare(`UPDATE ${table} SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL`)
        .bind(a.id)
        .run()
      if (!meta.changes) throw new AppError('That is not deleted, or never existed.', 404)
      const row = await ctx.db
        .prepare(
          a.type === 'place'
            ? 'SELECT id, name FROM places WHERE id = ?'
            : `SELECT p.id, p.name FROM ${table} x JOIN places p ON p.id = x.place_id WHERE x.id = ?`,
        )
        .bind(a.id)
        .first<{ id: string; name: string }>()
      const what = { place: row!.name, visit: `a visit to ${row!.name}`, photo: `a photo of ${row!.name}` }[a.type]
      await note(ctx, `restored ${what}`, { type: a.type, id: a.id, placeId: row!.id }).run()
      return { restored: a.type, id: a.id, place: row!.id }
    },
  }),
  action({
    name: 'list_activity',
    title: 'Recent changes',
    description: 'Who added, edited and deleted what, newest first.',
    who: 'member',
    kind: 'read',
    input: z.object({ limit: z.number().int().min(1).max(200).default(60) }),
    run: async (ctx, a): Promise<Activity[]> => {
      const { results } = await ctx.db
        .prepare(
          `SELECT a.*, pe.name AS person, CASE a.target_type
             WHEN 'place' THEN (SELECT deleted_at FROM places WHERE id = a.target_id)
             WHEN 'visit' THEN (SELECT deleted_at FROM visits WHERE id = a.target_id)
             WHEN 'photo' THEN (SELECT deleted_at FROM photos WHERE id = a.target_id) END AS gone
           FROM activity a LEFT JOIN people pe ON pe.id = a.person_id ORDER BY a.id DESC LIMIT ?`,
        )
        .bind(a.limit)
        .all<Record<string, any>>()
      const offered = new Set<string>() // only the latest deletion of a thing offers to undo it
      return results.map((r) => {
        const canRestore = !!r.deleted && !!r.gone && !offered.has(r.target_id)
        if (canRestore) offered.add(r.target_id)
        return {
          id: r.id, at: r.at, person: r.person, via: r.via, did: r.did,
          targetType: r.target_type, targetId: r.target_id, placeId: r.place_id, canRestore,
        }
      })
    },
  }),

  action({
    name: 'list_people',
    title: 'List people',
    description: 'Everyone who reviews or can sign in. Someone without an email is only a name on reviews.',
    who: 'member',
    kind: 'read',
    input: z.object({}),
    run: async (ctx): Promise<Person[]> => {
      const { results } = await ctx.db
        .prepare(
          `SELECT p.id, p.name, p.email, p.role, p.last_seen_at, (SELECT COUNT(*) FROM reviews r WHERE r.person_id = p.id) AS reviews
           FROM people p WHERE p.removed_at IS NULL ORDER BY p.email IS NULL, p.role = 'member', p.created_at`,
        )
        .all<Record<string, any>>()
      return results.map((p) => ({
        id: p.id, name: p.name, email: p.email, role: p.role, signedInBefore: !!p.last_seen_at, reviews: p.reviews,
      }))
    },
  }),
  action({
    name: 'add_person',
    title: 'Add a person',
    description:
      'Adds someone. With an email they can sign in with that Google account and edit the site, so only use an address the ' +
      'user gave you. Without one they are a name to review under.',
    who: 'owner',
    kind: 'change',
    input: z.object({
      name: personName,
      email,
      role: z.enum(['owner', 'member']).default('member').describe('Owners can also add and remove people.'),
    }),
    run: async (ctx, a) => {
      const id = newId()
      await emailFree(ctx, a.email, id)
      await ctx.db.batch([
        ctx.db
          .prepare('INSERT INTO people (id, name, email, email_key, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(id, a.name, a.email ?? null, a.email ? emailKey(a.email) : null, a.email ? a.role : 'member', now()),
        note(ctx, `added ${a.name} to the people`),
      ])
      return { person: id }
    },
  }),
  action({
    name: 'update_person',
    title: 'Edit a person',
    description:
      'Changes a name, email or role. Setting an email lets that Google account sign in, so only use an address the user ' +
      'gave you. Changing or clearing it signs the old account out.',
    who: 'owner',
    kind: 'change',
    input: z.object({ person: personArg, name: personName.optional(), email, role: z.enum(['owner', 'member']).optional() }),
    run: async (ctx, a) => {
      const p = await personRow(ctx, a.person)
      const key = a.email ? emailKey(a.email) : null
      const newEmail = a.email !== undefined && key !== (p.email && emailKey(p.email))
      const fixedOwner = p.email !== null && isAppOwner(ctx.env, p.email)
      const role = a.email === null ? 'member' : a.role
      if (newEmail && p.id === me(ctx).id) throw new AppError("You can't change your own email. Ask another owner.")
      if (fixedOwner && (newEmail || role === 'member'))
        throw new AppError(`${p.name} is set as an owner on the server, so that can't be changed here.`)
      if (newEmail) await emailFree(ctx, a.email, p.id)
      if (p.role === 'owner' && role === 'member') await keepAnOwner(ctx, p.id)
      const set = changes({
        name: a.name,
        role,
        ...(newEmail && { email: a.email, email_key: key, google_sub: null, last_seen_at: null, picture: null }),
      })
      await ctx.db.batch([
        ctx.db.prepare(`UPDATE people SET ${set.sql} WHERE id = ?`).bind(...set.values, p.id),
        note(ctx, `changed ${a.name ?? p.name}'s details`),
      ])
      if (newEmail) await cutAccess(ctx.env, p.id)
      return { person: p.id }
    },
  }),
  action({
    name: 'remove_person',
    title: 'Remove a person',
    description: 'Signs someone out everywhere and stops them signing in. Their reviews stay, under their name.',
    who: 'owner',
    kind: 'delete',
    input: z.object({ person: personArg }),
    run: async (ctx, a) => {
      const p = await personRow(ctx, a.person)
      if (p.id === me(ctx).id) throw new AppError("You can't remove yourself. Ask another owner.")
      if (p.email && isAppOwner(ctx.env, p.email))
        throw new AppError(`${p.name} is set as an owner on the server, so they can't be removed here.`)
      await ctx.db.batch([
        ctx.db
          .prepare(
            `UPDATE people SET email = NULL, email_key = NULL, google_sub = NULL, picture = NULL, role = 'member', removed_at = ?
             WHERE id = ?`,
          )
          .bind(now(), p.id),
        note(ctx, `removed ${p.name} from the people`),
      ])
      await cutAccess(ctx.env, p.id)
      return { removed: p.name }
    },
  }),
  action({
    name: 'export_data',
    title: 'Export everything',
    description: 'All the data in one answer, as a backup. Photos are listed by id; each one is at /photos/<id>/full.',
    who: 'owner',
    kind: 'read',
    input: z.object({}),
    run: (ctx) => exportData(ctx.db),
  }),
]

// ---------- photos, shared with the website's upload ----------

export async function photoTarget(ctx: Ctx, a: { place?: string; visit?: string }) {
  if (a.visit) return { visitId: a.visit, placeId: (await visitRow(ctx, a.visit)).place_id }
  if (a.place) return { visitId: null, placeId: (await placeRow(ctx, a.place)).id }
  throw new AppError('Say which place or visit the photo is for.')
}

interface PhotoInput {
  placeId: string
  visitId: string | null
  bytes: ArrayBuffer
  thumb?: ArrayBuffer
  caption: string | null
  cover?: boolean
}
export async function savePhoto(ctx: Ctx, p: PhotoInput) {
  const id = await storePhoto(ctx.env, { ...p, personId: me(ctx).id })
  const place = await placeRow(ctx, p.placeId)
  await ctx.db.batch([
    note(ctx, `added a photo of ${place.name}`, { type: 'photo', id, placeId: p.placeId }),
    ...(p.cover ? [ctx.db.prepare('UPDATE places SET cover_photo_id = ? WHERE id = ?').bind(id, p.placeId)] : []),
  ])
  return { photo: id, place: p.placeId, visit: p.visitId }
}

// ---------- backup ----------

/** Sign-ins and keys are left out: a backup should never let anyone in. */
export async function exportData(db: D1Database) {
  const tables = ['people', 'places', 'visits', 'reviews', 'photos', 'activity']
  const rows = await db.batch(tables.map((t) => db.prepare(`SELECT * FROM ${t}`)))
  return { exportedAt: now(), ...Object.fromEntries(tables.map((t, i) => [t, rows[i].results])) }
}
