import type { LensEvent, MediaAsset, WorkspaceSnapshot } from './types';

const DB_NAME = 'framvix-lens-workspace';
const DB_VERSION = 1;
const EVENT_STORE = 'events';
const MEDIA_STORE = 'media';
let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser does not support local workspace storage.'));
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(EVENT_STORE)) database.createObjectStore(EVENT_STORE, { keyPath: 'id' });
        if (!database.objectStoreNames.contains(MEDIA_STORE)) {
          const media = database.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
          media.createIndex('eventId', 'eventId', { unique: false });
          media.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open local workspace database.'));
      request.onblocked = () => reject(new Error('Close other FRAMVIX Lens tabs to finish a local database update.'));
    });
  }
  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Local database request failed.'));
  });
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Local database transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Local database transaction was cancelled.'));
  });
}

async function readAll<T>(storeName: string): Promise<T[]> {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, 'readonly');
  const data = await requestResult(transaction.objectStore(storeName).getAll()) as T[];
  await transactionDone(transaction);
  return data;
}

async function writeOne<T extends { id: string }>(storeName: string, value: T) {
  const database = await openDatabase();
  const transaction = database.transaction(storeName, 'readwrite');
  transaction.objectStore(storeName).put(value);
  await transactionDone(transaction);
}

export async function getWorkspaceSnapshot(): Promise<WorkspaceSnapshot> {
  const [events, media] = await Promise.all([readAll<LensEvent>(EVENT_STORE), readAll<MediaAsset>(MEDIA_STORE)]);
  events.sort((a, b) => b.date.localeCompare(a.date));
  media.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { events, media };
}

export async function saveEvent(event: LensEvent) {
  await writeOne(EVENT_STORE, event);
}

export async function saveMedia(asset: MediaAsset) {
  await writeOne(MEDIA_STORE, asset);
}

export async function saveMediaBatch(assets: MediaAsset[]) {
  if (assets.length === 0) return;
  const database = await openDatabase();
  const transaction = database.transaction(MEDIA_STORE, 'readwrite');
  const store = transaction.objectStore(MEDIA_STORE);
  assets.forEach((asset) => store.put(asset));
  await transactionDone(transaction);
}

export async function deleteMedia(mediaId: string) {
  const database = await openDatabase();
  const transaction = database.transaction(MEDIA_STORE, 'readwrite');
  transaction.objectStore(MEDIA_STORE).delete(mediaId);
  await transactionDone(transaction);
}

export async function deleteEventAndMedia(eventId: string) {
  const database = await openDatabase();
  const transaction = database.transaction([EVENT_STORE, MEDIA_STORE], 'readwrite');
  const mediaStore = transaction.objectStore(MEDIA_STORE);
  const request = mediaStore.index('eventId').getAllKeys(IDBKeyRange.only(eventId));
  const keys = await requestResult(request);
  keys.forEach((key) => mediaStore.delete(key));
  transaction.objectStore(EVENT_STORE).delete(eventId);
  await transactionDone(transaction);
}

export async function clearFaceIndex(eventId: string) {
  const database = await openDatabase();
  const transaction = database.transaction(MEDIA_STORE, 'readwrite');
  const store = transaction.objectStore(MEDIA_STORE);
  const assets = await requestResult(store.index('eventId').getAll(IDBKeyRange.only(eventId))) as MediaAsset[];
  assets.forEach((asset) => {
    asset.faceDescriptors = [];
    asset.faceIndexedAt = undefined;
    store.put(asset);
  });
  await transactionDone(transaction);
  return assets.length;
}

export async function updateMediaFavorite(mediaId: string, favorite: boolean) {
  const database = await openDatabase();
  const transaction = database.transaction(MEDIA_STORE, 'readwrite');
  const store = transaction.objectStore(MEDIA_STORE);
  const asset = await requestResult(store.get(mediaId)) as MediaAsset | undefined;
  if (!asset) {
    transaction.abort();
    throw new Error('Photo no longer exists in this workspace.');
  }
  asset.favorite = favorite;
  store.put(asset);
  await transactionDone(transaction);
  return asset;
}

export async function replaceWorkspace(snapshot: WorkspaceSnapshot) {
  const database = await openDatabase();
  const transaction = database.transaction([EVENT_STORE, MEDIA_STORE], 'readwrite');
  const events = transaction.objectStore(EVENT_STORE);
  const media = transaction.objectStore(MEDIA_STORE);
  events.clear();
  media.clear();
  snapshot.events.forEach((event) => events.put(event));
  snapshot.media.forEach((asset) => media.put(asset));
  await transactionDone(transaction);
}


export async function updateMediaClientSelection(mediaId: string, clientSelected: boolean) {
  const database = await openDatabase();
  const transaction = database.transaction(MEDIA_STORE, 'readwrite');
  const store = transaction.objectStore(MEDIA_STORE);
  const asset = await requestResult(store.get(mediaId)) as MediaAsset | undefined;
  if (!asset) {
    transaction.abort();
    throw new Error('Photo no longer exists in this workspace.');
  }
  asset.clientSelected = clientSelected;
  store.put(asset);
  await transactionDone(transaction);
  return asset;
}


export async function updateMediaClientFavorite(mediaId: string, clientFavourited: boolean) {
  const database = await openDatabase();
  const transaction = database.transaction(MEDIA_STORE, 'readwrite');
  const store = transaction.objectStore(MEDIA_STORE);
  const asset = await requestResult(store.get(mediaId)) as MediaAsset | undefined;
  if (!asset) {
    transaction.abort();
    throw new Error('Photo no longer exists in this workspace.');
  }
  asset.clientFavourited = clientFavourited;
  store.put(asset);
  await transactionDone(transaction);
  return asset;
}
