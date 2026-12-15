// Turns a Google Maps link, or a name, into a place with an address and a pin.
import type { Found } from '../shared/types'
import { cellToPoint } from './cell'
import { AppError } from './core'

const HEADERS = { 'User-Agent': 'restaurant-directory/1.0', 'Accept-Language': 'en' }
const NEAR = { lat: 32.075, lng: 34.795 } // Givatayim: closer results come first

function googleMaps(text: string): URL | null {
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  const google = /^((www|maps|consent)\.)?google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host)
  const short = host === 'maps.app.goo.gl' || host === 'goo.gl'
  return url.protocol === 'https:' && (google || short) ? url : null
}

/** Follows a share link, never leaving Google. */
async function follow(url: URL): Promise<URL> {
  for (let i = 0; i < 6; i++) {
    const back = url.hostname.startsWith('consent.') && url.searchParams.get('continue')
    if (back) {
      url = googleMaps(back) ?? url
      continue
    }
    if (/\/maps\/(place|search|dir)\//.test(url.pathname)) return url
    const res = await fetch(url, { redirect: 'manual', headers: HEADERS, signal: AbortSignal.timeout(8000) })
    const to = res.headers.get('Location')
    const next = to && googleMaps(new URL(to, url).href)
    if (!next) return url
    url = next
  }
  return url
}

const tidy = (s: string) => {
  try {
    s = decodeURIComponent(s.replaceAll('+', ' '))
  } catch {
    // Keep it as it came.
  }
  // Google adds invisible marks around Hebrew.
  return s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim()
}

interface FromUrl {
  text: string | null
  lat: number | null
  lng: number | null
  /** Google's own id for the place, when there is no pin. */
  cell: string | null
}

export function readMapsUrl(url: URL): FromUrl {
  const whole = url.href
  // !3d!4d is the pin itself; @ is only where the map was looking.
  const spot = whole.match(/!3d(-?\d+\.?\d*)!4d(-?\d+\.?\d*)/) ?? whole.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
  const named = url.pathname.match(/\/(?:place|search)\/([^/@]+)/)
  const raw = named ? tidy(named[1]) : tidy(url.searchParams.get('q') ?? url.searchParams.get('query') ?? '')
  const coords = raw.match(/^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/)
  return {
    text: coords ? null : raw || null,
    lat: Number(spot?.[1] ?? coords?.[1]) || null,
    lng: Number(spot?.[2] ?? coords?.[2]) || null,
    cell: whole.match(/!1s(0x[0-9a-f]{1,16}):/)?.[1] ?? null,
  }
}

interface OsmAddress {
  road?: string; house_number?: string; city?: string; town?: string; village?: string; municipality?: string; suburb?: string
}
const street = (a: OsmAddress) => [a.road, a.house_number].filter(Boolean).join(' ') || null
const cityOf = (a: OsmAddress) => sameCity(a.city ?? a.town ?? a.village ?? a.municipality ?? null)

const CITIES: Record<string, string> = {
  גבעתיים: 'Givatayim', 'רמת גן': 'Ramat Gan', 'תל אביב': 'Tel Aviv', 'תל אביב-יפו': 'Tel Aviv', 'בני ברק': 'Bnei Brak',
  חולון: 'Holon', 'בת ים': 'Bat Yam', הרצליה: 'Herzliya', 'פתח תקווה': 'Petah Tikva', 'ראשון לציון': 'Rishon LeZion',
  ירושלים: 'Jerusalem', חיפה: 'Haifa',
}

/** One spelling per city, so the list doesn't show Giv'atayim and Givatayim as two. */
export function sameCity(city: string | null): string | null {
  const name = city?.trim()
  if (!name) return null
  const key = name.toLowerCase().replace(/[^a-z]/g, '')
  if (key === 'givatayim') return 'Givatayim'
  if (key.startsWith('telaviv')) return 'Tel Aviv'
  return CITIES[name] ?? name
}

/** Words too common to tell one place, or one street, from another. */
const COMMON = new Set(['ramen', 'bar', 'restaurant', 'kitchen', 'sushi', 'asian', 'the', 'st', 'rd', 'street', 'road', 'ראמן', 'מסעדת', 'רחוב'])
const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !COMMON.has(w) && !/^\d+$/.test(w))
const alike = (a: string | null, b: string | null) => {
  const other = new Set(wordsOf(b ?? ''))
  return wordsOf(a ?? '').some((w) => other.has(w))
}

/** Hebrew streets are spelled many ways in English (Katznelson, Katzenelson), so the first letters decide. */
const sameStreet = (a: string | null, b: string | null) =>
  wordsOf(a ?? '').some((x) => wordsOf(b ?? '').some((y) => x.slice(0, 4) === y.slice(0, 4)))

async function osm<T>(path: string, query: Record<string, string | number>): Promise<T | null> {
  const params = new URLSearchParams({ format: 'jsonv2', addressdetails: '1', 'accept-language': 'en' })
  for (const [k, v] of Object.entries(query)) params.set(k, String(v))
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/${path}?${params}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) })
    return res.ok ? await res.json<T>() : null
  } catch {
    return null
  }
}

async function search(text: string): Promise<Found[]> {
  const { lat, lng } = NEAR
  const viewbox = `${lng - 0.3},${lat + 0.3},${lng + 0.3},${lat - 0.3}`
  const distinctive = wordsOf(text).join(' ')
  // "Men Tenten Ramen Bar Tel Aviv" finds nothing where "men tenten tel aviv" does.
  for (const q of new Set([text, distinctive].filter(Boolean))) {
    const hits = await osm<{ name: string; lat: string; lon: string; address: OsmAddress }[]>('search', { q, limit: 6, viewbox })
    const good = hits?.filter((h) => alike(h.name, text)) ?? []
    if (good.length)
      return good.map((h) => ({
        name: h.name, address: street(h.address), city: cityOf(h.address), lat: Number(h.lat), lng: Number(h.lon), mapUrl: null,
      }))
  }
  // A second search engine over the same map, for when the first is busy or stricter about spelling.
  const params = new URLSearchParams({ q: text, limit: '6', lang: 'en', lat: String(lat), lon: String(lng) })
  try {
    const res = await fetch(`https://photon.komoot.io/api/?${params}`, { headers: HEADERS, signal: AbortSignal.timeout(8000) })
    const { features } = await res.json<{
      features: {
        geometry: { coordinates: [number, number] }
        properties: { name?: string; street?: string; housenumber?: string; city?: string }
      }[]
    }>()
    return features
      .filter((f) => alike(f.properties.name ?? null, text))
      .map(({ geometry: g, properties: p }) => ({
        name: p.name!, address: [p.street, p.housenumber].filter(Boolean).join(' ') || null, city: sameCity(p.city ?? null),
        lat: g.coordinates[1], lng: g.coordinates[0], mapUrl: null,
      }))
  } catch {
    return []
  }
}

const whatIsAt = (at: { lat: number; lng: number }) =>
  osm<{ name?: string; address?: OsmAddress }>('reverse', { lat: at.lat, lon: at.lng, zoom: 18 })

export async function findPlace(query: string): Promise<Found[]> {
  const text = query.trim()
  if (!/^https?:\/\//i.test(text)) return search(text)
  const link = googleMaps(text)
  if (!link) throw new AppError('That link is not from Google Maps. Paste a Google Maps link, or type the name of the place.')
  const from = readMapsUrl(await follow(link).catch(() => link))
  // "Name, street and number, city"
  const [name = '', ...rest] = (from.text ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const address = rest[0] ?? null
  const city = rest.length > 1 ? sameCity(rest.at(-1)!) : null

  if (from.lat && from.lng) {
    const here = await whatIsAt({ lat: from.lat, lng: from.lng })
    return [{
      name: name || here?.name || '', address: address ?? (here?.address ? street(here.address) : null),
      city: city ?? (here?.address ? cityOf(here.address) : null), lat: from.lat, lng: from.lng, mapUrl: text,
    }]
  }
  if (!name) throw new AppError("Google didn't say where that link points. Type the name of the place instead.")

  // Links shared from a phone have no pin. The id usually holds the spot, but for some places it is kilometres off, so it
  // only counts when the street there is the street in the link. No pin is better than a wrong one.
  const found = { name, address, city, mapUrl: text }
  const spot = from.cell && address ? cellToPoint(from.cell) : null
  const here = spot && (await whatIsAt(spot))
  if (spot && here?.address && sameStreet(here.address.road ?? null, address))
    return [{ ...found, city: city ?? cityOf(here.address), lat: spot.lat, lng: spot.lng }]
  const hit = (await search([name, city].filter(Boolean).join(' '))).find((h) => sameStreet(h.address, address))
  return [{ ...found, city: city ?? hit?.city ?? null, lat: hit?.lat ?? null, lng: hit?.lng ?? null }]
}
