import { IMAGE_TYPES, VIDEO_TYPES } from './types';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DRIVE_READ_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

type TokenResponse = {
  access_token?: string;
  error?: string;
  error_description?: string;
};

type TokenClient = {
  requestAccessToken: (options?: { prompt?: string }) => void;
};

type DriveFileResponse = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  capabilities?: { canDownload?: boolean };
};

export type GoogleDriveFile = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime?: string;
};

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: TokenResponse) => void;
            error_callback?: (error: { type?: string; message?: string }) => void;
          }) => TokenClient;
        };
      };
    };
  }
}

let identityScript: Promise<void> | null = null;

export function loadGoogleIdentityServices(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!identityScript) {
    identityScript = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>('script[data-google-identity]');
      const script = existing ?? document.createElement('script');
      const onReady = () => window.google?.accounts?.oauth2
        ? resolve()
        : reject(new Error('Google Identity Services did not initialise.'));
      script.addEventListener('load', onReady, { once: true });
      script.addEventListener('error', () => reject(new Error('Could not load Google sign-in. Check your connection.')), { once: true });
      if (!existing) {
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.dataset.googleIdentity = 'true';
        document.head.appendChild(script);
      }
    }).catch((error: unknown) => {
      identityScript = null;
      throw error;
    });
  }
  return identityScript ?? Promise.resolve();
}

/** Call from a user click after loadGoogleIdentityServices has completed. */
export function requestGoogleDriveAccess(clientId: string): Promise<string> {
  const oauth = window.google?.accounts?.oauth2;
  if (!oauth) return Promise.reject(new Error('Google sign-in is still loading. Try again in a moment.'));
  return new Promise((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: DRIVE_READ_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || 'Google Drive access was not granted.'));
          return;
        }
        resolve(response.access_token);
      },
      error_callback: (error) => reject(new Error(error.message || 'Google sign-in could not be opened. Allow pop-ups and try again.')),
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });
}

export function parseGoogleDriveFolderId(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error('Paste a Google Drive folder link first.');
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('That does not look like a valid Google Drive folder link.');
  }
  if (!['drive.google.com', 'www.drive.google.com'].includes(url.hostname)) {
    throw new Error('Use a link from drive.google.com.');
  }
  const folderMatch = url.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  const id = folderMatch?.[1] || url.searchParams.get('id') || '';
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(id)) {
    throw new Error('Open the folder in Google Drive and copy its folder URL (not an individual file link).');
  }
  return id;
}

async function driveRequest<T>(url: string, accessToken: string): Promise<T> {
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + accessToken } });
  if (!response.ok) {
    let message = 'Google Drive request failed (' + response.status + ').';
    try {
      const payload = await response.json() as { error?: { message?: string } };
      if (payload.error?.message) message = payload.error.message;
    } catch {
      // Keep the HTTP status message when Google returns a non-JSON error.
    }
    if (response.status === 401) message = 'Google Drive access expired. Connect your Google account again.';
    if (response.status === 403) message = 'Google cannot read this folder. Check that the selected Google account has access and that downloads are allowed.';
    throw new Error(message);
  }
  return await response.json() as T;
}

export async function getGoogleDriveFolder(accessToken: string, folderId: string): Promise<{ id: string; name: string }> {
  const params = new URLSearchParams({ fields: 'id,name,mimeType', supportsAllDrives: 'true' });
  const folder = await driveRequest<DriveFileResponse>(DRIVE_API + '/files/' + encodeURIComponent(folderId) + '?' + params, accessToken);
  if (folder.mimeType !== FOLDER_MIME) throw new Error('The pasted link is not a Google Drive folder.');
  return { id: folder.id, name: folder.name };
}

async function listFolderChildren(accessToken: string, folderId: string): Promise<DriveFileResponse[]> {
  const all: DriveFileResponse[] = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q: "'" + folderId + "' in parents and trashed = false",
      pageSize: '1000',
      orderBy: 'name',
      fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,capabilities(canDownload))',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const result = await driveRequest<{ files?: DriveFileResponse[]; nextPageToken?: string }>(
      DRIVE_API + '/files?' + params.toString(),
      accessToken,
    );
    all.push(...(result.files ?? []));
    pageToken = result.nextPageToken ?? '';
  } while (pageToken && all.length < 5000);
  return all;
}

/** Lists supported files in the folder and its subfolders (up to 6 levels). */
export async function listGoogleDriveMedia(accessToken: string, rootFolderId: string): Promise<GoogleDriveFile[]> {
  const queue: Array<{ id: string; depth: number }> = [{ id: rootFolderId, depth: 0 }];
  const seenFolders = new Set<string>([rootFolderId]);
  const media: GoogleDriveFile[] = [];
  while (queue.length && media.length < 5000) {
    const current = queue.shift()!;
    const children = await listFolderChildren(accessToken, current.id);
    for (const file of children) {
      if (file.mimeType === FOLDER_MIME) {
        if (current.depth < 6 && !seenFolders.has(file.id)) {
          seenFolders.add(file.id);
          queue.push({ id: file.id, depth: current.depth + 1 });
        }
        continue;
      }
      if (!IMAGE_TYPES.includes(file.mimeType) && !VIDEO_TYPES.includes(file.mimeType)) continue;
      if (file.capabilities?.canDownload === false) continue;
      media.push({
        id: file.id,
        name: file.name,
        mimeType: file.mimeType,
        size: Number(file.size ?? 0),
        modifiedTime: file.modifiedTime,
      });
      if (media.length >= 5000) break;
    }
  }
  return media;
}

export async function downloadGoogleDriveFile(accessToken: string, file: GoogleDriveFile): Promise<File> {
  const url = DRIVE_API + '/files/' + encodeURIComponent(file.id) + '?alt=media&supportsAllDrives=true';
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + accessToken } });
  if (!response.ok) {
    if (response.status === 401) throw new Error('Google Drive access expired. Connect your Google account again.');
    if (response.status === 403) throw new Error('Google Drive blocked the download of "' + file.name + '". Check its permissions.');
    throw new Error('Could not download "' + file.name + '" from Google Drive (' + response.status + ').');
  }
  const blob = await response.blob();
  return new File([blob], file.name, {
    type: file.mimeType,
    lastModified: file.modifiedTime ? new Date(file.modifiedTime).getTime() : Date.now(),
  });
}
