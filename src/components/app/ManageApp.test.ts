// @vitest-environment happy-dom

import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';
import type { FirestorePlace } from '../../domain/firestore-model';

const firebaseMocks = vi.hoisted(() => ({
  observeUser: vi.fn(),
  isApprovedEditor: vi.fn(),
  listEditorPlaces: vi.fn(),
  savePlace: vi.fn(),
}));

vi.mock('../../firebase/auth', () => ({
  observeUser: firebaseMocks.observeUser,
  signInWithGoogle: vi.fn(),
  signOutUser: vi.fn(),
}));

vi.mock('../../firebase/places', () => ({
  isApprovedEditor: firebaseMocks.isApprovedEditor,
  listEditorPlaces: firebaseMocks.listEditorPlaces,
  savePlace: firebaseMocks.savePlace,
}));

vi.mock('../../media/cloudinary', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../media/cloudinary')>();
  return {
    ...actual,
    readCloudinaryConfig: () => ({ cloudName: 'ramen-radar', uploadPreset: 'test-preset' }),
  };
});

import ManageApp from './ManageApp';

const editor = { uid: 'approved-editor', email: 'editor@example.com' } as User;

const place: FirestorePlace = {
  id: 'men-tenten',
  fictional: false,
  name: 'Men Tenten',
  description: 'A focused ramen counter.',
  status: 'want-to-visit',
  addedAt: '2026-07-17',
  location: {
    address: '1 Ramen Street',
    city: 'Tel Aviv',
    latitude: 32.0853,
    longitude: 34.7818,
    mapUrl: 'https://maps.google.com/?q=men-tenten',
  },
  links: {},
  priceRange: '$$',
  currency: 'ILS',
  ramenStyles: [],
  dietaryOptions: [],
  tags: [],
  coverImage: {
    src: '/images/places/unvisited/placeholder.svg',
    alt: 'A bowl of ramen',
  },
  gallery: [],
  visits: [],
  archived: false,
};

function buttonWithText(container: HTMLElement, text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find(({ textContent }) => textContent?.includes(text));
  if (!button) throw new Error(`Could not find the ${text} button.`);
  return button;
}

async function renderSignedInEditor(): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.append(container);

  await act(async () => {
    render(h(ManageApp, {}), container);
  });
  for (let tick = 0; tick < 4; tick += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  }
  await act(async () => {
    buttonWithText(container, place.name).click();
    await Promise.resolve();
  });

  return container;
}

describe('ManageApp mobile editor', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: true,
      media: '(max-width: 699px)',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    firebaseMocks.observeUser.mockImplementation((onChange: (user: User | null) => void) => {
      onChange(editor);
      return () => undefined;
    });
    firebaseMocks.isApprovedEditor.mockResolvedValue(true);
    firebaseMocks.listEditorPlaces.mockResolvedValue([place]);
    firebaseMocks.savePlace.mockImplementation(async (candidate: FirestorePlace) => ({
      ...candidate,
      updatedAt: '2026-07-17T12:00:00.000Z',
    }));
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('saves the active mobile section even when a required control in a CSS-hidden section is invalid', async () => {
    const container = await renderSignedInEditor();
    const form = container.querySelector<HTMLFormElement>('form.manage-editor');
    const nameInput = [...container.querySelectorAll<HTMLLabelElement>('label.manage-field')]
      .find((field) => field.querySelector('span')?.textContent === 'Name')
      ?.querySelector<HTMLInputElement>('input');
    const basicsPanel = container.querySelector<HTMLElement>('[data-manage-section="basics"]');
    const classificationPanel = container.querySelector<HTMLElement>('[data-manage-section="classification"]');
    const classificationButton = container.querySelector<HTMLButtonElement>('[aria-controls="manage-section-classification"]');

    expect(form).not.toBeNull();
    expect(nameInput).not.toBeNull();
    if (!classificationButton) throw new Error('Could not find the Classification section button.');
    await act(() => classificationButton.click());
    expect(basicsPanel?.className).not.toContain('is-active');
    expect(classificationPanel?.className).toContain('is-active');

    // On a phone, the inactive basics panel is `display: none`; native validation must not let it block this save.
    nameInput?.setCustomValidity('A stale validation error from the hidden panel.');
    expect(form?.checkValidity()).toBe(true);

    await act(async () => {
      buttonWithText(container, 'Save place').click();
      await Promise.resolve();
    });

    expect(firebaseMocks.savePlace).toHaveBeenCalledOnce();
  });

  it('makes the 10-photo visit limit clear before another photo can be added', async () => {
    firebaseMocks.listEditorPlaces.mockResolvedValue([{
      ...place,
      status: 'visited',
      visits: [{
        id: 'ramen-night',
        date: '2026-07-17',
        dishes: [],
        reviews: [],
        photos: Array.from({ length: 10 }, (_, index) => ({
          src: `https://images.example.com/ramen-${index + 1}.jpg`,
          alt: `Ramen photo ${index + 1}`,
        })),
      }],
    }]);
    const container = await renderSignedInEditor();
    const visitsButton = container.querySelector<HTMLButtonElement>('[aria-controls="manage-section-visits"]');
    if (!visitsButton) throw new Error('Could not find the Visit history section button.');

    await act(() => visitsButton.click());

    expect(container.textContent).toContain('10 of 10 photos added');
    expect(container.textContent).toContain('Maximum of 10 photos reached');
    expect(container.querySelector('.visit-editor .image-upload-control')).toBeNull();
  });

  it('requires confirmed coordinates instead of silently assigning the legacy fallback', async () => {
    const container = await renderSignedInEditor();

    await act(() => buttonWithText(container, 'Add place').click());
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) throw new Error('Could not find the new-place dialog.');
    const mapsUrl = dialog.querySelector<HTMLInputElement>('input[type="url"]');
    if (!mapsUrl) throw new Error('Could not find the Google Maps URL field.');

    await act(() => {
      mapsUrl.value = 'https://www.google.com/maps/place/Kura/@32.07,34.81,17z';
      mapsUrl.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const latitude = [...dialog.querySelectorAll<HTMLLabelElement>('label.manage-field')]
      .find((field) => field.querySelector('span')?.textContent === 'Latitude')
      ?.querySelector<HTMLInputElement>('input');
    const longitude = [...dialog.querySelectorAll<HTMLLabelElement>('label.manage-field')]
      .find((field) => field.querySelector('span')?.textContent === 'Longitude')
      ?.querySelector<HTMLInputElement>('input');
    const start = buttonWithText(dialog, 'Start place');

    expect(latitude).toBeDefined();
    expect(longitude).toBeDefined();
    expect(start.disabled).toBe(true);

    await act(() => {
      if (!latitude || !longitude) return;
      latitude.value = '32.0767083';
      latitude.dispatchEvent(new Event('input', { bubbles: true }));
      longitude.value = '34.8144951';
      longitude.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(start.disabled).toBe(false);
  });
});
