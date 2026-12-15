import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Cloud, ExternalLink, FolderSync, HardDrive, LoaderCircle, ShieldCheck, Unplug } from 'lucide-react';
import type { DriveFolderConnection, LensEvent } from '../lib/types';
import {
  downloadGoogleDriveFile,
  getGoogleDriveFolder,
  listGoogleDriveMedia,
  loadGoogleIdentityServices,
  parseGoogleDriveFolderId,
  requestGoogleDriveAccess,
  type GoogleDriveFile,
} from '../lib/google-drive';

type Props = {
  event: LensEvent;
  onSaveSource: (source: DriveFolderConnection | undefined) => Promise<void>;
  onImportFiles: (files: File[], source: DriveFolderConnection) => Promise<void>;
};

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';

export default function DriveFolderPanel({ event, onSaveSource, onImportFiles }: Props) {
  const [folderUrl, setFolderUrl] = useState(event.driveFolder?.folderUrl ?? '');
  const [source, setSource] = useState<DriveFolderConnection | undefined>(event.driveFolder);
  const [accessToken, setAccessToken] = useState('');
  const [identityReady, setIdentityReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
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
  }, [event.id, event.driveFolder]);

  const connect = async () => {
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
        connectedAt: source?.connectedAt ?? new Date().toISOString(),
        importedFileIds: source?.folderId === folder.id ? (source.importedFileIds ?? []) : [],
        lastSyncedAt: source?.folderId === folder.id ? source.lastSyncedAt : undefined,
      };
      await onSaveSource(next);
      setSource(next);
      setAccessToken(token);
      setMessage('Google Drive folder connected. Your originals will stay in Drive.');
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : 'Could not connect this Google Drive folder.');
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    if (!source) return;
    setBusy(true);
    setError('');
    setMessage('');
    setProgress({ done: 0, total: 0 });
    try {
      const token = accessToken || await requestGoogleDriveAccess(GOOGLE_CLIENT_ID);
      setAccessToken(token);
      const folder = await getGoogleDriveFolder(token, source.folderId);
      const remoteFiles = await listGoogleDriveMedia(token, source.folderId);
      const importedIds = new Set(source.importedFileIds ?? []);
      const pending = remoteFiles.filter((file) => !importedIds.has(file.id));
      if (!pending.length) {
        const synced = { ...source, folderName: folder.name, lastSyncedAt: new Date().toISOString() };
        await onSaveSource(synced);
        setSource(synced);
        setMessage('Everything is up to date. No new photos or videos were found.');
        return;
      }

      setProgress({ done: 0, total: pending.length });
      let nextSource = { ...source, folderName: folder.name };
      for (let offset = 0; offset < pending.length; offset += 5) {
        const batch = pending.slice(offset, offset + 5);
        const downloaded: File[] = [];
        for (const file of batch) {
          downloaded.push(await downloadGoogleDriveFile(token, file));
        }
        nextSource = {
          ...nextSource,
          importedFileIds: [...new Set([...(nextSource.importedFileIds ?? []), ...batch.map((file) => file.id)])],
          lastSyncedAt: new Date().toISOString(),
        };
        await onImportFiles(downloaded, nextSource);
        setSource(nextSource);
        setProgress({ done: Math.min(offset + batch.length, pending.length), total: pending.length });
      }
      setMessage(pending.length + ' new Drive file(s) imported into this event.');
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : 'Google Drive sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError('');
    try {
      await onSaveSource(undefined);
      setSource(undefined);
      setAccessToken('');
      setFolderUrl('');
      setMessage('Drive folder disconnected. Previously imported files remain in this event.');
    } catch (disconnectError) {
      setError(disconnectError instanceof Error ? disconnectError.message : 'Could not disconnect this folder.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="event-tab-stack">
      <section className="event-config-card">
        <div className="event-config-heading">
          <div><strong>Connect a Google Drive event folder</strong><small>Link the folder that contains this event's original photos and videos.</small></div>
          <span className="event-drive-mark"><HardDrive size={18} /></span>
        </div>
        <div className="event-config-body">
          <label className="event-field event-drive-link-field">
            <span>Google Drive folder URL</span>
            <input value={folderUrl} onChange={(change) => setFolderUrl(change.target.value)} placeholder="https://drive.google.com/drive/folders/…" spellCheck={false} />
          </label>
          {source && (
            <div className="event-drive-connected">
              <span className="event-drive-connected-icon"><CheckCircle2 size={17} /></span>
              <div><strong>{source.folderName || 'Connected folder'}</strong><small>{source.importedFileIds?.length ?? 0} file(s) already imported · {source.lastSyncedAt ? 'Last sync ' + new Date(source.lastSyncedAt).toLocaleString('en-IN') : 'Not synced yet'}</small></div>
              <a href={source.folderUrl} target="_blank" rel="noreferrer" aria-label="Open Google Drive folder"><ExternalLink size={15} /></a>
            </div>
          )}
          <div className="event-drive-actions">
            <button className="btn-primary" onClick={() => void connect()} disabled={busy || !folderUrl.trim() || !identityReady || !GOOGLE_CLIENT_ID}>
              {busy ? <LoaderCircle size={14} className="spin" /> : <Cloud size={14} />} {source ? 'Reconnect folder' : 'Connect Google Drive'}
            </button>
            {source && <button className="btn-outline" onClick={() => void sync()} disabled={busy || !GOOGLE_CLIENT_ID}><FolderSync size={14} /> Sync new files</button>}
            {source && <button className="btn-outline btn-danger-outline" onClick={() => void disconnect()} disabled={busy}><Unplug size={14} /> Disconnect</button>}
          </div>
          {busy && progress.total > 0 && <div className="event-drive-progress"><span style={{ width: (progress.done / progress.total * 100) + '%' }} /></div>}
          {message && <div className="event-drive-message"><CheckCircle2 size={14} />{message}</div>}
          {error && <div className="event-drive-error"><AlertCircle size={14} />{error}</div>}
          {!GOOGLE_CLIENT_ID && <div className="event-inline-note"><AlertCircle size={14} /> Google OAuth is not configured yet. Add <code>VITE_GOOGLE_CLIENT_ID</code> to your local environment and restart Vite.</div>}
          <div className="event-inline-note"><ShieldCheck size={14} /> Read-only access. FRAMVIX Lens never stores your Google password or OAuth access token. You can disconnect this event at any time.</div>
        </div>
      </section>
      <section className="event-config-card">
        <div className="event-config-heading"><div><strong>How this connection works</strong><small>Existing Drive originals stay in your Google account.</small></div></div>
        <div className="event-config-body event-drive-explainer">
          <div><span>01</span><p>Paste a Drive folder link and sign in with a Google account that can open it.</p></div>
          <div><span>02</span><p>Sync imports supported JPG, PNG, WebP, AVIF, MP4, MOV and WebM files, including subfolders.</p></div>
          <div><span>03</span><p>New photos enter the event and get private cloud previews. Original files remain in Drive and a local browser copy is kept for this workspace.</p></div>
        </div>
      </section>
      <div className="event-module-foot"><ShieldCheck size={14} /> This first connector is an on-demand, read-only Drive folder import. Background watch, automatic upload to Drive and refresh-token storage are separate server-side milestones.</div>
    </div>
  );
}
