// Runs the real Worker with a real (local, temporary) database and photo bucket.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestHarness } from 'wrangler'
import type { Activity, Person, Place, Site } from '../shared/types'

const server = createTestHarness({
  workers: [{ configPath: './test/wrangler.test.jsonc', secrets: { DEV_LOGIN: 'true', OWNER_EMAILS: 'Noa.Owner@gmail.com' } }],
})
let origin = ''
beforeAll(async () => {
  origin = (await server.listen()).url.origin.replace('127.0.0.1', 'localhost')
  await server.getWorker().applyD1Migrations('DB' as never)
}, 90_000)
afterAll(() => server.close())

let calls = 0
async function send(cookie: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  // The test client's own FormData is not this one, so a form is sent as the bytes a browser would send.
  const form = body instanceof FormData ? new Response(body) : null
  return server.fetch(`${origin}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      Origin: origin,
      ...(cookie && { Cookie: cookie }),
      ...(!form && body !== undefined && { 'Content-Type': 'application/json' }),
      ...(form && { 'Content-Type': form.headers.get('Content-Type')! }),
      'CF-Connecting-IP': `198.51.100.${calls++ % 250}`, // spread out, so the limits don't stop the tests
      ...headers,
    },
    body: (body === undefined ? undefined : form ? await form.arrayBuffer() : JSON.stringify(body)) as never,
  })
}
async function act(cookie: string, name: string, args: unknown = {}) {
  const res = await send(cookie, 'POST', `/api/do/${name}`, args)
  return { status: res.status, body: (await res.json()) as any }
}
async function signIn(email: string) {
  const res = await send('', 'POST', '/api/auth/dev', { email })
  return { status: res.status, cookie: res.headers.get('Set-Cookie')?.split(';')[0] ?? '', header: res.headers.get('Set-Cookie') }
}
const site = async (cookie = '') => (await (await send(cookie, 'GET', '/api/site')).json()) as Site
const place = async (id: string) => (await act('', 'get_place', { place: id })).body as Place
const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: 'image/jpeg' })

let noa = ''
let dan = ''
let visit = ''

describe('signing in', () => {
  it('lets in the owner, and nobody who was not added', async () => {
    expect((await signIn('stranger@example.com')).status).toBe(403)
    const r = await signIn('noaowner@gmail.com') // the same Gmail account, different dots
    expect(r.status).toBe(200)
    expect(r.header).toMatch(/HttpOnly/i)
    noa = r.cookie
    expect((await site(noa)).me?.role).toBe('owner')
  })
  it('refuses forged Google sign-ins and requests from other websites', async () => {
    expect((await send('', 'POST', '/api/auth/google', { credential: 'a.b.c' })).status).toBeGreaterThanOrEqual(400)
    const other = await send(noa, 'POST', '/api/do/add_place', { name: 'Evil' }, { Origin: 'https://evil.example.com' })
    expect(other.status).toBe(403)
  })
  it('never offers the testing sign-in on a public address', async () => {
    const res = await server.fetch('https://ramen.example.com/api/auth/dev', {
      method: 'POST',
      headers: { Origin: 'https://ramen.example.com' },
      body: JSON.stringify({ email: 'noaowner@gmail.com' }),
    })
    expect(res.status).toBe(404)
  })
})

describe('people', () => {
  it('lets an owner add someone, who can then sign in but not manage people', async () => {
    expect((await act(noa, 'add_person', { name: 'Dan', email: 'dan@example.com' })).status).toBe(200)
    expect((await act(noa, 'add_person', { name: 'Dan 2', email: 'DAN@example.com' })).status).toBe(409)
    dan = (await signIn('dan@example.com')).cookie
    expect((await act(dan, 'add_person', { name: 'Eve', email: 'eve@example.com' })).status).toBe(403)
  })
  it('gives a name that already has reviews a way to sign in', async () => {
    await act(noa, 'add_person', { name: 'אסף' })
    await act(noa, 'update_person', { person: 'אסף', email: 'asaf@example.com' })
    const asaf = await signIn('asaf@example.com')
    expect((await site(asaf.cookie)).me?.name).toBe('אסף')
    // Clearing the address signs them out at once.
    await act(noa, 'update_person', { person: 'אסף', email: null })
    expect((await site(asaf.cookie)).me).toBeNull()
    expect((await signIn('asaf@example.com')).status).toBe(403)
  })
  it('never leaves the site without its owner', async () => {
    expect((await act(noa, 'remove_person', { person: 'me' })).status).toBe(400)
    await act(noa, 'update_person', { person: 'Dan', role: 'owner' })
    expect((await act(dan, 'remove_person', { person: 'noaowner' })).status).toBe(400)
    expect((await act(dan, 'update_person', { person: 'noaowner', role: 'member' })).status).toBe(400)
    await act(noa, 'update_person', { person: 'Dan', role: 'member' })
  })
  it('hides emails from visitors', async () => {
    expect((await act('', 'list_people')).status).toBe(401)
    expect(JSON.stringify(await site())).not.toContain('@')
  })
})

describe('places, visits and reviews', () => {
  it('keeps visitors to reading', async () => {
    expect((await act('', 'add_place', { name: 'X' })).status).toBe(401)
    expect((await send('', 'GET', '/api/site')).status).toBe(200)
  })
  it('adds places, also with only a Hebrew name', async () => {
    const r = await act(dan, 'add_place', { name: 'Torii Asian Kitchen', city: "Giv'atayim", address: 'Katzenelson 62', tags: ['Asian'] })
    expect(r.body.place).toBe('torii-asian-kitchen')
    expect((await place('torii-asian-kitchen')).city).toBe('Givatayim')
    expect((await act(dan, 'add_place', { name: 'torii asian kitchen' })).status).toBe(409)
    const hebrew = await act(dan, 'add_place', { name: 'מן טן טן' })
    expect((await place(hebrew.body.place)).name).toBe('מן טן טן')
  })
  it('keeps how strongly a place was recommended', async () => {
    const r = await act(dan, 'add_place', { name: 'Must Go Ramen', city: 'Tel Aviv', recommendation: 4 })
    expect((await place(r.body.place)).recommendation).toBe(4)
    const wishes = (await act(dan, 'list_places', { visited: false })).body
    expect(wishes[0]).toMatchObject({ name: 'Must Go Ramen', recommendation: 'Must go' })
    await act(dan, 'update_place', { place: r.body.place, recommendation: null })
    expect((await place(r.body.place)).recommendation).toBe(null)
    expect((await act(dan, 'add_place', { name: 'Too Keen', recommendation: 5 })).status).toBe(400)
    const avoid = await act(dan, 'add_place', { name: 'Skip This Ramen', recommendation: 0 })
    expect((await place(avoid.body.place)).recommendation).toBe(0)
    const all = (await act(dan, 'list_places', { visited: false })).body
    expect(all.at(-1)).toMatchObject({ name: 'Skip This Ramen', recommendation: 'Avoid' })
  })
  it('lists what to order, strongest recommendation first', async () => {
    const r = await act(dan, 'add_place', {
      name: 'Meal Test Ramen',
      meals: [
        { name: 'Gyoza', recommendation: 1 },
        { name: 'Black garlic tonkotsu', recommendation: 4, price: 68, notes: 'Extra egg' },
        { name: 'Shoyu' },
      ],
    })
    expect(r.status).toBe(200)
    expect((await place(r.body.place)).meals).toEqual([
      { name: 'Black garlic tonkotsu', recommendation: 4, price: 68, notes: 'Extra egg' },
      { name: 'Shoyu', recommendation: 2 },
      { name: 'Gyoza', recommendation: 1 },
    ])
    const listed = (await act(dan, 'list_places', { search: 'garlic' })).body
    expect(listed[0].what_to_order[0]).toBe('Black garlic tonkotsu (must order)')
  })
  it('refuses links that could run scripts', async () => {
    expect((await act(dan, 'add_place', { name: 'Bad', website: 'javascript:alert(1)' })).status).toBe(400)
  })
  it('scores by review, leaving out what nobody scored', async () => {
    const r = await act(dan, 'add_visit', {
      place: 'torii', date: '2026-07-24', dishes: [{ name: 'Shoyu' }],
      reviews: [
        { person: 'me', scores: { broth: 10, noodles: 5, egg: null } },
        { person: 'אסף', scores: { broth: 2 }, notes: 'מתוק מדי' },
      ],
    })
    visit = r.body.visit
    const p = await place('torii-asian-kitchen')
    expect(p.visits[0].reviews.map((x) => x.score).sort()).toEqual([2, 7.5])
    expect(p.score).toBe(4.75)
    expect(p.scores).toEqual({ broth: 6, noodles: 5 })
    expect(p.rank).toBe(1)
  })
  it('keeps a price for each dish', async () => {
    const r = await act(dan, 'update_visit', { visit, dishes: [{ name: 'Shoyu', price: 58 }, { name: 'Tantanmen', price: 64.499 }, { name: 'Gyoza' }] })
    expect(r.status).toBe(200)
    const v = (await place('torii-asian-kitchen')).visits[0]
    expect(v.dishes).toEqual([{ name: 'Shoyu', price: 58 }, { name: 'Tantanmen', price: 64.5 }, { name: 'Gyoza' }])
    expect((await act(dan, 'update_visit', { visit, dishes: [{ name: 'Shoyu', price: -3 }] })).status).toBe(400)
  })
  it('replaces a review instead of adding a second one', async () => {
    await act(dan, 'save_review', { visit, scores: { broth: 4 } })
    const p = await place('torii-asian-kitchen')
    expect(p.visits[0].reviews).toHaveLength(2)
    expect(p.score).toBe(3)
  })
  it('refuses impossible scores, empty reviews and visits in the future', async () => {
    expect((await act(dan, 'save_review', { visit, scores: { broth: 11 } })).status).toBe(400)
    expect((await act(dan, 'save_review', { visit, scores: {} })).status).toBe(400)
    expect((await act(dan, 'add_visit', { place: 'torii', date: '2999-01-01' })).status).toBe(400)
  })
  it('changes only what was given, and null clears', async () => {
    await act(dan, 'update_place', { place: 'torii', phone: '03-1234567' })
    await act(dan, 'update_place', { place: 'torii', address: null })
    const p = await place('torii-asian-kitchen')
    expect([p.phone, p.address, p.tags]).toEqual(['03-1234567', null, ['Asian']])
  })
  it('brings back what was deleted, with everything in it', async () => {
    await act(dan, 'delete_place', { place: 'torii' })
    expect((await site()).places.some((p) => p.id === 'torii-asian-kitchen')).toBe(false)
    const log = (await act(dan, 'list_activity')).body as Activity[]
    expect(log[0]).toMatchObject({ person: 'Dan', did: 'deleted Torii Asian Kitchen', canRestore: true })
    await act(dan, 'restore', { type: 'place', id: 'torii-asian-kitchen' })
    expect((await place('torii-asian-kitchen')).visits[0].reviews).toHaveLength(2)
  })
  it('keeps the reviews of someone who was removed', async () => {
    await act(noa, 'remove_person', { person: 'אסף' })
    expect((await place('torii-asian-kitchen')).visits[0].reviews.map((r) => r.person)).toContain('אסף')
    expect(((await act(noa, 'list_people')).body as Person[]).map((p) => p.name)).not.toContain('אסף')
  })
})

describe('photos', () => {
  const upload = async (cookie: string, fields: Record<string, string | Blob>) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.set(k, v)
    const res = await send(cookie, 'POST', '/api/photos', form)
    return { status: res.status, body: (await res.json()) as any }
  }
  it('stores photos of places and of visits, apart', async () => {
    const a = await upload(dan, { file: jpeg, thumb: jpeg, place: 'torii-asian-kitchen' })
    const b = await upload(dan, { file: jpeg, visit, caption: '"ראמן"' })
    expect([a.status, b.status]).toEqual([201, 201])
    const p = await place('torii-asian-kitchen')
    expect(p.photos.map((f) => f.id)).toEqual([a.body.photo])
    expect(p.visits[0].photos[0]).toMatchObject({ id: b.body.photo, caption: '"ראמן"' })
    expect(p.coverId).toBe(a.body.photo)
    await act(dan, 'update_place', { place: 'torii', coverPhoto: b.body.photo })
    expect((await place('torii-asian-kitchen')).coverId).toBe(b.body.photo)

    const shown = await send('', 'GET', `/photos/${a.body.photo}/thumb`)
    expect([shown.status, shown.headers.get('Content-Type')]).toEqual([200, 'image/jpeg'])
    await act(dan, 'delete_photo', { photo: a.body.photo })
    expect((await send('', 'GET', `/photos/${a.body.photo}/full`)).status).toBe(404)
  })
  it('refuses visitors, and files that only claim to be photos', async () => {
    expect((await upload('', { file: jpeg, place: 'torii' })).status).toBe(401)
    const svg = new Blob(['<svg onload="alert(1)"/>'], { type: 'image/png' })
    expect((await upload(dan, { file: svg, place: 'torii' })).status).toBe(400)
  })
})

describe('assistants', () => {
  let key = ''
  async function mcp(method: string, params: unknown = {}, token = key) {
    const res = await send('', 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method, params }, {
      Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream',
    })
    const raw = await res.text()
    const json = raw.startsWith('{') ? raw : (raw.match(/^data: (.*)$/m)?.[1] ?? '{}')
    return { status: res.status, body: JSON.parse(json) }
  }
  const init = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }
  const tool = async (name: string, args: unknown = {}) => {
    const { body } = await mcp('tools/call', { name, arguments: args })
    return { error: !!body.result?.isError, text: body.result?.content?.[0]?.text as string }
  }

  it('asks for a sign-in', async () => {
    expect((await mcp('initialize', init, 'nope')).status).toBe(401)
    expect((await mcp('initialize', init, noa.split('=')[1])).status).toBe(401) // a website session is not a key
  })
  it('offers every action of the site', async () => {
    key = ((await (await send(noa, 'POST', '/api/keys', { label: 'Test' })).json()) as any).token
    expect((await mcp('initialize', init)).body.result.serverInfo.name).toBe('ramen-radar')
    const offered = (await mcp('tools/list')).body.result.tools.map((t: any) => t.name).sort()
    const written = [...readFileSync('worker/actions.ts', 'utf8').matchAll(/^ {4}name: '(\w+)'/gm)].map((m) => m[1]).sort()
    expect(offered).toEqual(written)
    expect(offered.length).toBeGreaterThan(15)
  })
  it('adds a place and a visit, and says so in the activity', async () => {
    expect((await tool('add_place', { name: 'Koko Neko', city: 'Tel Aviv-Yafo' })).error).toBe(false)
    expect((await tool('add_visit', { place: 'koko', reviews: [{ person: 'Dan', scores: { broth: 9 } }] })).error).toBe(false)
    const [last] = (await act(noa, 'list_activity')).body as Activity[]
    expect(last).toMatchObject({ via: 'assistant', did: 'logged a visit to Koko Neko' })
    const wrong = await tool('get_place', { place: 'nowhere' })
    expect(wrong).toEqual({ error: true, text: 'There is no place called "nowhere".' })
  })
  it('does not give members the owner tools', async () => {
    key = ((await (await send(dan, 'POST', '/api/keys', { label: 'Test' })).json()) as any).token
    const offered = (await mcp('tools/list')).body.result.tools.map((t: any) => t.name)
    expect(offered).toContain('add_place')
    expect(offered).not.toContain('add_person')
  })
  it('stops working the moment the person is removed', async () => {
    await act(noa, 'remove_person', { person: 'Dan' })
    expect((await mcp('tools/list')).status).toBe(401)
    expect((await site(dan)).me).toBeNull()
  })
})
