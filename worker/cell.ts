// Google Maps links name a place as 0x<cell>:0x<number>. The first half is an S2 cell: a tiny square on the globe, found by
// cutting each face of a cube in four, thirty times over. So the link alone says where the place is.

// Which quarter each step goes to, for each of the four ways the curve can be turned: [quarter, next turn].
const STEPS = [
  [[0, 1], [1, 0], [3, 0], [2, 3]],
  [[0, 0], [2, 1], [3, 1], [1, 2]],
  [[3, 3], [2, 2], [0, 2], [1, 1]],
  [[3, 2], [1, 3], [0, 3], [2, 0]],
]

/** Undoes the stretching that makes cells near the edge of a face about as large as those in the middle. */
const unstretch = (s: number) => (s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) * (1 - s)) / 3)

export function cellToPoint(hex: string): { lat: number; lng: number } | null {
  const id = BigInt(hex)
  const face = Number(id >> 61n)
  if (id === 0n || face > 5) return null
  let turn = face & 1
  let i = 0
  let j = 0
  for (let k = 29; k >= 0; k--) {
    const [quarter, next] = STEPS[turn][Number((id >> BigInt(2 * k + 1)) & 3n)]
    i = i * 2 + (quarter >> 1)
    j = j * 2 + (quarter & 1)
    turn = next
  }
  const u = unstretch((i + 0.5) / 2 ** 30)
  const v = unstretch((j + 0.5) / 2 ** 30)
  const [x, y, z] = [[1, u, v], [-u, 1, v], [-u, -v, 1], [-1, -v, -u], [v, -1, -u], [v, u, -1]][face]
  const degrees = 180 / Math.PI
  return { lat: Math.atan2(z, Math.hypot(x, y)) * degrees, lng: Math.atan2(y, x) * degrees }
}
