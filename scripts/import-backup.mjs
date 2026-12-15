// Moves the data of the old Firebase site, saved in backup/, into the new database and photo bucket.
//   npm run import              into the local copy on this computer
//   npm run import -- --remote  into the one online
// Running it twice is safe: every row has a fixed id and existing rows are left alone.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'

const where = process.argv.includes('--remote') ? '--remote' : '--local'
const read = (file) => JSON.parse(readFileSync(`backup/${file}.json`, 'utf8'))
const places = read('places')
const editors = read('editors')
const files = new Map(read('images').filter((i) => i.ok).map((i) => [i.u, i.local]))

const sql = (v) => (v === null || v === undefined || v === '' ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`)
const rows = []
const insert = (table, row) =>
  rows.push(`INSERT OR IGNORE INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(sql).join(', ')});`)
const fixedId = (text) => {
  const h = createHash('sha256').update(text).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const noon = (date) => `${date}T09:00:00.000Z`

// ---------- people ----------

// The old site kept reviewers as names only. The owner's address is known; other addresses are added on the People page.
const owner = editors.find((e) => e.role === 'owner' && e.email)
const OWNER_REVIEWS_AS = 'אייל'
const [local, domain] = owner.email.toLowerCase().split('@')
const ownerKey = domain === 'gmail.com' ? `${local.split('+')[0].replaceAll('.', '')}@gmail.com` : `${local}@${domain}`

const names = new Map() // name -> appears on a real place
for (const p of places)
  for (const r of p.visits.flatMap((v) => v.reviews)) names.set(r.reviewerName, names.get(r.reviewerName) || !p.fictional)
for (const [name, real] of names) {
  const isOwner = name === OWNER_REVIEWS_AS
  insert('people', {
    id: fixedId(`person ${name}`),
    name,
    email: isOwner ? owner.email : null,
    email_key: isOwner ? ownerKey : null,
    role: isOwner ? 'owner' : 'member',
    created_at: noon('2026-06-27'),
    removed_at: real ? null : noon('2026-06-27'),
  })
}

// ---------- places, visits, reviews, photos ----------

const photos = []
function photo(placeId, visitId, image, at, caption) {
  const file = files.get(image.src)
  if (!file || !existsSync(file)) return console.warn(`  No file for a photo of ${placeId}: ${image.src}`), null
  const id = fixedId(`photo ${placeId} ${visitId} ${image.src}`)
  photos.push({ id, file })
  insert('photos', { id, place_id: placeId, visit_id: visitId, mime: 'image/webp', has_thumb: 1, caption, created_at: at })
  return id
}

// Filler the old form wrote by itself. It says nothing, or is now wrong.
const filler = /^Add a short factual description\.?$/
const fillerAlt = /^(Illustration marking .* as a place waiting to be visited|Placeholder ramen bowl)$/

for (const p of places) {
  const deleted = p.archived ? p.updatedAt : null
  const row = {
    id: p.id,
    name: p.name,
    alternate_name: p.alternateName,
    description: filler.test(p.description) ? null : p.description,
    address: p.location.address,
    city: /^giv'?atayim$/i.test(p.location.city) ? 'Givatayim' : /^tel aviv/i.test(p.location.city) ? 'Tel Aviv' : p.location.city,
    lat: p.location.latitude,
    lng: p.location.longitude,
    map_url: p.location.mapUrl,
    website: p.links.website,
    menu_url: p.links.menu,
    reservations_url: p.links.reservations,
    phone: p.links.phone,
    hours: p.openingHoursNote,
    price: p.priceRange.length,
    styles: JSON.stringify(p.ramenStyles),
    dietary: JSON.stringify(p.dietaryOptions),
    tags: JSON.stringify(p.tags.filter((t) => t !== 'saved')), // the site knows by itself what hasn't been visited
    closed: p.status === 'unavailable' ? 1 : 0,
    created_at: noon(p.addedAt),
    updated_at: p.updatedAt,
    deleted_at: deleted,
  }
  insert('places', row)
  const caption = (image) => image.caption ?? (fillerAlt.test(image.alt) ? null : image.alt)
  const cover = photo(p.id, null, p.coverImage, noon(p.addedAt), caption(p.coverImage))
  if (cover) rows.push(`UPDATE places SET cover_photo_id = ${sql(cover)} WHERE id = ${sql(p.id)} AND cover_photo_id IS NULL;`)
  for (const image of p.gallery) photo(p.id, null, image, noon(p.addedAt), caption(image))

  for (const v of p.visits) {
    const id = fixedId(`visit ${p.id} ${v.id}`)
    insert('visits', {
      id, place_id: p.id, date: v.date, notes: v.notes, dishes: JSON.stringify(v.dishes),
      created_at: noon(v.date), updated_at: noon(v.date),
    })
    for (const image of v.photos) photo(p.id, id, image, noon(v.date), caption(image))
    for (const r of v.reviews)
      insert('reviews', {
        id: fixedId(`review ${id} ${r.reviewerName}`), visit_id: id, person_id: fixedId(`person ${r.reviewerName}`),
        notes: r.notes, scores: JSON.stringify(r.ratings), created_at: noon(v.date), updated_at: noon(v.date),
      })
  }
  if (deleted)
    insert('activity', { id: 1, at: deleted, via: 'site', did: `deleted ${p.name}`, target_type: 'place', target_id: p.id, place_id: p.id, deleted: 1 })
}

// ---------- save ----------

mkdirSync('backup/ready', { recursive: true })
writeFileSync('backup/ready/import.sql', rows.join('\n'))
const wrangler = (...args) =>
  execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args, where], { stdio: ['ignore', 'ignore', 'inherit'] })

console.log(`Importing ${rows.length} rows (${where.slice(2)})`)
wrangler('d1', 'execute', 'DB', '--yes', '--file', 'backup/ready/import.sql')
for (const { id, file } of photos) {
  console.log(`  ${file}`)
  for (const [size, side, quality] of [['full', 2000, 84], ['thumb', 640, 78]]) {
    const out = `backup/ready/${id}-${size}.webp`
    const image = sharp(file, { density: 96 }).rotate().resize(side, side, { fit: 'inside', withoutEnlargement: true })
    await image.webp({ quality }).toFile(out)
    wrangler('r2', 'object', 'put', `ramen-radar-photos/photos/${id}/${size}`, '--file', out, '--content-type', 'image/webp')
  }
}
console.log('Done.')
