import { IMAGE_TYPES, VIDEO_TYPES } from './types';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DRIVE_READ_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const MAX_BROWSER_IMPORT_BYTES = 512 * 1024 * 1024;
const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;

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
  md5Checksum?: string;
  appProperties?: Record<string, string>;
};

export type GoogleDriveFile = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime?: string;
  webViewLink?: string;
  md5Checksum?: string;
  appProperties?: Record<string, string>;
};

export type GoogleDriveImportItem = {
  file: GoogleDriveFile;
  /** Optional legacy browser copy. New syncs import metadata only and leave the original in Drive. */
  localFile?: File;
};

type PickerDocument = {
  id: string;
  name: string;
  mimeType?: string;
  url?: string;
};

type PickerView = {
  setIncludeFolders: (included: boolean) => PickerView;
  setSelectFolderEnabled: (enabled: boolean) => PickerView;
  setMimeTypes: (mimeTypes: string) => PickerView;
  setEnableDrives: (enabled: boolean) => PickerView;
};

type PickerBuilder = {
  setAppId: (appId: string) => PickerBuilder;
  setDeveloperKey: (apiKey: string) => PickerBuilder;
  setOAuthToken: (token: string) => PickerBuilder;
  setTitle: (title: string) => PickerBuilder;
  addView: (view: PickerView) => PickerBuilder;
  setCallback: (callback: (data: { action?: string; docs?: PickerDocument[] }) => void) => PickerBuilder;
  build: () => { setVisible: (visible: boolean) => void };
};

type GooglePickerApi = {
  ViewId: { FOLDERS: string };
  Action: { PICKED: string; CANCEL: string };
  DocsView: new (viewId: string) => PickerView;
  PickerBuilder: new () => PickerBuilder;
};

declare global {
  interface Window {
    gapi?: {
      load: (api: string, callback: () => void) => void;
    };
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
      picker?: GooglePickerApi;
    };
  }
}

let identityScript: Promise<void> | null = null;
let pickerScript: Promise<void> | null = null;
let pickerApi: Promise<void> | null = null;

function loadScriptOnce(selector: string, src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(selector);
    const script = existing ?? document.createElement('script');
    const onReady = () => resolve();
    script.addEventListener('load', onReady, { once: true });
    script.addEventListener('error', () => reject(new Error('Could not load Google Drive services. Check your network and content blockers.')), { once: true });
    if (!existing) {
      script.src = src;
      script.async = true;
      script.defer = true;
      if (selector.includes('identity')) script.dataset.googleIdentity = 'true';
      else script.dataset.googlePicker = 'true';
      document.head.appendChild(script);
    }
  });
}

export function loadGoogleIdentityServices(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!identityScript) {
    identityScript = loadScriptOnce('script[data-google-identity]', 'https://accounts.google.com/gsi/client')
      .then(() => {
        if (!window.google?.accounts?.oauth2) throw new Error('Google Identity Services did not initialise.');
      })
      .catch((error: unknown) => {
        identityScript = null;
        throw error;
      });
  }
  return identityScript;
}

async function loadGooglePicker(): Promise<void> {
  if (window.google?.picker) return;
  if (!pickerScript) {
    pickerScript = loadScriptOnce('script[data-google-picker]', 'https://apis.google.com/js/api.js')
      .catch((error: unknown) => {
        pickerScript = null;
        throw error;
      });
  }
  await pickerScript;
  if (!window.gapi?.load) throw new Error('Google Picker loader is unavailable.');
  if (!pickerApi) {
    pickerApi = new Promise<void>((resolve, reject) => {
      window.gapi!.load('picker', () => {
        if (window.google?.picker) resolve();
        else reject(new Error('Google Picker did not initialise. Enable the Google Picker API in Google Cloud Console.'));
      });
    }).catch((error: unknown) => {
      pickerApi = null;
      throw error;
    });
  }
  await pickerApi;
}

/** Call from a user click. The requested scopes are deliberately explicit per operation. */
export function requestGoogleDriveAccess(clientId: string, scope = DRIVE_READ_SCOPE): Promise<string> {
  const oauth = window.google?.accounts?.oauth2;
  if (!oauth) return Promise.reject(new Error('Google sign-in is still loading. Try again in a moment.'));
  return new Promise((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope,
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

export async function chooseGoogleDriveDestination(
  clientId: string,
  apiKey: string,
  appId: string,
  eventId: string,
  eventName: string,
): Promise<{ folderId: string; folderName: string; folderUrl: string } | null> {
  if (!apiKey || !appId) {
    throw new Error('Add VITE_GOOGLE_API_KEY and VITE_GOOGLE_APP_ID before selecting a Drive destination.');
  }
  await loadGoogleIdentityServices();
  const token = await requestGoogleDriveAccess(clientId, DRIVE_FILE_SCOPE);
  await loadGooglePicker();
  const picker = window.google?.picker;
  if (!picker) throw new Error('Google Picker is not ready.');

  return await new Promise((resolve, reject) => {
    // Keep personal My Drive and Shared Drives available as separate Picker views.
    const myDriveFolders = new picker.DocsView(picker.ViewId.FOLDERS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setMimeTypes(FOLDER_MIME);

    const sharedDriveFolders = new picker.DocsView(picker.ViewId.FOLDERS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setMimeTypes(FOLDER_MIME)
      .setEnableDrives(true);

    const dialog = new picker.PickerBuilder()
      .setAppId(appId)
      .setDeveloperKey(apiKey)
      .setOAuthToken(token)
      .setTitle('Choose this event\'s Google Drive destination')
      .addView(myDriveFolders)
      .addView(sharedDriveFolders)
      .setCallback((data) => {
        if (data.action === picker.Action.CANCEL) {
          resolve(null);
          return;
        }
        if (data.action !== picker.Action.PICKED) return;
        const folder = data.docs?.[0];
        if (!folder?.id || folder.mimeType !== FOLDER_MIME) {
          reject(new Error('Select one Google Drive folder.'));
          return;
        }
        void ensureGoogleDriveEventFolder(token, folder.id, eventId, eventName)
          .then((eventFolder) => resolve({
            folderId: eventFolder.id,
            folderName: eventFolder.name,
            folderUrl: eventFolder.webViewLink || ('https://drive.google.com/drive/folders/' + eventFolder.id),
          }))
          .catch(reject);
      })
      .build();
    dialog.setVisible(true);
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
    if (response.status === 401) message = 'Google Drive access expired. Reconnect your Google account.';
    if (response.status === 403) message = 'Google cannot access this folder. Check the selected account and folder permissions.';
    throw new Error(message);
  }
  return await response.json() as T;
}

/** Find or create a dedicated child folder for this event inside the user-selected Drive parent. */
async function ensureGoogleDriveEventFolder(
  accessToken: string,
  parentFolderId: string,
  eventId: string,
  eventName: string,
): Promise<DriveFileResponse> {
  const escapedParent = parentFolderId.replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: "'" + escapedParent + "' in parents and mimeType = '" + FOLDER_MIME + "' and trashed = false",
    pageSize: '1000',
    fields: 'files(id,name,mimeType,webViewLink,appProperties)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const existing = await driveRequest<{ files?: DriveFileResponse[] }>(
    DRIVE_API + '/files?' + params.toString(),
    accessToken,
  );
  const match = (existing.files ?? []).find((folder) => folder.appProperties?.framvixEventId === eventId);
  if (match) return match;

  const response = await fetch(DRIVE_API + '/files?supportsAllDrives=true&fields=id,name,mimeType,webViewLink,appProperties', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({
      name: eventName.trim() || 'Untitled Event',
      mimeType: FOLDER_MIME,
      parents: [parentFolderId],
      appProperties: { framvixEventId: eventId, framvixLens: 'true' },
    }),
  });
  if (!response.ok) {
    let message = 'Could not create the event folder in Google Drive (' + response.status + ').';
    try {
      const payload = await response.json() as { error?: { message?: string } };
      if (payload.error?.message) message = payload.error.message;
    } catch {
      // Keep the HTTP status fallback.
    }
    throw new Error(message);
  }
  return await response.json() as DriveFileResponse;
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
      q: "'" + folderId.replace(/'/g, "\\'") + "' in parents and trashed = false",
      pageSize: '1000',
      orderBy: 'name',
      fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,md5Checksum,appProperties,capabilities(canDownload))',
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
        webViewLink: file.webViewLink,
        md5Checksum: file.md5Checksum,
        appProperties: file.appProperties,
      });
      if (media.length >= 5000) break;
    }
  }
  return media;
}

export async function downloadGoogleDriveFile(accessToken: string, file: GoogleDriveFile): Promise<File> {
  if (file.size > MAX_BROWSER_IMPORT_BYTES) {
    throw new Error('"' + file.name + '" is ' + Math.round(file.size / 1024 / 1024) + ' MB. This browser import is capped at 512 MB per file; the original remains safe in Google Drive.');
  }
  const url = DRIVE_API + '/files/' + encodeURIComponent(file.id) + '?alt=media&supportsAllDrives=true';
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + accessToken } });
  if (!response.ok) {
    if (response.status === 401) throw new Error('Google Drive access expired. Reconnect your Google account.');
    if (response.status === 403) throw new Error('Google Drive blocked the download of "' + file.name + '". Check its permissions.');
    throw new Error('Could not download "' + file.name + '" from Google Drive (' + response.status + ').');
  }
  const blob = await response.blob();
  return new File([blob], file.name, {
    type: file.mimeType,
    lastModified: file.modifiedTime ? new Date(file.modifiedTime).getTime() : Date.now(),
  });
}

function parseUploadedRange(value: string | null): number {
  if (!value) return 0;
  const match = value.match(/bytes=0-(\d+)/i);
  return match ? Number(match[1]) + 1 : 0;
}

async function getUploadStatus(sessionUrl: string, accessToken: string, fileSize: number): Promise<{ offset: number; complete?: GoogleDriveFile }> {
  const response = await fetch(sessionUrl, {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Content-Range': 'bytes */' + fileSize,
    },
  });
  if (response.status === 200 || response.status === 201) {
    return { offset: fileSize, complete: await response.json() as GoogleDriveFile };
  }
  if (response.status === 308) return { offset: parseUploadedRange(response.headers.get('Range')) };
  let message = 'Could not resume Google Drive upload (' + response.status + ').';
  try {
    const payload = await response.json() as { error?: { message?: string } };
    if (payload.error?.message) message = payload.error.message;
  } catch {
    // Keep the HTTP status fallback.
  }
  throw new Error(message);
}

/** Chunked resumable upload; upload sessions remain in memory and are never persisted. */
export async function uploadGoogleDriveOriginal(
  accessToken: string,
  destinationFolderId: string,
  file: File,
  eventId: string,
  mediaId: string,
  onProgress?: (uploadedBytes: number, totalBytes: number) => void,
): Promise<GoogleDriveFile> {
  if (file.size === 0) throw new Error('Cannot upload an empty file.');
  const metadata = {
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
    parents: [destinationFolderId],
    appProperties: {
      framvixEventId: eventId,
      framvixMediaId: mediaId,
      framvixLens: 'true',
    },
  };
  const startParams = new URLSearchParams({ uploadType: 'resumable', supportsAllDrives: 'true', fields: 'id,name,mimeType,size,modifiedTime,webViewLink,md5Checksum' });
  const start = await fetch(DRIVE_UPLOAD_API + '?' + startParams.toString(), {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': metadata.mimeType,
      'X-Upload-Content-Length': String(file.size),
    },
    body: JSON.stringify(metadata),
  });
  if (!start.ok) {
    let message = 'Could not start Google Drive upload (' + start.status + ').';
    try {
      const payload = await start.json() as { error?: { message?: string } };
      if (payload.error?.message) message = payload.error.message;
    } catch {
      // Keep status fallback.
    }
    if (start.status === 403) message = 'Google denied write access. Reconnect and select the destination folder through Google Picker.';
    throw new Error(message);
  }
  const sessionUrl = start.headers.get('Location');
  if (!sessionUrl) throw new Error('Google Drive did not return a resumable upload session.');

  let offset = 0;
  let attempts = 0;
  while (offset < file.size) {
    const end = Math.min(offset + UPLOAD_CHUNK_BYTES, file.size);
    let response: Response;
    try {
      response = await fetch(sessionUrl, {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer ' + accessToken,
          'Content-Type': metadata.mimeType,
          'Content-Range': 'bytes ' + offset + '-' + (end - 1) + '/' + file.size,
        },
        body: file.slice(offset, end),
      });
    } catch {
      if (attempts >= 3) throw new Error('Network interrupted the Google Drive upload. Retry the file; completed chunks will resume.');
      attempts += 1;
      const status = await getUploadStatus(sessionUrl, accessToken, file.size);
      if (status.complete) return status.complete;
      offset = status.offset;
      onProgress?.(offset, file.size);
      continue;
    }

    if (response.status === 200 || response.status === 201) {
      const uploaded = await response.json() as DriveFileResponse;
      onProgress?.(file.size, file.size);
      return {
        id: uploaded.id,
        name: uploaded.name,
        mimeType: uploaded.mimeType,
        size: Number(uploaded.size ?? file.size),
        modifiedTime: uploaded.modifiedTime,
        webViewLink: uploaded.webViewLink,
        md5Checksum: uploaded.md5Checksum,
      };
    }

    if (response.status === 308) {
      const acknowledged = parseUploadedRange(response.headers.get('Range'));
      if (acknowledged <= offset) {
        if (attempts >= 3) throw new Error('Google Drive did not acknowledge upload progress. Retry this file.');
        attempts += 1;
        const status = await getUploadStatus(sessionUrl, accessToken, file.size);
        if (status.complete) return status.complete;
        offset = status.offset;
      } else {
        offset = acknowledged;
        attempts = 0;
      }
      onProgress?.(offset, file.size);
      continue;
    }

    if (response.status >= 500 && attempts < 3) {
      attempts += 1;
      const status = await getUploadStatus(sessionUrl, accessToken, file.size);
      if (status.complete) return status.complete;
      offset = status.offset;
      onProgress?.(offset, file.size);
      continue;
    }

    let message = 'Google Drive upload failed (' + response.status + ').';
    try {
      const payload = await response.json() as { error?: { message?: string } };
      if (payload.error?.message) message = payload.error.message;
    } catch {
      // Keep status fallback.
    }
    if (response.status === 401) message = 'Google Drive access expired. Reconnect and retry this upload.';
    if (response.status === 403) message = 'Google Drive refused this upload. Re-select the destination folder with Google Picker.';
    throw new Error(message);
  }

  const finalStatus = await getUploadStatus(sessionUrl, accessToken, file.size);
  if (finalStatus.complete) return finalStatus.complete;
  throw new Error('Google Drive upload ended without a completed file response.');
}
