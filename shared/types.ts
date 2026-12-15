import type { Scores } from './score'

/** What each recommendation level means, from 1 to 4. */
export const RECOMMENDATION = ['Heard of it', 'Recommended', 'Highly recommended', 'Must go'] as const

export interface Photo {
  id: string
  caption: string | null
  visitId: string | null
}
export interface Dish {
  name: string
  notes?: string
  /** What it cost, in shekels. */
  price?: number
}
export interface Review {
  personId: string
  person: string
  notes: string | null
  scores: Scores
  /** The mean of the scores given, or null when there are none. */
  score: number | null
}
export interface Visit {
  id: string
  placeId: string
  date: string
  notes: string | null
  dishes: Dish[]
  photos: Photo[]
  reviews: Review[]
  score: number | null
}
export interface Place {
  id: string
  name: string
  alternateName: string | null
  description: string | null
  address: string | null
  city: string | null
  lat: number | null
  lng: number | null
  mapUrl: string | null
  website: string | null
  menuUrl: string | null
  reservationsUrl: string | null
  phone: string | null
  hours: string | null
  price: number | null
  /** How strongly it was recommended, 1 to 4. See RECOMMENDATION. */
  recommendation: number | null
  styles: string[]
  dietary: string[]
  tags: string[]
  closed: boolean
  addedOn: string
  coverId: string | null
  /** Photos of the place itself. Photos from a visit are on the visit. */
  photos: Photo[]
  /** Newest first. */
  visits: Visit[]
  score: number | null
  /** The mean per category over every review. */
  scores: Scores
  /** 1 is the best. Null until someone has scored it. */
  rank: number | null
}
export interface Me {
  id: string
  name: string
  email: string
  picture: string | null
  role: Role
}
export type Role = 'owner' | 'member'
export interface Person {
  id: string
  name: string
  email: string | null
  role: Role
  signedInBefore: boolean
  reviews: number
}
export interface Site {
  me: Me | null
  places: Place[]
  /** Names only. Emails are only for people who are signed in, on the People page. */
  people: { id: string; name: string }[]
}
export interface Activity {
  id: number
  at: string
  person: string | null
  via: 'site' | 'assistant'
  did: string
  targetType: 'place' | 'visit' | 'photo' | null
  targetId: string | null
  placeId: string | null
  /** This was a deletion that can still be undone. */
  canRestore: boolean
}
export interface Found {
  name: string
  address: string | null
  city: string | null
  lat: number | null
  lng: number | null
  mapUrl: string | null
}
