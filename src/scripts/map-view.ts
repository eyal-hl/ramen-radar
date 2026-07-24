import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import { markerClassForStatus, type MapPlace } from '../domain/map';

export type MapLocationState = 'loading' | 'success' | 'denied' | 'unavailable' | 'timeout' | 'unsupported';

export interface MapController {
  sync(visibleIds: string[]): void;
  resize(): void;
  fitAll(): void;
  focusMarker(placeId: string): void;
  locate(): void;
  select(placeId: string | null): void;
  destroy(): void;
}

interface MapOptions {
  onLocationState?: (state: MapLocationState) => void;
  onSelect?: (placeId: string) => void;
  onStatus?: (message: string) => void;
}

const statusLabels: Record<MapPlace['status'], string> = {
  visited: 'Visited',
  'want-to-visit': 'Want to visit',
  unavailable: 'Unavailable',
};

const statusGlyphs: Record<MapPlace['status'], string> = {
  visited: '✓',
  'want-to-visit': '+',
  unavailable: '–',
};

const defaultCenter = L.latLng(32.075, 34.795);

function mobileMap(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(max-width: 699px)').matches;
}

export function initializeDirectoryMap(
  initialPlaces: MapPlace[],
  target: HTMLElement,
  options: MapOptions = {},
): MapController {
  const element = target;
  const map = L.map(element, {
    scrollWheelZoom: false,
    zoomControl: false,
  }).setView(defaultCenter, 12);

  L.control.zoom({ position: 'topright' }).addTo(map);
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  tiles.on('tileerror', () => {
    options.onStatus?.('Map tiles are unavailable. Your places and location still work.');
  });

  const clusterGroup = L.markerClusterGroup({
    animate: false,
    disableClusteringAtZoom: 16,
    iconCreateFunction: (cluster) => {
      const count = cluster.getChildCount();
      return L.divIcon({
        className: 'map-cluster',
        html: `<span aria-hidden="true">${count}</span><span class="visually-hidden">${count} ramen places; zoom in</span>`,
        iconSize: L.point(48, 48),
      });
    },
    maxClusterRadius: 42,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
  }).addTo(map);
  const locationLayer = L.layerGroup().addTo(map);
  const markers = new Map<string, L.Marker>();
  let selectedId: string | null = null;
  let visibleIdKey = '';
  let visibleCoordinates: L.LatLngExpression[] = [];

  const decorateMarker = (id: string, marker: L.Marker) => {
    const markerElement = marker.getElement();
    markerElement?.setAttribute('data-map-marker', id);
    markerElement?.setAttribute('aria-pressed', String(selectedId === id));
    markerElement?.classList.toggle('is-selected', selectedId === id);
  };

  const selectedBottomPadding = () => {
    const shell = element.closest<HTMLElement>('.directory-map-shell');
    const sheet = shell?.querySelector<HTMLElement>('[data-map-place-sheet]');
    return (sheet?.getBoundingClientRect().height ?? 0) + (mobileMap() ? 32 : 24);
  };

  const keepSelectedVisible = (id: string, marker: L.Marker) => {
    requestAnimationFrame(() => {
      decorateMarker(id, marker);
      map.panInside(marker.getLatLng(), {
        animate: false,
        paddingTopLeft: L.point(24, mobileMap() ? 170 : 32),
        paddingBottomRight: L.point(24, selectedBottomPadding()),
      });
    });
  };

  const select = (placeId: string | null) => {
    selectedId = placeId;
    for (const [id, marker] of markers) decorateMarker(id, marker);
    if (!placeId) return;
    const marker = markers.get(placeId);
    if (marker) keepSelectedVisible(placeId, marker);
  };

  for (const place of initialPlaces) {
    const marker = L.marker([place.latitude, place.longitude], {
      icon: L.divIcon({
        className: `map-marker ${markerClassForStatus(place.status)}`,
        html: `<span class="map-marker__pin" aria-hidden="true"><span>${statusGlyphs[place.status]}</span></span>`,
        iconSize: [48, 52],
        iconAnchor: [24, 46],
      }),
      title: place.name,
      alt: `${place.name}, ${statusLabels[place.status]}`,
      keyboard: true,
      riseOnHover: true,
    });
    marker.on('add', () => decorateMarker(place.id, marker));
    marker.on('click', () => {
      select(place.id);
      options.onSelect?.(place.id);
    });
    markers.set(place.id, marker);
  }

  const fitCoordinates = () => {
    map.invalidateSize({ animate: false, pan: false });
    if (visibleCoordinates.length === 0) {
      map.setView(defaultCenter, 12, { animate: false });
      return;
    }
    const isMobile = mobileMap();
    if (visibleCoordinates.length === 1) {
      map.setView(visibleCoordinates[0], 15, { animate: false });
      return;
    }
    map.fitBounds(L.latLngBounds(visibleCoordinates), {
      animate: false,
      maxZoom: 15,
      paddingTopLeft: L.point(isMobile ? 24 : 48, isMobile ? 170 : 48),
      paddingBottomRight: L.point(isMobile ? 24 : 48, isMobile ? 32 : 48),
    });
  };

  const sync = (visibleIds: string[]) => {
    const visible = new Set(visibleIds);
    visibleCoordinates = [];
    for (const place of initialPlaces) {
      const marker = markers.get(place.id)!;
      if (visible.has(place.id)) {
        if (!clusterGroup.hasLayer(marker)) clusterGroup.addLayer(marker);
        visibleCoordinates.push([place.latitude, place.longitude]);
      } else if (clusterGroup.hasLayer(marker)) {
        clusterGroup.removeLayer(marker);
      }
    }
    const nextKey = [...visible].sort().join('|');
    if (nextKey !== visibleIdKey) {
      visibleIdKey = nextKey;
      fitCoordinates();
    }
    if (selectedId && !visible.has(selectedId)) {
      selectedId = null;
    }
  };

  map.on('locationfound', (event: L.LocationEvent) => {
    locationLayer.clearLayers();
    L.circle(event.latlng, {
      className: 'map-user-accuracy',
      color: '#2369b5',
      fillColor: '#5fa8f5',
      fillOpacity: 0.12,
      interactive: false,
      radius: Math.max(event.accuracy, 20),
      weight: 1,
    }).addTo(locationLayer);
    const location = L.circleMarker(event.latlng, {
      className: 'map-user-location',
      color: '#fff',
      fillColor: '#2376d3',
      fillOpacity: 1,
      radius: 9,
      weight: 4,
    }).addTo(locationLayer);
    location.getElement()?.setAttribute('data-user-location', '');
    map.setView(event.latlng, Math.max(map.getZoom(), 15), { animate: false });
    options.onLocationState?.('success');
  });

  map.on('locationerror', (event: L.ErrorEvent & { code?: number }) => {
    const state = event.code === 1
      ? 'denied'
      : event.code === 3
        ? 'timeout'
        : 'unavailable';
    options.onLocationState?.(state);
  });

  const locate = () => {
    if (!navigator.geolocation) {
      options.onLocationState?.('unsupported');
      return;
    }
    options.onLocationState?.('loading');
    map.locate({
      enableHighAccuracy: true,
      maximumAge: 60_000,
      setView: false,
      timeout: 10_000,
      watch: false,
    });
  };

  return {
    sync,
    resize: () => map.invalidateSize({ animate: false, pan: false }),
    fitAll: fitCoordinates,
    focusMarker: (placeId) => markers.get(placeId)?.getElement()?.focus(),
    locate,
    select,
    destroy: () => {
      map.stopLocate();
      map.remove();
    },
  };
}
