// Pieces used on several pages.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Photo } from '../shared/types'
import { act, complain, photoUrl, remove, say, site, toast } from './data'

/** Sets the tab's title, and starts a new page at the top. */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = title === 'Ramen Radar' ? title : `${title} on Ramen Radar`
  }, [title])
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

/** A form that shows it is busy and keeps the error next to its button. */
export function useSaving() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (work: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run, problem: error && <p className="problem" role="alert">{error}</p> }
}

export function Dialog({ title, onClose, children, className }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => void ref.current?.showModal(), [])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
    >
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}

export function Toast() {
  const t = toast.use()
  return (
    <div className="toast-spot" role="status">
      {t && (
        <div className={t.bad ? 'toast bad' : 'toast'}>
          <span>{t.text}</span>
          {t.undo && <button onClick={() => t.undo!().catch(complain)}>Undo</button>}
          <button className="close" aria-label="Dismiss" onClick={() => toast.set(null)}>×</button>
        </div>
      )}
    </div>
  )
}

// ---------- people ----------

/** Everyone has their own colour and shape, the same on every page. */
export function usePersonMark(): (id: string) => string {
  const people = site.use()?.people ?? []
  return (id) => `mark mark-${Math.max(0, people.findIndex((p) => p.id === id)) % 5}`
}

export function PersonScore({ id, name, score }: { id: string; name: string; score: number | null }) {
  const mark = usePersonMark()
  return (
    <span className="person-score">
      <i className={mark(id)} />
      <bdi>{name}</bdi>
      {score !== null && <b>{score.toFixed(1)}</b>}
    </span>
  )
}

// ---------- photos ----------

export function Photos({ photos, of, placeId, coverId }: { photos: Photo[]; of: string; placeId: string; coverId: string | null }) {
  const [open, setOpen] = useState<number | null>(null)
  const me = site.use()?.me
  const shown = open === null ? null : photos[Math.min(open, photos.length - 1)]
  if (!photos.length) return null

  const step = (by: number) => setOpen((i) => ((i ?? 0) + by + photos.length) % photos.length)
  return (
    <>
      <ul className="photos">
        {photos.map((f, i) => (
          <li key={f.id}>
            <button onClick={() => setOpen(i)}>
              <img src={photoUrl(f.id)} alt={f.caption ?? `Photo of ${of}`} loading="lazy" />
            </button>
          </li>
        ))}
      </ul>
      {shown && (
        <Dialog title={`Photo of ${of}`} className="viewer" onClose={() => setOpen(null)}>
          <div
            tabIndex={-1}
            onKeyDown={(e) => {
              if ((e.target as HTMLElement).tagName === 'INPUT') return
              if (e.key === 'ArrowLeft') step(-1)
              if (e.key === 'ArrowRight') step(1)
            }}
          >
            <img src={photoUrl(shown.id, 'full')} alt={shown.caption ?? `Photo of ${of}`} />
            {shown.caption && <p dir="auto">{shown.caption}</p>}
            <div className="viewer-tools">
              {photos.length > 1 && (
                <>
                  <button onClick={() => step(-1)}>Previous</button>
                  <button onClick={() => step(1)}>Next</button>
                </>
              )}
              {me && (
                <>
                  <button
                    onClick={async () => {
                      const caption = prompt('Caption', shown.caption ?? '')
                      if (caption !== null) await act('update_photo', { photo: shown.id, caption }).catch(complain)
                    }}
                  >
                    {shown.caption ? 'Edit caption' : 'Add a caption'}
                  </button>
                  {shown.id !== coverId && (
                    <button onClick={() => act('update_place', { place: placeId, coverPhoto: shown.id }).then(() => say('This is now the main photo.'), complain)}>
                      Make main photo
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setOpen(null)
                      void remove('photo', shown.id, 'Photo deleted.')
                    }}
                  >
                    Delete
                  </button>
                </>
              )}
              <form method="dialog">
                <button>Close</button>
              </form>
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}

/** Chosen photos that are not uploaded yet, with a look at each. */
export function PhotoPicker({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    const made = files.map((f) => URL.createObjectURL(f))
    setUrls(made)
    return () => made.forEach((u) => URL.revokeObjectURL(u))
  }, [files])
  return (
    <div className="picker">
      {urls.map((u, i) => (
        <button type="button" key={u} className="picked" aria-label={`Take out photo ${i + 1}`} onClick={() => onChange(files.filter((_, k) => k !== i))}>
          <img src={u} alt="" />
          <span>×</span>
        </button>
      ))}
      <label className="pick">
        <input
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            onChange([...files, ...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        Add photos
      </label>
    </div>
  )
}
