export interface ParsedGoogleMapsUrl {
  mapUrl: string;
  name?: string;
  address?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
}

function cleanText(value: string): string {
  return value
    .replace(/\+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeDecode(value: string): string {
  try {
    return cleanText(decodeURIComponent(value));
  } catch {
    return cleanText(value);
  }
}

function firstSearchValue(url: URL, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = url.searchParams.get(key);
    if (value) return safeDecode(value);
  }
  return undefined;
}

function isGoogleMapsUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  if (host === 'maps.app.goo.gl') return url.pathname.length > 1;
  if (host === 'goo.gl') return url.pathname.startsWith('/maps/');

  const googleHost = host.match(/^(?:(www|maps)\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/);
  if (!googleHost) return false;
  if (googleHost[1] === 'maps') return true;
  return url.pathname === '/maps' || url.pathname.startsWith('/maps/');
}

function splitPlaceText(value: string | undefined): Pick<ParsedGoogleMapsUrl, 'name' | 'address' | 'city'> {
  if (!value) return {};
  const parts = value.split(',').map(cleanText).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { name: parts[0] };
  return {
    name: parts[0],
    address: parts.slice(1, -1).join(', ') || parts[1],
    city: parts.at(-1),
  };
}

function validCoordinates(
  latitude: number,
  longitude: number,
): Pick<ParsedGoogleMapsUrl, 'latitude' | 'longitude'> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return {};
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return {};
  return { latitude, longitude };
}

function coordinatesFromQueryValue(value: string | undefined): Pick<ParsedGoogleMapsUrl, 'latitude' | 'longitude'> {
  const match = value?.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!match) return {};
  return validCoordinates(Number(match[1]), Number(match[2]));
}

function coordinatesFromPlaceData(url: URL): Pick<ParsedGoogleMapsUrl, 'latitude' | 'longitude'> {
  const match = `${url.pathname}${url.search}${url.hash}`
    .match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (!match) return {};
  return validCoordinates(Number(match[1]), Number(match[2]));
}

export function parseGoogleMapsUrl(input: string): ParsedGoogleMapsUrl | null {
  const mapUrl = input.trim();
  if (!mapUrl) return null;
  let url: URL;
  try {
    url = new URL(mapUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !isGoogleMapsUrl(url)) return null;

  const textFromQuery = firstSearchValue(url, ['query', 'q', 'daddr', 'destination']);
  const placePathMatch = url.pathname.match(/\/place\/([^/]+)/);
  const textFromPath = placePathMatch ? safeDecode(placePathMatch[1]) : undefined;
  const queryCoordinates = coordinatesFromQueryValue(textFromQuery);
  const coordinates = {
    ...queryCoordinates,
    ...coordinatesFromPlaceData(url),
  };
  const text = Object.keys(queryCoordinates).length > 0
    ? textFromPath
    : textFromQuery ?? textFromPath;

  return {
    mapUrl,
    ...splitPlaceText(text),
    ...coordinates,
  };
}
