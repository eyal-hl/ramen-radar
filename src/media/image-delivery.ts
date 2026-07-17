const cloudinaryUploadMarker = '/image/upload/';
const responsiveWidths = [480, 720, 1100] as const;

export type ResponsiveImageSources = {
  src: string;
  srcSet?: string;
};

function isCloudinaryUploadUrl(source: string) {
  try {
    const url = new URL(source);
    if (url.hostname !== 'res.cloudinary.com' || !url.pathname.includes(cloudinaryUploadMarker)) return false;

    const firstSegmentAfterUpload = url.pathname.split(cloudinaryUploadMarker)[1]?.split('/')[0] ?? '';
    const hasExistingTransform = /^[a-z]{1,4}_[^/]+(?:,[a-z]{1,4}_[^/]+)*$/i.test(firstSegmentAfterUpload);
    const isSignedDelivery = firstSegmentAfterUpload.startsWith('s--');
    return !hasExistingTransform && !isSignedDelivery;
  } catch {
    return false;
  }
}

function transformedCloudinarySource(source: string, width: number) {
  const markerIndex = source.indexOf(cloudinaryUploadMarker);
  const insertionIndex = markerIndex + cloudinaryUploadMarker.length;
  const transform = `f_auto,q_auto,w_${width},c_limit/`;
  return `${source.slice(0, insertionIndex)}${transform}${source.slice(insertionIndex)}`;
}

export function responsiveImageSources(source: string): ResponsiveImageSources {
  if (!isCloudinaryUploadUrl(source)) return { src: source, srcSet: undefined };

  const sources = responsiveWidths.map((width) => ({
    url: transformedCloudinarySource(source, width),
    width,
  }));
  return {
    src: sources.at(-1)!.url,
    srcSet: sources.map(({ url, width }) => `${url} ${width}w`).join(', '),
  };
}
