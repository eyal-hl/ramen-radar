// How scores work. Categories nobody scored are left out, never counted as zero.
export const CATEGORIES = [
  { key: 'broth', label: 'Broth' },
  { key: 'noodles', label: 'Noodles' },
  { key: 'toppings', label: 'Toppings' },
  { key: 'egg', label: 'Egg' },
  { key: 'portion', label: 'Portion' },
  { key: 'value', label: 'Value' },
  { key: 'service', label: 'Service' },
  { key: 'atmosphere', label: 'Atmosphere' },
  { key: 'wouldReturn', label: 'Would return' },
] as const

export type Category = (typeof CATEGORIES)[number]['key']
export type Scores = Partial<Record<Category, number>>

export function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
}

/** One person's score for one visit: the mean of the categories they filled in. */
export const reviewScore = (scores: Scores) => mean(CATEGORIES.flatMap(({ key }) => scores[key] ?? []))

/** A visit or a place: every review counts the same, however many categories it has. */
export const overall = (reviews: { scores: Scores }[]) => mean(reviews.flatMap((r) => reviewScore(r.scores) ?? []))

export function perCategory(reviews: { scores: Scores }[]): Scores {
  const out: Scores = {}
  for (const { key } of CATEGORIES) {
    const m = mean(reviews.flatMap((r) => r.scores[key] ?? []))
    if (m !== null) out[key] = m
  }
  return out
}
