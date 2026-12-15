// A bowl of ramen from above, drawn from its scores. An empty bowl means nobody has scored it.
import { useId } from 'react'
import { CATEGORIES, type Scores } from '../shared/score'

type Rgb = [number, number, number]
const BROTH: [number, Rgb][] = [
  [1, [203, 200, 178]], // dishwater
  [5, [228, 186, 112]],
  [10, [201, 104, 24]], // long-simmered
]
function brothColour(score: number): string {
  const i = score <= 5 ? 0 : 1
  const [from, a] = BROTH[i]
  const [to, b] = BROTH[i + 1]
  const t = (score - from) / (to - from)
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(' ')})`
}

// Where each bit lands. Fixed, so the same scores always make the same bowl.
const SCALLIONS = [[70, 72], [97, 148], [58, 96], [150, 118], [88, 56], [118, 154], [52, 124], [106, 98], [74, 150], [146, 140]]
const OIL = [[64, 60], [140, 152], [48, 110], [110, 48], [84, 160], [158, 104], [60, 140], [124, 166], [78, 46], [44, 88]]
const EGGS = [[132, 74], [102, 62]]

function Egg({ at: [x, y], score, turn }: { at: number[]; score: number; turn: number }) {
  const yolk = score >= 8 ? '#f5841c' : score >= 5 ? '#ffc02e' : '#d8cd86'
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <ellipse rx="15.5" ry="20" fill="#fffdf7" stroke="#e2d8bd" strokeWidth="1.5" />
      {/* Boiled too long: the grey-green ring. */}
      <circle cy="2" r="9.5" fill={yolk} stroke={score < 5 ? '#93a07c' : 'none'} strokeWidth="2.5" />
      {score >= 8 && <ellipse cx="-3" cy="-1" rx="3" ry="2" fill="#ffd08a" />}
    </g>
  )
}

const spiral = 'M0 0c2-3 6-1 5 3s-8 5-10 0 3-11 9-9 9 9 4 14'

export function describeBowl(scores: Scores): string {
  const parts = CATEGORIES.flatMap(({ key, label }) => (scores[key] ? `${label.toLowerCase()} ${Number(scores[key].toFixed(1))}` : []))
  return parts.length ? `Bowl drawn from the scores: ${parts.join(', ')}` : 'An empty bowl: no scores yet'
}

export function Bowl({ scores, className, label }: { scores: Scores; className?: string; label?: boolean }) {
  const clip = useId()
  const { broth, noodles, toppings, egg, portion, wouldReturn } = scores
  const empty = !Object.keys(scores).length
  const level = 55 + (portion ?? 6) * 2.3
  const strands = Math.round(noodles ?? 0)
  const bits = Math.round(toppings ?? 0)

  return (
    <svg viewBox="0 0 200 200" className={`bowl ${className ?? ''}`} {...(label ? { role: 'img', 'aria-label': describeBowl(scores) } : { 'aria-hidden': true })}>
      <circle cx="100" cy="100" r="97" className="bowl-body" />
      <circle cx="100" cy="100" r="90.5" className="bowl-ring" strokeWidth="3.5" />
      <circle cx="100" cy="100" r="84.5" className="bowl-ring" strokeWidth="2" strokeDasharray="9 5.75" />
      <circle cx="100" cy="100" r="80" className="bowl-wall" />
      {empty ? (
        <circle cx="100" cy="100" r="44" className="bowl-well" />
      ) : (
        <>
          <clipPath id={clip}>
            <circle cx="100" cy="100" r={level} />
          </clipPath>
          <circle cx="100" cy="100" r={level} className="bowl-broth" fill={brothColour(broth ?? 5)} />
          <g clipPath={`url(#${clip})`}>
            {OIL.slice(0, Math.round(broth ?? 0)).map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={2.5 + (i % 3)} fill="#fff" opacity=".3" />
            ))}
            <g transform="translate(84 112) rotate(-28)" fill="none">
              {Array.from({ length: strands }, (_, i) => strands - i).map((i) => (
                <g key={i} strokeLinecap="round">
                  {['#cf9f45', '#fbe5a0'].map((colour, k) => (
                    <ellipse key={k} rx={i * 5.1} ry={i * 3.9} cx={(i % 2) * 2} stroke={colour} strokeWidth={k ? 2.8 : 4.8} />
                  ))}
                </g>
              ))}
            </g>
          </g>
          {bits >= 4 && <rect x="140" y="42" width="30" height="48" rx="2" transform="rotate(34 155 66)" className="bowl-nori" />}
          {bits >= 7 && <rect x="126" y="28" width="30" height="48" rx="2" transform="rotate(20 141 52)" className="bowl-nori" />}
          {egg !== undefined && egg >= 7 && <Egg at={EGGS[1]} score={egg} turn={-30} />}
          {egg !== undefined && <Egg at={EGGS[0]} score={egg} turn={28} />}
          {bits >= 6 && (
            <g transform="translate(128 130)">
              <circle r="15" fill="#fff" stroke="#fff" strokeWidth="5" strokeDasharray="5.2 2.65" strokeLinecap="round" />
              <path d={spiral} fill="none" stroke="#f0608c" strokeWidth="3.2" strokeLinecap="round" />
            </g>
          )}
          {SCALLIONS.slice(0, bits).map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="4" fill="#d9efb6" stroke="#3f8f4f" strokeWidth="2.4" />
          ))}
        </>
      )}
      {/* Chopsticks resting on the rim: they would come back. */}
      {wouldReturn !== undefined && wouldReturn >= 7 && (
        <g className="bowl-sticks" strokeLinecap="round">
          <path d="M22 186 116 124" strokeWidth="5" />
          <path d="M36 194 122 131" strokeWidth="5" />
        </g>
      )}
    </svg>
  )
}

/** What the bowl is made of, for the curious. */
export const BOWL_KEY = [
  ['Broth', 'colour of the soup, from pale to deep amber'],
  ['Noodles', 'one ring of noodles per point'],
  ['Egg', 'a runny orange yolk from 8, two halves from 7, a grey ring below 5'],
  ['Toppings', 'one slice of scallion per point, nori from 4, a fish cake from 6'],
  ['Portion', 'how high the soup comes'],
  ['Would return', 'chopsticks left on the rim from 7'],
]
