import { describe, expect, it } from 'vitest';
import { parseGoogleMapsUrl } from './google-maps';

describe('parseGoogleMapsUrl', () => {
  it('derives name, address, city, and coordinates from an official coordinate query', () => {
    expect(parseGoogleMapsUrl('https://www.google.com/maps/search/?api=1&query=32.064139%2C34.771453')).toMatchObject({
      latitude: 32.064139,
      longitude: 34.771453,
    });
  });

  it('derives place text without mistaking the map viewport center for the place', () => {
    expect(parseGoogleMapsUrl('https://www.google.com/maps/search/?api=1&query=Men%20Tenten%20Ramen%20Bar%2C%20Nahalat%20Binyamin%2057%2C%20Tel%20Aviv-Yafo&center=32.064139,34.771453')).toMatchObject({
      name: 'Men Tenten Ramen Bar',
      address: 'Nahalat Binyamin 57',
      city: 'Tel Aviv-Yafo',
      latitude: undefined,
      longitude: undefined,
    });
  });

  it('does not treat the undocumented @ viewport in a place URL as its pin', () => {
    expect(parseGoogleMapsUrl('https://www.google.com/maps/place/Koko+Neko/@32.056312,34.7674514,17z')).toMatchObject({
      name: 'Koko Neko',
      latitude: undefined,
      longitude: undefined,
    });
  });

  it('prefers the place coordinates embedded in a long Maps URL over its viewport', () => {
    expect(parseGoogleMapsUrl('https://www.google.com/maps/place/Koko+Neko/@32.056312,34.7674514,17z/data=!4m6!3m5!1s0x0:0x0!8m2!3d32.056912!4d34.768102')).toMatchObject({
      name: 'Koko Neko',
      latitude: 32.056912,
      longitude: 34.768102,
    });
  });

  it('rejects non-Google URLs instead of treating every valid URL as a Maps link', () => {
    expect(parseGoogleMapsUrl('https://example.com/32.07,34.81')).toBeNull();
  });

  it('returns null for invalid URLs', () => {
    expect(parseGoogleMapsUrl('not a url')).toBeNull();
  });
});
