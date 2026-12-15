import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import type { Site } from '../shared/types'
import { oneDecimal } from './data'
import { useTitle } from './ui'

const HOME: L.LatLngTuple = [32.075, 34.795]

function startMap(el: HTMLElement, zoom = 13) {
  const map = L.map(el, { zoomControl: false }).setView(HOME, zoom)
  L.control.zoom({ position: 'bottomright' }).addTo(map)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map)
  return map
}

const pinIcon = (text: string, kind: string) => L.divIcon({ className: `pin ${kind}`, html: `<span>${text}</span>`, iconSize: [42, 42], iconAnchor: [21, 21] })

export default function MapPage({ site }: { site: Site }) {
  useTitle('Map')
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map>(null)
  const [, go] = useLocation()
  const [problem, setProblem] = useState('')
  const pinned = site.places.filter((p) => p.lat !== null && p.lng !== null)
  const missing = site.places.length - pinned.length

  useEffect(() => {
    const m = startMap(el.current!)
    map.current = m
    if (pinned.length) m.fitBounds(L.latLngBounds(pinned.map((p) => [p.lat!, p.lng!])), { padding: [50, 50], maxZoom: 15 })
    return () => void m.remove()
  }, [])

  useEffect(() => {
    const layer = L.layerGroup().addTo(map.current!)
    for (const p of pinned) {
      const about = p.closed ? 'closed' : p.score !== null ? oneDecimal(p.score) : 'not tried yet'
      const marker = L.marker([p.lat!, p.lng!], {
        icon: pinIcon(p.score !== null ? oneDecimal(p.score) : '', p.closed ? 'shut' : p.score !== null ? 'tried' : 'wish'),
        title: `${p.name}, ${about}`,
        alt: `${p.name}, ${about}`,
        riseOnHover: true,
        zIndexOffset: p.rank === 1 ? 500 : 0,
      })
      const label = document.createElement('bdi')
      label.textContent = p.name
      marker.bindTooltip(label, { direction: 'top', offset: [0, -18], className: 'pin-name' })
      marker.on('click', () => go(`/place/${p.id}`)).addTo(layer)
    }
    return () => void layer.remove()
  }, [site.places])

  function nearMe() {
    setProblem('')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const at: L.LatLngTuple = [coords.latitude, coords.longitude]
        L.circleMarker(at, { radius: 9, color: '#fff', weight: 3, fillColor: '#f0608c', fillOpacity: 1 }).bindTooltip('You are here').addTo(map.current!)
        map.current!.setView(at, 15)
      },
      () => setProblem('Your location isn’t available. Allow it for this site in the browser, then try again.'),
      { timeout: 10_000 },
    )
  }

  return (
    <main className="map-page">
      <h1 className="unseen">Map</h1>
      <div ref={el} className="map" />
      <div className="map-tools">
        <button className="button" onClick={nearMe}>Near me</button>
        <p className="map-key"><i className="tried" /> Tried <i className="wish" /> Still to try</p>
        {missing > 0 && <p>{missing} without a pin. Edit the place to add one.</p>}
        {problem && <p role="alert">{problem}</p>}
      </div>
    </main>
  )
}

/** A small map for choosing one spot. */
export function PinMap({ pin, onMove }: { pin: { lat: number; lng: number } | null; onMove: (pin: { lat: number; lng: number }) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map>(null)
  const marker = useRef<L.Marker>(null)
  const move = useRef(onMove)
  move.current = onMove

  useEffect(() => {
    const m = startMap(el.current!, 12)
    map.current = m
    m.on('click', (e) => move.current({ lat: e.latlng.lat, lng: e.latlng.lng }))
    return () => {
      m.remove()
      marker.current = null
    }
  }, [])

  useEffect(() => {
    if (!pin) return
    if (!marker.current) {
      const made = L.marker(pin, { icon: pinIcon('', 'wish'), draggable: true, title: 'The place', alt: 'The place' }).addTo(map.current!)
      made.on('dragend', () => {
        const { lat, lng } = made.getLatLng()
        move.current({ lat, lng })
      })
      marker.current = made
      map.current!.setView(pin, 16)
    } else {
      marker.current.setLatLng(pin)
      if (!map.current!.getBounds().contains(pin)) map.current!.setView(pin, 16)
    }
  }, [pin])

  return <div ref={el} className="pin-map" />
}
