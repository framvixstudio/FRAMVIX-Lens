import JSZip from 'jszip';
import { DEFAULT_WATERMARK_SETTINGS, type LensEvent, type MediaAsset, type WorkspaceSnapshot } from './types';
import { createWatermarkedBlob } from './watermark';

function extensionFor(asset: MediaAsset) {
  const known: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
  };
  return known[asset.mimeType] ?? 'bin';
}

export async function buildEventArchive(event: LensEvent, media: MediaAsset[], watermarkLogo: Blob | null = null) {
  const zip = new JSZip();
  const folder = zip.folder('FRAMVIX-Lens-' + event.name.replace(/[^a-z0-9-_]+/gi, '-'))!;
  folder.file('event.json', JSON.stringify({ ...event, exportedAt: new Date().toISOString() }, null, 2));
  const photos = folder.folder('media')!;
  const watermark = { ...DEFAULT_WATERMARK_SETTINGS, ...event.watermark };
  for (const asset of media) {
    const shouldWatermark = watermark.enabled && asset.mimeType.startsWith('image/');
    const source = asset.blob;
    if (!source) throw new Error('A local event archive requires each cloud original to be loaded first: ' + asset.name);
    const blob = shouldWatermark ? await createWatermarkedBlob(source, watermark, watermarkLogo) : source;
    const filename = shouldWatermark
      ? asset.name.replace(/\.[^.]+$/, '') + '-watermarked.jpg'
      : asset.name || (asset.id + '.' + extensionFor(asset));
    photos.file(filename, blob);
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 } });
}

export async function buildSelectedOriginalsArchive(
  event: LensEvent,
  selectedMedia: MediaAsset[],
  loadOriginal: (asset: MediaAsset) => Promise<Blob>,
  onProgress?: (completed: number, total: number, filename: string) => void,
) {
  if (!selectedMedia.length) throw new Error('No final photos are selected for album delivery.');

  const zip = new JSZip();
  const safeEventName = event.name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '') || 'Event';
  const archiveName = 'FRAMVIX-Album-Selection-' + safeEventName;
  const originals = zip.folder(archiveName + '/Originals')!;
  const usedNames = new Set<string>();
  const manifest = [
    ['Order', 'File name', 'Media ID', 'MIME type', 'Original size (bytes)', 'Event'],
  ];

  for (let index = 0; index < selectedMedia.length; index += 1) {
    const asset = selectedMedia[index];
    const original = await loadOriginal(asset);
    if (!(original instanceof Blob) || original.size === 0) {
      throw new Error('The original file was empty or unavailable: ' + asset.name);
    }

    const rawName = (asset.name || asset.id).replace(/[\\/:*?"<>|\r\n]/g, '_').trim();
    const dot = rawName.lastIndexOf('.');
    const base = dot > 0 ? rawName.slice(0, dot) : rawName;
    const extension = dot > 0 ? rawName.slice(dot) : '.' + extensionFor(asset);
    let filename = (base || asset.id).slice(0, 150) + extension;
    let duplicate = 2;
    while (usedNames.has(filename.toLowerCase())) {
      filename = (base || asset.id).slice(0, 140) + ' (' + duplicate++ + ')' + extension;
    }
    usedNames.add(filename.toLowerCase());
    originals.file(filename, original);
    manifest.push([
      String(index + 1),
      filename,
      asset.id,
      asset.mimeType,
      String(original.size),
      event.name,
    ]);
    onProgress?.(index + 1, selectedMedia.length, filename);
  }

  const csv = manifest
    .map((row) => row.map((value) => '"' + String(value).replace(/"/g, '""') + '"').join(','))
    .join('\r\n');
  zip.file(archiveName + '/selection-manifest.csv', csv);
  zip.file(
    archiveName + '/README.txt',
    [
      'FRAMVIX STUDIO — FINAL ALBUM SELECTION',
      '',
      'This archive contains the exact original files for the studio-locked client selection.',
      'Photo/video bytes are not resized, recompressed, watermarked or otherwise modified.',
      'Use the selection-manifest.csv file to reconcile file order and media IDs.',
      '',
      'Event: ' + event.name,
      'Event ID: ' + event.id,
      'Selected originals: ' + selectedMedia.length,
      'Exported: ' + new Date().toISOString(),
    ].join('\r\n'),
  );

  return await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
    streamFiles: true,
  });
}

export async function buildWorkspaceArchive(snapshot: WorkspaceSnapshot) {
  const zip = new JSZip();
  const metadata = {
    format: 'framvix-lens-local-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    events: snapshot.events,
    media: snapshot.media.map((asset) => ({
      id: asset.id,
      eventId: asset.eventId,
      name: asset.name,
      mimeType: asset.mimeType,
      size: asset.size,
      createdAt: asset.createdAt,
      favorite: asset.favorite,
      clientSelected: asset.clientSelected ?? false,
      clientFavourited: asset.clientFavourited ?? false,
      faceDescriptors: [],
      faceIndexedAt: undefined,
      driveFileId: asset.driveFileId,
      driveOriginalPath: asset.driveOriginalPath,
    })),
  };
  zip.file('workspace.json', JSON.stringify(metadata, null, 2));
  const mediaFolder = zip.folder('media')!;
  for (const asset of snapshot.media) {
    if (asset.blob) mediaFolder.file(asset.id + '.' + extensionFor(asset), asset.blob);
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } });
}

export async function restoreWorkspaceArchive(file: File): Promise<WorkspaceSnapshot> {
  const zip = await JSZip.loadAsync(file);
  const metadataEntry = zip.file('workspace.json');
  if (!metadataEntry) throw new Error('This ZIP is not a FRAMVIX Lens workspace backup.');
  const metadata = JSON.parse(await metadataEntry.async('string')) as {
    format: string;
    version: number;
    events: LensEvent[];
    media: Omit<MediaAsset, 'blob'>[];
  };
  if (metadata.format !== 'framvix-lens-local-backup' || metadata.version !== 1) {
    throw new Error('This FRAMVIX Lens backup version is not supported.');
  }
  const extensionByType: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
  };
  const media: MediaAsset[] = [];
  for (const item of metadata.media) {
    const path = 'media/' + item.id + '.' + (extensionByType[item.mimeType] ?? 'bin');
    const entry = zip.file(path);
    if (!entry && !item.driveFileId) throw new Error('A media file is missing from this backup: ' + item.name);
    const blob = entry ? await entry.async('blob') : undefined;
    media.push({ ...item, blob });
  }
  return { events: metadata.events, media };
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
