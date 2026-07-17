import { describe, expect, it } from 'vitest';
import type { Visit } from './place-schema';
import { appendVisitPhoto } from './visit-photos';

const photo = (index: number) => ({
  src: `https://images.example.com/ramen-${index}.jpg`,
  alt: `Ramen photo ${index}`,
});

const visitWithPhotos = (count: number): Visit => ({
  id: 'ramen-night',
  date: '2026-07-17',
  dishes: [],
  reviews: [],
  photos: Array.from({ length: count }, (_, index) => photo(index + 1)),
});

describe('appendVisitPhoto', () => {
  it('adds a tenth photo but leaves the current visit unchanged at the cap', () => {
    const ninePhotos = visitWithPhotos(9);
    const tenPhotos = appendVisitPhoto(ninePhotos, photo(10));
    const afterConcurrentEdit = appendVisitPhoto(tenPhotos, photo(11));

    expect(tenPhotos.photos).toHaveLength(10);
    expect(afterConcurrentEdit).toBe(tenPhotos);
  });
});
