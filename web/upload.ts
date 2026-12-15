import { request } from './data'

async function draw(image: ImageBitmap, side: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, side / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  // Safari can't write WebP and gives a PNG instead, which is huge for a photo.
  for (const type of ['image/webp', 'image/jpeg']) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))
    if (blob?.type === type) return blob
  }
  throw new Error('That photo could not be prepared. Try another one.')
}

/** Shrinks a phone photo to a few hundred KB before sending. Redrawing it also drops where it was taken. */
export async function uploadPhoto(file: File, target: { place: string } | { visit: string }): Promise<void> {
  let image: ImageBitmap
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error(`${file.name} could not be read. Try a JPEG or PNG.`)
  }
  const form = new FormData()
  form.set('file', await draw(image, 2000, 0.84))
  form.set('thumb', await draw(image, 640, 0.78))
  for (const [k, v] of Object.entries(target)) form.set(k, v)
  image.close()
  await request('POST', '/photos', form)
}

/** Uploads one after another. Returns the ones that failed, so nothing is lost silently. */
export async function uploadAll(files: File[], target: { place: string } | { visit: string }, progress: (text: string) => void) {
  const failed: { file: File; why: string }[] = []
  for (const [i, file] of files.entries()) {
    progress(files.length > 1 ? `Uploading photo ${i + 1} of ${files.length}` : 'Uploading the photo')
    await uploadPhoto(file, target).catch((e: Error) => failed.push({ file, why: e.message }))
  }
  return failed
}
