import { MAX_VISIT_PHOTOS, type Visit } from './place-schema';

export function appendVisitPhoto(visit: Visit, photo: Visit['photos'][number]): Visit {
  if (visit.photos.length >= MAX_VISIT_PHOTOS) return visit;
  return { ...visit, photos: [...visit.photos, photo] };
}

export function appendPhotoToVisit(
  visits: Visit[],
  visitId: string,
  photo: Visit['photos'][number],
): Visit[] {
  const index = visits.findIndex((visit) => visit.id === visitId);
  if (index === -1) return visits;

  const updatedVisit = appendVisitPhoto(visits[index], photo);
  if (updatedVisit === visits[index]) return visits;

  return visits.map((visit, currentIndex) => currentIndex === index ? updatedVisit : visit);
}
