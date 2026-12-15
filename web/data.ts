// Talking to the server, and the one copy of the data every page reads.
import { useEffect, useSyncExternalStore } from 'react'
import type { Place, Site } from '../shared/types'

/** The server understood and said no, or could not be reached. The message is fit to show. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message)
  }
}

export async function request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body !== undefined && !form ? { 'Content-Type': 'application/json' } : undefined,
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(navigator.onLine ? 'The server couldn’t be reached. Try again.' : 'You’re offline. Try again when you have a connection.')
  }
  const answer = await res.json().catch(() => null)
  if (res.ok) return answer as T
  throw new ApiError(answer?.error ?? 'Something went wrong. Try again.', res.status)
}

// ---------- small stores ----------

function store<T>(value: T) {
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: T) {
      value = next
      listeners.forEach((fn) => fn())
    },
    use: () =>
      useSyncExternalStore(
        (fn) => {
          listeners.add(fn)
          return () => void listeners.delete(fn)
        },
        () => value,
      ),
  }
}

export function remembered<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
export function remember(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage is full or blocked. Nothing depends on it.
  }
}

// The last known data shows at once, then the fresh data replaces it.
const CACHE = 'ramen.site.1'
export const site = store<Site | null>(remembered<Site>(CACHE))
export const loadError = store<string | null>(null)

export async function reload() {
  try {
    const fresh = await request<Site>('GET', '/site')
    site.set(fresh)
    loadError.set(null)
    remember(CACHE, fresh)
  } catch (e) {
    loadError.set((e as Error).message)
  }
}

export function useFreshSite() {
  useEffect(() => {
    void reload()
    const onFocus = () => document.visibilityState === 'visible' && void reload()
    document.addEventListener('visibilitychange', onFocus)
    return () => document.removeEventListener('visibilitychange', onFocus)
  }, [])
  return site.use()
}

/** Does one of the actions in worker/actions.ts. */
export const ask = <T = any>(action: string, args: unknown = {}) => request<T>('POST', `/do/${action}`, args)

/** The same, then shows the result everywhere. */
export async function act<T = any>(action: string, args: unknown = {}): Promise<T> {
  const result = await ask<T>(action, args)
  await reload()
  return result
}

// ---------- short messages at the bottom of the screen ----------

export interface Toast {
  text: string
  bad?: boolean
  undo?: () => Promise<unknown>
}
export const toast = store<Toast | null>(null)
let timer = 0
export function say(text: string, more: Omit<Toast, 'text'> = {}) {
  clearTimeout(timer)
  toast.set({ text, ...more })
  timer = window.setTimeout(() => toast.set(null), more.undo ? 9000 : 5000)
}
export const complain = (e: unknown) => say((e as Error).message, { bad: true })

/** Deletes, and offers to undo it. */
export async function remove(type: 'place' | 'visit' | 'photo', id: string, text: string): Promise<boolean> {
  try {
    await act(`delete_${type}`, { [type]: id })
    say(text, {
      undo: async () => {
        await act('restore', { type, id })
        say('Restored.')
      },
    })
    return true
  } catch (e) {
    complain(e)
    return false
  }
}

// ---------- words ----------

export const oneDecimal = (n: number) => n.toFixed(1)
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** Takes a day, or a moment, which is shown as the day it was here. */
/** 62 becomes ₪62, and 58.5 becomes ₪58.50. */
export const shekels = (n: number) =>
  `₪${n.toLocaleString('en', Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** The cheapest and dearest dish anyone wrote down at a place, like ₪58 to ₪64. */
export function paidRange(p: Place): string {
  const prices = p.visits.flatMap((v) => v.dishes.flatMap((d) => (d.price === undefined ? [] : [d.price])))
  if (!prices.length) return ''
  const low = Math.min(...prices)
  const high = Math.max(...prices)
  return low === high ? shekels(low) : `${shekels(low)} to ${shekels(high)}`
}

export const showDate = (iso: string) =>
  new Date(iso.length > 10 ? iso : `${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
export const todayHere = () => new Intl.DateTimeFormat('en-CA').format(new Date())
export const photoUrl = (id: string, size: 'thumb' | 'full' = 'thumb') => `/photos/${id}/${size}`

/** Opens the exact place when we have its link, otherwise the pin or the address. */
export function mapsLink(p: Place): string | null {
  if (p.mapUrl) return p.mapUrl
  const query = p.address ? [p.name, p.address, p.city].filter(Boolean).join(', ') : p.lat && p.lng ? `${p.lat},${p.lng}` : null
  return query && `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
}
