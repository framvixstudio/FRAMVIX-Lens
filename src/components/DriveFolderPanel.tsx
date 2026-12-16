import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  ExternalLink,
  FolderSync,
  HardDrive,
  LoaderCircle,
  ShieldCheck,
  Unplug,
  UploadCloud,
} from 'lucide-react';
import type {
  DriveDestination,
  DriveFolderConnection,
  DriveImportedFile,
  LensEvent,
  MediaAsset,
} from '../lib/types';
import {
  chooseGoogleDriveDestination,
  downloadGoogleDriveFile,
  getGoogleDriveFolder,
  listGoogleDriveMedia,
  loadGoogleIdentityServices,
  parseGoogleDriveFolderId,
  requestGoogleDriveAccess,
  uploadGoogleDriveOriginal,
  type GoogleDriveFile,
  type GoogleDriveImportItem,
} from '../lib/google-drive';

type Props = {
  event: LensEvent;
  media: MediaAsset[];
  onSaveSource: (source: DriveFolderConnection | undefined) => Promise<void>;
  onSaveDestination: (destination: DriveDestination | undefined) => Promise<void>;
  onImportFiles: (items: GoogleDriveImportItem[]) => Promise<MediaAsset[]>;
  onMarkUploaded: (asset: MediaAsset, remoteFile: GoogleDriveFile) => Promise<void>;
  onSyncComplete: () => Promise<void>;
};

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
const GOOGLE_API_KEY = import.meta.env.VITE_GOOGLE_API_KEY ?? '';
const GOOGLE_APP_ID = import.meta.env.VITE_GOOGLE_APP_ID ?? '';

type Progress = { done: number; total: number; bytes: number; totalBytes: number };

function sameDriveVersion(previous: DriveImportedFile, current: GoogleDriveFile) {
  return previous.name === current.name
    && previous.size === current.size
    && (previous.modifiedTime ?? '') === (current.modifiedTime ?? '');
}

export default function DriveFolderPanel({
  event,
  media,
  onSaveSource,
  onSaveDestination,
  onImportFiles,
  onMarkUploaded,
  onSyncComplete,
}: Props) {
  const [folderUrl, setFolderUrl] = useState(event.driveFolder?.folderUrl ?? '');
  const [source, setSource] = useState<DriveFolderConnection | undefined>(event.driveFolder);
  const [destination, setDestination] = useState<DriveDestination | undefined>(event.driveDestination);
  const [readToken, setReadToken] = useState('');
  const [identityReady, setIdentityReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress>({ done: 0, total: 0, bytes: 0, totalBytes: 0 });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    void loadGoogleIdentityServices().then(() => {
      if (alive) setIdentityReady(true);
    }).catch((loadError: unknown) => {
      if (alive) setError(loadError instanceof Error ? loadError.message : 'Google sign-in could not load.');
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    setSource(event.driveFolder);
    setFolderUrl(event.driveFolder?.folderUrl ?? '');
    setDestination(event.driveDestination);
  }, [event.id, event.driveFolder, event.driveDestination]);

  const importedEntries = source?.importedFiles ?? [];
  const missingInDrive = importedEntries.filter((item) => !item.availableInDrive).length;
  const mediaWithoutDriveCopy = useMemo(() => media.filter((asset) => !asset.driveFileId), [media]);
  const sourceConnected = Boolean(source);
  const destinationConnected = Boolean(destination);

  const connectSource = async () => {
    if (!GOOGLE_CLIENT_ID) {
      setError('Add VITE_GOOGLE_CLIENT_ID to .env.local after creating a Google OAuth Web Client ID.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const folderId = parseGoogleDriveFolderId(folderUrl);
      if (!identityReady) throw new Error('Google sign-in is still loading. Try again in a moment.');
      const token = await requestGoogleDriveAccess(GOOGLE_CLIENT_ID);
      const folder = await getGoogleDriveFolder(token, folderId);
      const next: DriveFolderConnection = {
        folderId: folder.id,
        folderUrl: folderUrl.trim(),
        folderName: folder.name,
        connectedAt: source?.folderId === folder.id ? source.connectedAt : new Date().toISOString(),
        importedFileIds: source?.folderId === folder.id ? (source.importedFileIds ?? []) : [],
        importedFiles: source?.folderId === folder.id ? (source.importedFiles ?? []) : [],
        lastSyncedAt: source?.folderId === folder.id ? source.lastSyncedAt : undefined,
      };
      await onSaveSource(next);
      setSource(next);
      setReadToken(token);
      setMessage('Read-only source folder connected. Drive originals will not be changed.');
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : 'Could not connect this Google Drive folder.');
    } finally {
      setBusy(false);
    }
  };

  const syncSource = async () => {
    if (!source) return;
    setBusy(true);
    setError('');
    setMessage('');
    setProgress({ done: 0, total: 0, bytes: 0, totalBytes: 0 });
    try {
      const token = readToken || await requestGoogleDriveAccess(GOOGLE_CLIENT_ID);
      setReadToken(token);
      const folder = await getGoogleDriveFolder(token, source.folderId);
      const remoteFiles = await listGoogleDriveMedia(token, source.folderId);
      const remoteById = new Map(remoteFiles.map((file) => [file.id, file]));
      const oldEntries = source.importedFiles ?? [];
      const oldById = new Map(oldEntries.map((item) => [item.driveFileId, item]));
      const nextEntries = oldEntries.map((item) => ({
        ...item,
        availableInDrive: remoteById.has(item.driveFileId),
      }));
      // The manifest is shared through event metadata, but the media Blobs are per-browser.
      // Re-download a file on a new browser when its Drive ID is not in this browser's IndexedDB snapshot.
      const locallyPresentDriveIds = new Set(
        media.filter((asset) => asset.eventId === event.id && asset.driveFileId).map((asset) => asset.driveFileId!),
      );
      const pending = remoteFiles.filter((file) => {
        const old = oldById.get(file.id);
        if (!locallyPresentDriveIds.has(file.id)) {
          // Even if another browser recorded this Drive ID in the shared manifest,
          // this browser needs its own local working copy.
          return true;
        }
        // Also register/recheck files uploaded directly by Lens if they are not yet in the source manifest.
        return !old || !sameDriveVersion(old, file);
      });
      const oversized = pending.filter((file) => file.size > 512 * 1024 * 1024).length;
      const importable = pending.filter((file) => file.size <= 512 * 1024 * 1024);
      const totalBytes = importable.reduce((sum, file) => sum + file.size, 0);
      setProgress({ done: 0, total: importable.length, bytes: 0, totalBytes });
      let completed = 0;
      let processedBytes = 0;
      let importedCount = 0;
      let updatedCount = 0;
      let skippedCount = oversized;
      let committedEntries = nextEntries;

      for (let offset = 0; offset < importable.length; offset += 1) {
        const batch = importable.slice(offset, offset + 1);
        const items: GoogleDriveImportItem[] = [];
        const batchErrors: string[] = [];
        let downloadedBytes = 0;
        for (const file of batch) {
          try {
            const localFile = await downloadGoogleDriveFile(token, file);
            items.push({ file, localFile });
            downloadedBytes += file.size;
          } catch (downloadError) {
            skippedCount += 1;
            batchErrors.push(downloadError instanceof Error ? downloadError.message : 'Could not download ' + file.name);
          }
        }
        if (items.length) {
          const assets = await onImportFiles(items);
          if (assets.length !== items.length) throw new Error('The media importer returned an incomplete Drive batch.');
          const assetByRemoteId = new Map(assets.map((asset) => [asset.driveFileId ?? '', asset]));
          for (const item of items) {
            const asset = assetByRemoteId.get(item.file.id);
            if (!asset) continue;
            const old = oldById.get(item.file.id);
            if (old) updatedCount += 1;
            else importedCount += 1;
            const entry: DriveImportedFile = {
              driveFileId: item.file.id,
              mediaId: asset.id,
              name: item.file.name,
              mimeType: item.file.mimeType,
              size: item.file.size,
              modifiedTime: item.file.modifiedTime,
              syncedAt: new Date().toISOString(),
              availableInDrive: true,
            };
            committedEntries = [...committedEntries.filter((record) => record.driveFileId !== item.file.id), entry];
          }
          const processedIds = new Set(items.map((item) => item.file.id));
          const nextSource: DriveFolderConnection = {
            ...source,
            folderName: folder.name,
            importedFileIds: [...new Set([...(source.importedFileIds ?? []), ...processedIds])],
            importedFiles: committedEntries,
            lastSyncedAt: new Date().toISOString(),
          };
          await onSaveSource(nextSource);
          setSource(nextSource);
        }
        completed += items.length + batchErrors.length;
        processedBytes += downloadedBytes;
        setProgress({
          done: Math.min(completed, importable.length),
          total: importable.length,
          bytes: Math.min(totalBytes, processedBytes),
          totalBytes,
        });
        if (batchErrors.length) setError(batchErrors.slice(0, 2).join(' '));
      }

      const missingCount = committedEntries.filter((item) => !item.availableInDrive).length;
      const synced: DriveFolderConnection = {
        ...source,
        folderName: folder.name,
        importedFileIds: [...new Set([...(source.importedFileIds ?? []), ...committedEntries.map((item) => item.driveFileId)])],
        importedFiles: committedEntries,
        lastSyncedAt: new Date().toISOString(),
      };
      await onSaveSource(synced);
      setSource(synced);
      await onSyncComplete();
      const parts = [
        importedCount ? importedCount + ' new file(s)' : '',
        updatedCount ? updatedCount + ' updated file(s)' : '',
        missingCount ? missingCount + ' previously imported file(s) no longer in Drive (local copies retained)' : '',
        skippedCount ? skippedCount + ' file(s) skipped (over 512 MB or download unavailable)' : '',
      ].filter(Boolean);
      setMessage(parts.length ? 'Drive sync complete: ' + parts.join(' · ') + '.' : 'Everything is up to date. No new or changed files were found.');
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : 'Google Drive sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const chooseDestination = async () => {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_API_KEY || !GOOGLE_APP_ID) {
      setError('Add VITE_GOOGLE_CLIENT_ID, VITE_GOOGLE_API_KEY and VITE_GOOGLE_APP_ID to .env.local, then restart Vite.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const folder = await chooseGoogleDriveDestination(GOOGLE_CLIENT_ID, GOOGLE_API_KEY, GOOGLE_APP_ID, event.id, event.name);
      if (!folder) return;
      const next: DriveDestination = {
        ...folder,
        connectedAt: destination?.folderId === folder.folderId ? destination.connectedAt : new Date().toISOString(),
      };
      await onSaveDestination(next);
      setDestination(next);
      setMessage('Event folder ready in Google Drive: ' + next.folderName + '. New photos and videos will be uploaded there automatically.');
    } catch (pickerError) {
      setError(pickerError instanceof Error ? pickerError.message : 'Could not select a Google Drive destination.');
    } finally {
      setBusy(false);
    }
  };

  const uploadLocalOriginals = async () => {
    if (!destination) return;
    if (!mediaWithoutDriveCopy.length) {
      setMessage('Every local event file already has a Google Drive original reference.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    let uploaded = 0;
    const totalBytes = mediaWithoutDriveCopy.reduce((sum, asset) => sum + asset.size, 0);
    setProgress({ done: 0, total: mediaWithoutDriveCopy.length, bytes: 0, totalBytes });
    try {
      const token = await requestGoogleDriveAccess(GOOGLE_CLIENT_ID, 'https://www.googleapis.com/auth/drive.file');
      let completedBytes = 0;
      for (let index = 0; index < mediaWithoutDriveCopy.length; index += 1) {
        const asset = mediaWithoutDriveCopy[index];
        const file = new File([asset.blob], asset.name, {
          type: asset.mimeType,
          lastModified: new Date(asset.createdAt).getTime(),
        });
        const remoteFile = await uploadGoogleDriveOriginal(
          token,
          destination.folderId,
          file,
          event.id,
          asset.id,
          (bytes) => setProgress({
            done: index,
            total: mediaWithoutDriveCopy.length,
            bytes: completedBytes + bytes,
            totalBytes,
          }),
        );
        await onMarkUploaded(asset, remoteFile);
        completedBytes += asset.size;
        uploaded += 1;
        setProgress({
          done: uploaded,
          total: mediaWithoutDriveCopy.length,
          bytes: completedBytes,
          totalBytes,
        });
      }
      setMessage(uploaded + ' original file(s) uploaded to ' + destination.folderName + '.');
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Google Drive original upload failed.');
      if (uploaded) setMessage(uploaded + ' file(s) uploaded before the error. They are marked as synced and will not be uploaded again.');
    } finally {
      setBusy(false);
    }
  };

  const disconnectSource = async () => {
    setBusy(true);
    setError('');
    try {
      await onSaveSource(undefined);
      setSource(undefined);
      setReadToken('');
      setFolderUrl('');
      setMessage('Read-only source disconnected. Imported local copies are retained.');
    } catch (disconnectError) {
      setError(disconnectError instanceof Error ? disconnectError.message : 'Could not disconnect this source folder.');
    } finally {
      setBusy(false);
    }
  };

  const disconnectDestination = async () => {
    setBusy(true);
    setError('');
    try {
      await onSaveDestination(undefined);
      setDestination(undefined);
      setMessage('Original-upload destination disconnected. Files already uploaded to Drive are untouched.');
    } catch (disconnectError) {
      setError(disconnectError instanceof Error ? disconnectError.message : 'Could not disconnect this destination.');
    } finally {
      setBusy(false);
    }
  };

  const percentage = progress.totalBytes > 0
    ? Math.min(100, Math.round(progress.bytes / progress.totalBytes * 100))
    : progress.total > 0 ? Math.round(progress.done / progress.total * 100) : 0;

  return (
    <div className="event-tab-stack">
      <section className="event-config-card">
        <div className="event-config-heading">
          <div><strong>Connect an existing event folder</strong><small>Read-only source: import files and detect updates without modifying Drive originals.</small></div>
          <span className="event-drive-mark"><HardDrive size={18} /></span>
        </div>
        <div className="event-config-body">
          <label className="event-field event-drive-link-field">
            <span>Google Drive source folder URL</span>
            <input value={folderUrl} onChange={(change) => setFolderUrl(change.target.value)} placeholder="https://drive.google.com/drive/folders/…" spellCheck={false} />
          </label>
          {source && (
            <div className="event-drive-connected">
              <span className="event-drive-connected-icon"><CheckCircle2 size={17} /></span>
              <div>
                <strong>{source.folderName || 'Connected folder'}</strong>
                <small>{importedEntries.length} tracked file(s) · {missingInDrive} missing in Drive · {source.lastSyncedAt ? 'Last sync ' + new Date(source.lastSyncedAt).toLocaleString('en-IN') : 'Not synced yet'}</small>
              </div>
              <a href={source.folderUrl} target="_blank" rel="noreferrer" aria-label="Open source Google Drive folder"><ExternalLink size={15} /></a>
            </div>
          )}
          <div className="event-drive-actions">
            <button className="btn-primary" onClick={() => void connectSource()} disabled={busy || !folderUrl.trim() || !identityReady || !GOOGLE_CLIENT_ID}>
              {busy ? <LoaderCircle size={14} className="spin" /> : <Cloud size={14} />} {sourceConnected ? 'Reconnect source' : 'Connect source folder'}
            </button>
            {source && <button className="btn-outline" onClick={() => void syncSource()} disabled={busy || !GOOGLE_CLIENT_ID}><FolderSync size={14} /> Sync changes</button>}
            {source && <button className="btn-outline btn-danger-outline" onClick={() => void disconnectSource()} disabled={busy}><Unplug size={14} /> Disconnect</button>}
          </div>
        </div>
      </section>

      <section className="event-config-card">
        <div className="event-config-heading">
          <div><strong>Event folder in Google Drive</strong><small>Choose a parent folder once. Lens creates a dedicated folder named after this event and saves new original photos/videos there.</small></div>
          <span className="event-drive-mark"><UploadCloud size={18} /></span>
        </div>
        <div className="event-config-body">
          {destination && (
            <div className="event-drive-connected">
              <span className="event-drive-connected-icon"><CheckCircle2 size={17} /></span>
              <div><strong>{destination.folderName}</strong><small>Destination folder selected · {mediaWithoutDriveCopy.length} local file(s) waiting for original upload</small></div>
              <a href={destination.folderUrl} target="_blank" rel="noreferrer" aria-label="Open original upload destination"><ExternalLink size={15} /></a>
            </div>
          )}
          <div className="event-drive-actions">
            <button className="btn-primary" onClick={() => void chooseDestination()} disabled={busy || !identityReady || !GOOGLE_CLIENT_ID || !GOOGLE_API_KEY || !GOOGLE_APP_ID}>
              {busy ? <LoaderCircle size={14} className="spin" /> : <HardDrive size={14} />} {destinationConnected ? 'Change destination' : 'Choose Drive folder'}
            </button>
            {destination && <button className="btn-outline" onClick={() => void uploadLocalOriginals()} disabled={busy || !mediaWithoutDriveCopy.length || !GOOGLE_CLIENT_ID}>
              <UploadCloud size={14} /> Upload originals ({mediaWithoutDriveCopy.length})
            </button>}
            {destination && <button className="btn-outline btn-danger-outline" onClick={() => void disconnectDestination()} disabled={busy}><Unplug size={14} /> Disconnect</button>}
          </div>
          {destinationConnected && mediaWithoutDriveCopy.length === 0 && <div className="event-drive-message"><CheckCircle2 size={14} /> All local media files already have a Drive original reference.</div>}
          {!GOOGLE_API_KEY || !GOOGLE_APP_ID ? <div className="event-inline-note"><AlertCircle size={14} /> Original upload needs the Google Picker API key and numeric Google Cloud project number. Add VITE_GOOGLE_API_KEY and VITE_GOOGLE_APP_ID to .env.local.</div> : null}
          <div className="event-inline-note"><ShieldCheck size={14} /> Original uploads use the narrower drive.file scope. Google access tokens and resumable session URLs stay in memory only; Lens never stores your Google password or client secret.</div>
        </div>
      </section>

      {busy && progress.total > 0 && (
        <section className="event-config-card">
          <div className="event-config-body">
            <div className="event-drive-progress-label"><strong>{progress.done}/{progress.total} files</strong><span>{percentage}%</span></div>
            <div className="event-drive-progress"><span style={{ width: percentage + '%' }} /></div>
            {progress.totalBytes > 0 && <small className="event-drive-progress-copy">{(progress.bytes / 1024 / 1024).toFixed(1)} MB of {(progress.totalBytes / 1024 / 1024).toFixed(1)} MB processed</small>}
          </div>
        </section>
      )}

      {message && <div className="event-drive-message"><CheckCircle2 size={14} />{message}</div>}
      {error && <div className="event-drive-error"><AlertCircle size={14} />{error}</div>}

      <section className="event-config-card">
        <div className="event-config-heading"><div><strong>How Google Drive storage works</strong><small>Original media is stored in your Drive. Supabase keeps event settings and media references only.</small></div></div>
        <div className="event-config-body event-drive-explainer">
          <div><span>01</span><p>Paste an existing source folder link. Lens requests read-only access to list its nested media.</p></div>
          <div><span>02</span><p>Sync imports new or changed files. If a source file is removed, the local copy stays safe and is marked missing.</p></div>
          <div><span>03</span><p>Select a parent folder once. Lens creates an event-specific child folder there and uploads new original photos/videos directly to it. Existing Drive files are never overwritten.</p></div>
        </div>
      </section>
      <div className="event-module-foot"><ShieldCheck size={14} /> New uploads go directly to Google Drive when an event folder is connected. Supabase stores event/media metadata only; it does not receive photo or video files. Source refresh remains manual/on-demand. Browser source imports are capped at 512 MB per file.</div>
    </div>
  );
}
