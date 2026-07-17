import { describe, expect, it } from 'vitest';
import { responsiveImageSources } from './image-delivery';

describe('responsiveImageSources', () => {
  it('creates capped, automatically optimized Cloudinary sources at sensible display widths', () => {
    const source = 'https://res.cloudinary.com/ramen-radar/image/upload/v1710000000/ramen/cover.jpg';

    expect(responsiveImageSources(source)).toEqual({
      src: 'https://res.cloudinary.com/ramen-radar/image/upload/f_auto,q_auto,w_1100,c_limit/v1710000000/ramen/cover.jpg',
      srcSet: [
        'https://res.cloudinary.com/ramen-radar/image/upload/f_auto,q_auto,w_480,c_limit/v1710000000/ramen/cover.jpg 480w',
        'https://res.cloudinary.com/ramen-radar/image/upload/f_auto,q_auto,w_720,c_limit/v1710000000/ramen/cover.jpg 720w',
        'https://res.cloudinary.com/ramen-radar/image/upload/f_auto,q_auto,w_1100,c_limit/v1710000000/ramen/cover.jpg 1100w',
      ].join(', '),
    });
  });

  it('leaves non-Cloudinary and repository image sources untouched', () => {
    expect(responsiveImageSources('https://images.example.com/ramen/cover.jpg')).toEqual({
      src: 'https://images.example.com/ramen/cover.jpg',
      srcSet: undefined,
    });
    expect(responsiveImageSources('/images/places/men-tenten-ramen-bar/cover.jpg')).toEqual({
      src: '/images/places/men-tenten-ramen-bar/cover.jpg',
      srcSet: undefined,
    });
  });

  it('does not add a conflicting srcset to an already-transformed Cloudinary URL', () => {
    const source = 'https://res.cloudinary.com/ramen-radar/image/upload/c_fill,w_200,h_200/v1710000000/ramen/cover.jpg';

    expect(responsiveImageSources(source)).toEqual({ src: source, srcSet: undefined });
  });

  it('leaves signed Cloudinary delivery URLs intact', () => {
    const source = 'https://res.cloudinary.com/ramen-radar/image/upload/s--abc123--/v1710000000/ramen/cover.jpg';

    expect(responsiveImageSources(source)).toEqual({ src: source, srcSet: undefined });
  });
});
