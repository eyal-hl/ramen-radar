// The only file that knows photos live in R2.
import { AppError, newId, now, type Env } from './core'

export const MAX_PHOTO = 12 * 1024 * 1024

/** Goes by what the file really is, not what it claims to be. SVG is left out because it can carry scripts. */
export function imageType(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to))
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (ascii(1, 4) === 'PNG') return 'image/png'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (ascii(4, 8) === 'ftyp' && ascii(8, 12) === 'avif') return 'image/avif'
  return null
}

export interface NewPhoto {
  bytes: ArrayBuffer
  thumb?: ArrayBuffer
  placeId: string
  visitId: string | null
  caption: string | null
  personId: string
}

export async function storePhoto(env: Env, p: NewPhoto): Promise<string> {
  if (p.bytes.byteLength > MAX_PHOTO) throw new AppError('That photo is over 12 MB. Use a smaller one.', 413)
  const mime = imageType(new Uint8Array(p.bytes))
  if (!mime) throw new AppError('That file is not a JPEG, PNG, WebP or AVIF photo.')
  const thumbMime = p.thumb && imageType(new Uint8Array(p.thumb))
  const id = newId()
  await env.PHOTOS.put(`photos/${id}/full`, p.bytes, { httpMetadata: { contentType: mime } })
  if (p.thumb && thumbMime) await env.PHOTOS.put(`photos/${id}/thumb`, p.thumb, { httpMetadata: { contentType: thumbMime } })
  await env.DB.prepare(
    'INSERT INTO photos (id, place_id, visit_id, mime, has_thumb, caption, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, p.placeId, p.visitId, mime, thumbMime ? 1 : 0, p.caption, p.personId, now())
    .run()
  return id
}

/** Downloads a photo an assistant found. The platform refuses private addresses (global_fetch_strictly_public). */
export async function downloadPhoto(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null)
  if (!res?.ok) throw new AppError(`That photo could not be downloaded${res ? ` (the site answered ${res.status})` : ''}.`, 502)
  if (Number(res.headers.get('Content-Length') ?? 0) > MAX_PHOTO) throw new AppError('That photo is over 12 MB. Use a smaller one.', 413)
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    if (size > MAX_PHOTO) throw new AppError('That photo is over 12 MB. Use a smaller one.', 413)
    chunks.push(chunk)
  }
  return new Blob(chunks).arrayBuffer()
}

/** Deleted photos, and photos of deleted visits and places, stop being served at once. */
export async function servePhoto(env: Env, id: string, size: string): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT f.has_thumb FROM photos f JOIN places p ON p.id = f.place_id LEFT JOIN visits v ON v.id = f.visit_id
     WHERE f.id = ? AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND v.deleted_at IS NULL`,
  )
    .bind(id)
    .first<{ has_thumb: number }>()
  const file = row && (await env.PHOTOS.get(`photos/${id}/${size === 'thumb' && row.has_thumb ? 'thumb' : 'full'}`))
  if (!file) return new Response('No such photo.', { status: 404 })
  return new Response(file.body, {
    headers: {
      'Content-Type': file.httpMetadata?.contentType ?? 'application/octet-stream',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      ETag: file.httpEtag,
    },
  })
}
