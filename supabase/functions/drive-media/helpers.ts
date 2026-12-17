export type DriveMediaVariant = 'thumbnail' | 'preview' | 'original' | 'download' | 'watermark';

export function parseDriveMediaVariant(value: unknown): DriveMediaVariant {
  if (value === 'thumbnail' || value === 'original' || value === 'download' || value === 'watermark') {
    return value;
  }
  return 'preview';
}

/** Full-size originals must never be available through a public gallery bearer token. */
export function canServeDriveOriginal(variant: DriveMediaVariant, studioRequest: boolean): boolean {
  return variant !== 'original' || studioRequest;
}
