import type { FirestorePlace } from '../domain/firestore-model';

export async function loadPublicPlaces(): Promise<FirestorePlace[]> {
  if (import.meta.env.PUBLIC_E2E_FIXTURE === '1') {
    return (await import('./e2e-fixture')).e2ePlaces;
  }
  return (await import('../firebase/places')).listPublicPlaces();
}

export async function loadPublicPlace(id: string): Promise<FirestorePlace | null> {
  if (import.meta.env.PUBLIC_E2E_FIXTURE === '1') {
    return (await import('./e2e-fixture')).e2ePlaces.find((place) => place.id === id) ?? null;
  }
  return (await import('../firebase/places')).getPublicPlace(id);
}
