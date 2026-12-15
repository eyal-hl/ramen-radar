import { describe, expect, it } from 'vitest'
import { cellToPoint } from '../worker/cell'

// Real places: the id from their Google Maps link, and where the old site had them.
const KNOWN: [string, string, number, number][] = [
  ['Neo Sushi Bar', '0x151d4bba81be8c6d', 32.0753877, 34.8072268],
  ['Torii Asian Kitchen', '0x151d4bb0f3e65bff', 32.0752021, 34.8088752],
]

describe('where a Google Maps place id points', () => {
  it.each(KNOWN)('%s', (_, id, lat, lng) => {
    const at = cellToPoint(id)!
    const metres = Math.hypot((at.lat - lat) * 111_000, (at.lng - lng) * 94_000)
    expect(metres).toBeLessThan(60)
  })
})
