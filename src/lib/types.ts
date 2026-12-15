export type EventStatus = 'upcoming' | 'live' | 'processing' | 'delivered' | 'archived';

export interface LensEvent {
  id: string;
  name: string;
  type: string;
  date: string;
  venue: string;
  clientName: string;
  clientPhone: string;
  notes: string;
  status: EventStatus;
  galleryEnabled: boolean;
  clientShareToken?: string;
  guestShareToken?: string;
  clientShareEnabled?: boolean;
  guestShareEnabled?: boolean;
  clientDownloadsEnabled?: boolean;
  guestDownloadsEnabled?: boolean;
  coverMediaId?: string;
  galleryWelcome?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  eventId: string;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
  favorite: boolean;
  clientSelected?: boolean;
  clientFavourited?: boolean;
  faceDescriptors: number[][];
  faceIndexedAt?: string;
  blob: Blob;
}

export interface WorkspaceSnapshot {
  events: LensEvent[];
  media: MediaAsset[];
}

export const EVENT_TYPES = [
  'Wedding',
  'Engagement',
  'Reception',
  'Mehendi',
  'Haldi',
  'Pre-wedding',
  'Birthday',
  'Corporate',
  'Other',
] as const;

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

export function createId(prefix: string) {
  return prefix + '_' + crypto.randomUUID();
}

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, index);
  return value.toFixed(index === 0 ? 0 : 1) + ' ' + units[index];
}

export function formatDate(value: string) {
  if (!value) return 'Date not set';
  const date = new Date(value + 'T12:00:00');
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}
