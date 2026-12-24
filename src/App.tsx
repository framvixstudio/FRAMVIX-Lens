import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  Activity,
  Aperture,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  Eye,
  FileImage,
  FileVideo,
  FolderOpen,
  Grid2X2,
  List,
  LogOut,
  QrCode,
  HardDrive,
  Heart,
  Home,
  Images,
  Info,
  Menu,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  ScanFace,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import {
  BrowserRouter,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import {
  clearFaceIndex,
  deleteEventAndMedia,
  deleteMedia,
  getWorkspaceSnapshot,
  replaceWorkspace,
  saveEvent,
  saveMedia,
} from './lib/db';
import { buildEventArchive, buildSelectedOriginalsArchive, buildWorkspaceArchive, downloadBlob, restoreWorkspaceArchive } from './lib/backup';
import type { Session } from '@supabase/supabase-js';
import type { Json } from './lib/database.types';
import AuthScreen from './components/AuthScreen';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { deleteCloudGuestAccess, deleteEventFromCloud, deleteMediaFromCloud, ensureStudioProfile, loadCloudEvents, loadCloudMedia, saveCloudGuestAccess, saveEventToCloud, updateCloudMediaMetadata, saveDriveOriginalReference } from './lib/cloud-workspace';
import { extractFaceDescriptors, findFaceMatches, loadFaceModels } from './lib/face-engine';
import { createDeliveryBlob, fetchDriveMediaBlob, triggerBlobDownload } from './lib/drive-delivery';
import ClientGalleryPage from './pages/ClientGalleryPage';
import GuestGalleryPage from './pages/GuestGalleryPage';
import ClientAccessPage from './pages/ClientAccessPage';
import EventStudioWorkspace from './components/EventStudioWorkspace';
import DriveMediaImage from './components/DriveMediaImage';
import {
  createId,
  formatBytes,
  formatDate,
  IMAGE_TYPES,
  VIDEO_TYPES,
  DEFAULT_EVENT_SETTINGS,
  DEFAULT_GALLERY_DESIGN,
  DEFAULT_WATERMARK_SETTINGS,
  type EventStatus,
  type EventGuest,
  type LensEvent,
  type MediaAsset,
  type WorkspaceSnapshot,
  type WatermarkSettings,
} from './lib/types';
import { loadGoogleIdentityServices, requestGoogleDriveAccess, uploadGoogleDriveOriginal, type GoogleDriveFile, type GoogleDriveImportItem } from './lib/google-drive';

type EventDraft = Pick<LensEvent, 'name' | 'type' | 'date' | 'venue' | 'clientName' | 'clientPhone' | 'notes' | 'galleryWelcome'>;
type ToastState = { message: string; tone: 'success' | 'error' | 'info' } | null;

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const BRAND_LOGO = 'https://raw.githubusercontent.com/KaushalPrazapati/Framvix/main/public/brand/framvix-logo-horizontal.png';

const primaryLinks = [
  { label: 'Main Dashboard', to: '/', icon: Home },
  { label: 'Events & QR', to: '/events', icon: CalendarDays },
  { label: 'Client Galleries', to: '/galleries', icon: Images },
  { label: 'CatEye AI', to: '/cateye', icon: ScanFace },
];

function App() {
  return (
    <BrowserRouter>
      <Workspace />
    </BrowserRouter>
  );
}

function Workspace() {
  const location = useLocation();
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>({ events: [], media: [] });
  const [ready, setReady] = useState(false);
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [eventDialog, setEventDialog] = useState<LensEvent | 'new' | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<MediaAsset | null>(null);
  const [uploading, setUploading] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);
  const authUserId = authSession?.user?.id;
  const authUserEmail = authSession?.user?.email;
  const [studioWatermark, setStudioWatermark] = useState<WatermarkSettings>(DEFAULT_WATERMARK_SETTINGS);

  const refresh = useCallback(async () => {
    const local = await getWorkspaceSnapshot();
    let next: WorkspaceSnapshot = local;
    const ownerId = authSession?.user?.id;
    if (supabase && ownerId) {
      const [cloudEvents, cloudMedia, galleryActionsResult, profileResult] = await Promise.all([
        loadCloudEvents(ownerId),
        loadCloudMedia(ownerId),
        supabase.functions.invoke('gallery-access-drive', { body: { action: 'studio-gallery-actions' } }),
        supabase.from('studio_profiles').select('brand_settings').eq('owner_id', ownerId).maybeSingle(),
      ]);
      if (galleryActionsResult.error || galleryActionsResult.data?.error) {
        throw new Error(galleryActionsResult.data?.error || galleryActionsResult.error?.message || 'Could not sync client gallery choices.');
      }
      const galleryActions = galleryActionsResult.data as {
        selections?: Array<{ media_asset_id: string }>;
        favorites?: Array<{ media_asset_id: string }>;
        guest_favorites?: Array<{ media_asset_id: string }>;
      };
      if (profileResult.error) throw profileResult.error;
      const brandSettings = profileResult.data?.brand_settings && typeof profileResult.data.brand_settings === 'object'
        ? profileResult.data.brand_settings as Record<string, unknown>
        : {};
      const savedWatermark = brandSettings.watermark && typeof brandSettings.watermark === 'object'
        ? brandSettings.watermark as Partial<WatermarkSettings> & { logoStoragePath?: string }
        : null;
      const hasGlobalLogo = Boolean(savedWatermark?.logoStoragePath || savedWatermark?.logoDriveFileId);
      const globalWatermark: WatermarkSettings = {
        ...DEFAULT_WATERMARK_SETTINGS,
        ...(savedWatermark ?? {}),
        logoDriveFileId: savedWatermark?.logoStoragePath ? 'studio-storage' : savedWatermark?.logoDriveFileId,
      };
      setStudioWatermark(globalWatermark);
      const selectedMediaIds = new Set((galleryActions.selections ?? []).map((item) => item.media_asset_id));
      const favoriteMediaIds = new Set((galleryActions.favorites ?? []).map((item) => item.media_asset_id));
      const guestFavoriteMediaIds = new Set((galleryActions.guest_favorites ?? []).map((item) => item.media_asset_id));
      const localById = new Map(local.events.map((event) => [event.id, event]));
      const merged = cloudEvents.map((cloudEvent) => {
        const localEvent = localById.get(cloudEvent.id);
        if (!localEvent) return hasGlobalLogo ? { ...cloudEvent, watermark: globalWatermark } : cloudEvent;
        localById.delete(cloudEvent.id);

        const localUpdatedAt = Date.parse(localEvent.updatedAt || '');
        const cloudUpdatedAt = Date.parse(cloudEvent.updatedAt || '');
        const localIsNewer = Number.isFinite(localUpdatedAt) && localUpdatedAt > (Number.isFinite(cloudUpdatedAt) ? cloudUpdatedAt : 0);
        const latestEvent = localIsNewer
          ? { ...cloudEvent, ...localEvent }
          : { ...localEvent, ...cloudEvent };

        // Raw bearer tokens are intentionally browser-local and never stored in cloud rows.
        // For cloud-backed fields, keep whichever full event snapshot was updated last;
        // this prevents a failed offline/cloud save from being overwritten by stale data.
        return {
          ...latestEvent,
          // Registrations are written directly by the public guest-access RPC.
          // Always trust the latest cloud child rows over a possibly older local event snapshot.
          guests: cloudEvent.guests ?? [],
          guestHistory: cloudEvent.guestHistory ?? [],
          ...(hasGlobalLogo ? { watermark: globalWatermark } : {}),
          // Raw bearer tokens stay in this browser's IndexedDB and are never written to cloud rows.
          clientShareToken: localEvent.clientShareToken,
          guestShareToken: localEvent.guestShareToken,
          fullGuestShareToken: localEvent.fullGuestShareToken,
          vipShareToken: localEvent.vipShareToken,
        };
      });
      const localMediaById = new Map(local.media.map((asset) => [asset.id, asset]));
      const mediaWithDriveMetadata = cloudMedia.map((asset) => {
        const cached = localMediaById.get(asset.id);
        localMediaById.delete(asset.id);
        return {
          ...asset,
          faceDescriptors: cached?.faceDescriptors ?? [],
          faceIndexedAt: cached?.faceIndexedAt,
          faceIndexCloudSyncedAt: cached?.faceIndexCloudSyncedAt,
          favorite: cached?.favorite ?? false,
        };
      });
      next = {
        events: [...merged, ...localById.values()]
          .map((event) => hasGlobalLogo ? { ...event, watermark: globalWatermark } : event)
          .sort((a, b) => b.date.localeCompare(a.date)),
        // Drive rows replace any old IndexedDB copy of the same media ID.
        media: [...localMediaById.values(), ...mediaWithDriveMetadata]
          .map((asset) => ({
            ...asset,
            clientSelected: selectedMediaIds.has(asset.id),
            clientFavourited: favoriteMediaIds.has(asset.id),
            guestFavourited: guestFavoriteMediaIds.has(asset.id),
          }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }
    setSnapshot(next);
    return next;
  }, [authSession?.user?.id]);

  useEffect(() => {
    if (!supabase || !isSupabaseConfigured) {
      setAuthReady(true);
      return;
    }
    let alive = true;
    void supabase.auth.getSession()
      .then(({ data }) => {
        if (alive) {
          setAuthSession(data.session);
          setAuthReady(true);
        }
      })
      .catch(() => {
        if (alive) setAuthReady(true);
      });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthSession(session);
      setAuthReady(true);
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    getWorkspaceSnapshot()
      .then((data) => {
        if (alive) {
          setSnapshot(data);
          setReady(true);
        }
      })
      .catch((error: unknown) => {
        if (alive) {
          setToast({ message: error instanceof Error ? error.message : 'Could not open local workspace.', tone: 'error' });
          setReady(true);
        }
      });
    return () => { alive = false; };
  }, []);

  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, tone });
    window.setTimeout(() => setToast(null), 3600);
  }, []);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    void loadGoogleIdentityServices().catch(() => {
      // The Google Drive panel surfaces actionable setup and network errors.
    });
  }, []);

  useEffect(() => {
    if (!authUserId || !supabase) return;
    let alive = true;
    void (async () => {
      try {
        await ensureStudioProfile(authUserId, authUserEmail);
        await refresh();
      } catch (error) {
        if (alive) notify(error instanceof Error ? 'Cloud profile: ' + error.message : 'Could not initialize the cloud studio profile.', 'error');
      }
    })();
    return () => { alive = false; };
  }, [authUserId, authUserEmail, refresh, notify]);

  const handleSaveEvent = useCallback(async (draft: EventDraft, existing?: LensEvent) => {
    const now = new Date().toISOString();
    const event: LensEvent = existing
      ? { ...existing, ...draft, updatedAt: now }
      : {
          id: createId('event'),
          ...draft,
          status: 'upcoming',
          galleryEnabled: false,
          clientShareEnabled: false,
          guestShareEnabled: false,
          clientDownloadsEnabled: true,
          guestDownloadsEnabled: false,
          galleryWelcome: draft.galleryWelcome,
          settings: DEFAULT_EVENT_SETTINGS,
          folders: [],
          guests: [],
          galleryDesign: DEFAULT_GALLERY_DESIGN,
          activityLog: [],
          galleryViews: 0,
          guestSearches: 0,
          downloadCount: 0,
          createdAt: now,
          updatedAt: now,
        };
    await saveEvent(event);
    let syncWarning = '';
    if (authSession?.user?.id) {
      try {
        const result = await saveEventToCloud(authSession.user.id, event);
        if (!result.synced) syncWarning = 'Saved locally. ' + result.reason;
      } catch (error) {
        syncWarning = 'Saved locally, but cloud sync failed: ' + (error instanceof Error ? error.message : 'Unknown error');
      }
    }
    await refresh();
    setEventDialog(null);
    notify(
      syncWarning || (existing ? 'Event details saved.' : 'Your event is ready.'),
      syncWarning ? 'error' : 'success',
    );
    if (!existing) navigate('/events/' + event.id);
  }, [authSession?.user?.id, navigate, notify, refresh]);

  const handleDeleteEvent = useCallback(async (event: LensEvent) => {
    const count = snapshot.media.filter((asset) => asset.eventId === event.id).length;
    const confirmed = window.confirm(
      'Delete "' + event.name + '" and its ' + count + ' locally stored media file(s)? This cannot be undone.'
    );
    if (!confirmed) return;
    if (authSession?.user?.id) {
      try {
        await deleteEventFromCloud(authSession.user.id, event.id);
      } catch (error) {
        notify('Could not delete the cloud event: ' + (error instanceof Error ? error.message : 'Unknown error'), 'error');
        return;
      }
    }
    await deleteEventAndMedia(event.id);
    await refresh();
    notify('Event and its local media were deleted.', 'info');
    if (location.pathname === '/events/' + event.id || location.pathname === '/galleries/' + event.id) navigate('/events');
  }, [authSession?.user?.id, location.pathname, navigate, notify, refresh, snapshot.media]);

  const handleUpload = useCallback(async (eventId: string, fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const accepted = files.filter((file) => IMAGE_TYPES.includes(file.type) || VIDEO_TYPES.includes(file.type));
    const rejected = files.length - accepted.length;
    if (accepted.length === 0) {
      notify('Choose JPG, PNG, WebP, AVIF, MP4, MOV or WebM files.', 'error');
      return;
    }

    const event = snapshot.events.find((item) => item.id === eventId);
    const destination = event?.driveDestination;
    if (!destination) {
      notify('Connect a Google Drive destination for this event before adding photos or videos.', 'error');
      return;
    }
    if (!GOOGLE_CLIENT_ID) {
      notify('Google Drive is not configured. Check VITE_GOOGLE_CLIENT_ID in .env.local.', 'error');
      return;
    }

    // Start OAuth from the file-picker click so the browser permits Google's consent popup.
    let tokenPromise: Promise<string>;
    try {
      tokenPromise = requestGoogleDriveAccess(GOOGLE_CLIENT_ID, GOOGLE_DRIVE_FILE_SCOPE);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Google Drive authorization could not start.', 'error');
      return;
    }

    setUploading(true);
    try {
      const token = await tokenPromise;
      const createdAt = new Date().toISOString();
      const assets: MediaAsset[] = accepted.map((file) => ({
        id: createId('media'),
        eventId,
        name: file.name,
        mimeType: file.type,
        size: file.size,
        createdAt,
        favorite: false,
        faceDescriptors: [],
        blob: file,
      }));

      let uploaded = 0;
      let failed = 0;
      let metadataFailed = 0;
      for (const asset of assets) {
        try {
          const file = new File([asset.blob!], asset.name, {
            type: asset.mimeType,
            lastModified: new Date(asset.createdAt).getTime(),
          });
          const remoteFile = await uploadGoogleDriveOriginal(
            token,
            destination.folderId,
            file,
            eventId,
            asset.id,
          );
          const nextAsset: MediaAsset = {
            ...asset,
            driveFileId: remoteFile.id,
            driveOwnerId: authUserId,
            driveOriginalPath: remoteFile.webViewLink ?? ('https://drive.google.com/file/d/' + remoteFile.id + '/view'),
            driveModifiedTime: remoteFile.modifiedTime,
          };
          uploaded += 1;
          let cloudSaved = false;
          if (authUserId && supabase) {
            try {
              await saveDriveOriginalReference(authUserId, nextAsset);
              cloudSaved = true;
            } catch (metadataError) {
              metadataFailed += 1;
              console.error('FRAMVIX Lens Drive media metadata sync failed:', metadataError);
            }
          }
          // Local IndexedDB keeps only metadata once Drive becomes the source of truth.
          await saveMedia(cloudSaved ? { ...nextAsset, blob: undefined } : nextAsset);
        } catch (uploadError) {
          failed += 1;
          // Keep a local recovery copy only if the original could not be uploaded.
          await saveMedia(asset);
          console.error('FRAMVIX Lens original upload failed:', asset.name, uploadError);
        }
      }
      await refresh();
      const message = uploaded + '/' + assets.length + ' original file(s) saved to Google Drive folder "' + destination.folderName + '". Gallery previews load from Drive.' +
        (failed ? ' ' + failed + ' file(s) remain in this browser for retry.' : '') +
        (metadataFailed ? ' ' + metadataFailed + ' Drive reference(s) could not sync; local recovery copies were kept.' : '') +
        (rejected ? ' ' + rejected + ' unsupported file(s) skipped.' : '');
      notify(message, failed || metadataFailed || rejected ? 'info' : 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Google Drive upload failed. Photo/video bytes are never uploaded to Supabase Storage.', 'error');
    } finally {
      setUploading(false);
    }
  }, [authUserId, notify, refresh, snapshot.events]);

  const handleDriveImport = useCallback(async (eventId: string, items: GoogleDriveImportItem[]) => {
    if (!items.length) return [];
    const ownerId = authSession?.user?.id;
    if (!ownerId || !supabase) throw new Error('Sign in to FRAMVIX Lens before syncing a Drive folder.');
    setUploading(true);
    try {
      const createdAt = new Date().toISOString();
      const existingByDriveId = new Map(
        snapshot.media
          .filter((asset) => asset.eventId === eventId && asset.driveFileId)
          .map((asset) => [asset.driveFileId!, asset]),
      );
      const importedManifest = snapshot.events.find((item) => item.id === eventId)?.driveFolder?.importedFiles ?? [];
      const manifestMediaIds = new Map(importedManifest.map((item) => [item.driveFileId, item.mediaId]));
      const assets: MediaAsset[] = items.map(({ file }) => {
        const existing = existingByDriveId.get(file.id);
        const sameVersion = existing && existing.driveModifiedTime === file.modifiedTime && existing.size === file.size;
        return {
          ...(existing ?? {}),
          id: existing?.id
            ?? manifestMediaIds.get(file.id)
            ?? (file.appProperties?.framvixEventId === eventId ? file.appProperties.framvixMediaId : undefined)
            ?? createId('media'),
          eventId,
          name: file.name,
          mimeType: file.mimeType,
          size: file.size,
          createdAt: existing?.createdAt ?? createdAt,
          favorite: existing?.favorite ?? false,
          faceDescriptors: sameVersion ? existing.faceDescriptors : [],
          faceIndexedAt: sameVersion ? existing.faceIndexedAt : undefined,
          faceIndexCloudSyncedAt: sameVersion ? existing.faceIndexCloudSyncedAt : undefined,
          driveFileId: file.id,
          driveOriginalPath: file.webViewLink ?? ('https://drive.google.com/file/d/' + file.id + '/view'),
          driveModifiedTime: file.modifiedTime,
          driveOwnerId: ownerId,
          blob: undefined,
        };
      });

      let metadataFailed = 0;
      for (const asset of assets) {
        try {
          await saveDriveOriginalReference(ownerId, asset);
          // Preserve small face-index/favourite metadata, not the original file bytes.
          await saveMedia({ ...asset, blob: undefined });
        } catch (error) {
          metadataFailed += 1;
          console.error('FRAMVIX Lens Drive metadata sync failed:', error);
        }
      }
      await refresh();
      notify(
        assets.length + ' Drive file(s) synced. Originals and gallery media remain in Google Drive.' +
          (metadataFailed ? ' ' + metadataFailed + ' metadata record(s) need a retry.' : ''),
        metadataFailed ? 'info' : 'success',
      );
      return assets;
    } finally {
      setUploading(false);
    }
  }, [authSession?.user?.id, notify, refresh, snapshot.events, snapshot.media]);

  const handleDriveSyncComplete = useCallback(async () => {
    // Refresh Drive metadata only; media bytes and preview delivery stay in Google Drive.
    await refresh();
  }, [refresh]);

  const handleMarkDriveUploaded = useCallback(async (asset: MediaAsset, remoteFile: GoogleDriveFile) => {
    const nextAsset: MediaAsset = {
      ...asset,
      driveFileId: remoteFile.id,
      driveOriginalPath: remoteFile.webViewLink ?? ('https://drive.google.com/file/d/' + remoteFile.id + '/view'),
      driveModifiedTime: remoteFile.modifiedTime,
      driveOwnerId: authUserId,
    };
    let cloudSaved = false;
    if (authUserId && supabase) {
      try {
        await saveDriveOriginalReference(authUserId, nextAsset);
        await updateCloudMediaMetadata(authUserId, nextAsset);
        cloudSaved = true;
      } catch (error) {
        console.error('FRAMVIX Lens Drive metadata sync failed:', error);
      }
    }
    // Keep no local media copy after a successful Drive metadata sync.
    await saveMedia(cloudSaved ? { ...nextAsset, blob: undefined } : nextAsset);
    await refresh();
    notify(
      cloudSaved
        ? 'Original backed up to Google Drive; studio previews now load directly from Drive: ' + nextAsset.name
        : 'Original uploaded, but its Drive metadata could not sync yet; a local recovery copy was kept: ' + nextAsset.name,
      cloudSaved ? 'success' : 'info',
    );
  }, [authUserId, notify, refresh]);

  const handleFavorite = useCallback(async (asset: MediaAsset) => {
    // Cloud-backed Drive descriptors are loaded into the React snapshot without requiring
    // a duplicate IndexedDB row. Upsert the updated record instead of assuming it exists.
    const updated = { ...asset, favorite: !asset.favorite };
    await saveMedia(updated);
    await refresh();
    if (selectedPhoto?.id === asset.id) setSelectedPhoto(updated);
  }, [refresh, selectedPhoto]);

  const handleClientSelection = useCallback(async (asset: MediaAsset) => {
    const event = snapshot.events.find((item) => item.id === asset.eventId);
    const settings = { ...DEFAULT_EVENT_SETTINGS, ...event?.settings };
    if (!asset.clientSelected && settings.selectionPhase === 'locked') {
      notify('Final selections are locked by the studio.', 'error');
      return;
    }
    const selectedCount = snapshot.media.filter((item) => item.eventId === asset.eventId && item.clientSelected).length;
    if (!asset.clientSelected && settings.maxPhotoSelection > 0 && selectedCount >= settings.maxPhotoSelection) {
      notify('The final selection limit of ' + settings.maxPhotoSelection + ' photos has been reached.', 'error');
      return;
    }
    if (settings.selectionDeadline && new Date(settings.selectionDeadline + 'T23:59:59').getTime() < Date.now()) {
      notify('The photo selection deadline has passed.', 'error');
      return;
    }
    await saveMedia({ ...asset, clientSelected: !asset.clientSelected });
    await refresh();
    notify(asset.clientSelected ? 'Removed from client selection.' : 'Added to client selection.');
  }, [notify, refresh, snapshot.events, snapshot.media]);

  const handleClientFavorite = useCallback(async (asset: MediaAsset) => {
    await saveMedia({ ...asset, clientFavourited: !asset.clientFavourited });
    await refresh();
    notify(asset.clientFavourited ? 'Removed from client favourites.' : 'Added to client favourites.');
  }, [notify, refresh]);

  const handleRegisterGuest = useCallback(async (eventId: string, guest: EventGuest) => {
    const event = snapshot.events.find((item) => item.id === eventId);
    if (!event) throw new Error('Event is no longer available.');
    const guests = event.guests ?? [];
    const duplicate = guests.some((item) => (guest.mobile && item.mobile === guest.mobile) || (guest.email && item.email.toLowerCase() === guest.email.toLowerCase()));
    if (duplicate) throw new Error('This guest is already registered for the event.');
    await saveEvent({ ...event, guests: [...guests, guest], updatedAt: new Date().toISOString() });
    await refresh();
    notify('Guest registered in this local preview.', 'info');
  }, [notify, refresh, snapshot.events]);

  const handleGalleryView = useCallback(async (eventId: string) => {
    const event = snapshot.events.find((item) => item.id === eventId);
    if (!event) return;
    await saveEvent({ ...event, galleryViews: (event.galleryViews ?? 0) + 1, updatedAt: new Date().toISOString() });
    await refresh();
  }, [refresh, snapshot.events]);

  const handleGuestSearchCount = useCallback(async (eventId: string) => {
    const event = snapshot.events.find((item) => item.id === eventId);
    if (!event) return;
    await saveEvent({ ...event, guestSearches: (event.guestSearches ?? 0) + 1, updatedAt: new Date().toISOString() });
    await refresh();
  }, [refresh, snapshot.events]);

  const handleGalleryDownload = useCallback(async (eventId: string) => {
    const event = snapshot.events.find((item) => item.id === eventId);
    if (!event) return;
    await saveEvent({ ...event, downloadCount: (event.downloadCount ?? 0) + 1, updatedAt: new Date().toISOString() });
    await refresh();
  }, [refresh, snapshot.events]);

  const handleUpdateEvent = useCallback(async (event: LensEvent, action = 'Event updated') => {
    await saveEvent(event);
    let syncWarning = '';
    if (authSession?.user?.id) {
      try {
        const result = await saveEventToCloud(authSession.user.id, event);
        if (!result.synced) syncWarning = 'Saved locally. ' + result.reason;
      } catch (error) {
        syncWarning = 'Saved locally, but cloud sync failed: ' + (error instanceof Error ? error.message : 'Unknown error');
      }
    }
    await refresh();
    if (syncWarning) notify(syncWarning, 'error');
    else if (action) notify(action + ' saved.', 'success');
  }, [authSession?.user?.id, notify, refresh]);

  const handleSaveGuestAccess = useCallback(async (eventId: string, guest: EventGuest) => {
    if (!authUserId || !supabase) return;
    await saveCloudGuestAccess(authUserId, eventId, guest);
  }, [authUserId]);

  const handleRemoveGuestAccess = useCallback(async (eventId: string, guestId: string) => {
    if (!authUserId || !supabase) return;
    await deleteCloudGuestAccess(authUserId, eventId, guestId);
  }, [authUserId]);

  const handleStudioSelection = useCallback(async (eventId: string, mediaAssetId: string, selected: boolean) => {
    if (!supabase || !authUserId) {
      notify('Sign in to manage final photo selections.', 'error');
      return;
    }
    try {
      const { data, error } = await supabase.functions.invoke('gallery-access-drive', {
        body: {
          action: 'studio-selection',
          event_id: eventId,
          media_asset_id: mediaAssetId,
          selected,
        },
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || 'Could not update the final selection.');
      await refresh();
      notify(selected ? 'Photo promoted to final selection.' : 'Photo removed from final selection.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not update the final selection.', 'error');
    }
  }, [authUserId, notify, refresh]);

  const handleExportSelectedOriginals = useCallback(async (
    event: LensEvent,
    selectedMedia: MediaAsset[],
    onProgress: (completed: number, total: number, filename: string) => void,
  ) => {
    if (!authUserId || !supabase) {
      notify('Sign in to FRAMVIX Lens before exporting original photographs.', 'error');
      return;
    }
    if (!selectedMedia.length) {
      notify('No final photos are selected for album delivery.', 'info');
      return;
    }
    try {
      const archive = await buildSelectedOriginalsArchive(
        event,
        selectedMedia,
        async (asset) => {
          if (asset.blob && !asset.driveFileId) return asset.blob;
          const ownerId = asset.driveOwnerId || authUserId;
          if (!asset.driveFileId || !ownerId) {
            throw new Error('The Google Drive original is unavailable for: ' + asset.name);
          }
          return await fetchDriveMediaBlob('', asset.id, 'original', {
            studio: { ownerId, eventId: event.id },
            expectedMimeType: asset.mimeType,
            timeoutMs: 120_000,
          });
        },
        onProgress,
      );
      const safeName = event.name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '') || 'Event';
      downloadBlob(archive, 'FRAMVIX-Album-Selection-' + safeName + '.zip');
      notify(selectedMedia.length + ' original photo(s) exported for album design. Source files were not modified.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not prepare the original album-selection ZIP.', 'error');
    }
  }, [authUserId, notify]);

  const handleCreateSelectionDelivery = useCallback(async (event: LensEvent) => {
    if (!authUserId || !supabase) throw new Error('Sign in to FRAMVIX Lens before creating a Drive handoff.');
    const { data, error } = await supabase.functions.invoke('selection-delivery', {
      body: { action: 'create', event_id: event.id },
    });
    if (error || data?.error) {
      throw new Error(data?.error || error?.message || 'Could not create the selected-photo Drive handoff.');
    }
    const result = {
      folderUrl: String(data?.folder_url || ''),
      folderId: String(data?.folder_id || ''),
      fileCount: Number(data?.file_count || 0),
      designerEmail: String(data?.designer_email || 'hackerkd4@gmail.com'),
      notificationSent: data?.notification_sent === true,
    };
    if (!result.folderUrl || !result.fileCount) throw new Error('The Drive handoff did not return a completed folder. Retry from the Selections tab.');
    notify('Drive handoff ready: ' + result.fileCount + ' original photo(s) shared with ' + result.designerEmail + '.', 'success');
    return result;
  }, [authUserId, notify]);

  const handleSaveStudioWatermark = useCallback(async (settings: WatermarkSettings) => {
    if (!authUserId || !supabase) throw new Error('Sign in before changing studio watermark settings.');
    const { data: profile, error: profileError } = await supabase
      .from('studio_profiles')
      .select('brand_settings')
      .eq('owner_id', authUserId)
      .maybeSingle();
    if (profileError) throw profileError;
    const brandSettings = profile?.brand_settings && typeof profile.brand_settings === 'object'
      ? profile.brand_settings as Record<string, unknown>
      : {};
    const nextWatermark = { ...settings };
    const nextBrandSettings = { ...brandSettings, watermark: nextWatermark } as unknown as NonNullable<Json>;
    const { error } = await supabase.from('studio_profiles')
      .update({ brand_settings: nextBrandSettings })
      .eq('owner_id', authUserId);
    if (error) throw error;
    setStudioWatermark(nextWatermark);
    await refresh();
    notify('Studio-wide watermark settings saved. They now apply to every event.', 'success');
  }, [authUserId, notify, refresh]);

  const handleUploadWatermarkLogo = useCallback(async (_event: LensEvent, file: File) => {
    if (!authUserId || !supabase) throw new Error('Sign in before uploading a studio watermark logo.');
    if (!['image/png', 'image/webp'].includes(file.type)) throw new Error('Use a transparent PNG or WebP watermark logo.');
    if (file.size > 5 * 1024 * 1024) throw new Error('The watermark logo must be 5 MB or smaller.');
    const extension = file.type === 'image/webp' ? 'webp' : 'png';
    const storagePath = authUserId + '/watermark/logo.' + extension;
    const { error: uploadError } = await supabase.storage
      .from('studio-brand-assets')
      .upload(storagePath, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
    if (uploadError) throw new Error('Could not save the studio watermark logo: ' + uploadError.message);

    const { data: profile, error: profileError } = await supabase
      .from('studio_profiles')
      .select('brand_settings')
      .eq('owner_id', authUserId)
      .maybeSingle();
    if (profileError) throw profileError;
    const brandSettings = profile?.brand_settings && typeof profile.brand_settings === 'object'
      ? profile.brand_settings as Record<string, unknown>
      : {};
    const nextWatermark: WatermarkSettings = {
      ...studioWatermark,
      enabled: true,
      logoDriveFileId: 'studio-storage',
      logoStoragePath: storagePath,
      logoFileName: file.name,
      logoMimeType: file.type,
    };
    const nextBrandSettings = { ...brandSettings, watermark: nextWatermark } as unknown as NonNullable<Json>;
    const { error: saveError } = await supabase.from('studio_profiles')
      .update({ brand_settings: nextBrandSettings })
      .eq('owner_id', authUserId);
    if (saveError) throw new Error('The logo uploaded, but its studio settings could not be saved: ' + saveError.message);
    setStudioWatermark(nextWatermark);
    await refresh();
    notify('Watermark logo saved once for the whole studio.', 'success');
    return { logoDriveFileId: 'studio-storage', logoFileName: file.name };
  }, [authUserId, notify, refresh, studioWatermark]);

  const handleDriveOAuthResult = useCallback((message: string, tone: 'success' | 'error') => {
    notify(message, tone);
  }, [notify]);

  const handleConnectDrive = useCallback(async () => {
    if (!supabase) {
      notify('Supabase authentication must be configured before connecting Google Drive.', 'error');
      return;
    }
    const { data, error } = await supabase.functions.invoke('drive-connect', {
      body: { action: 'start', redirect_uri: window.location.origin + '/drive/callback' },
    });
    if (error || !data?.authorize_url) {
      notify(data?.error || error?.message || 'Could not start the secure Google Drive connection.', 'error');
      return;
    }
    window.location.assign(data.authorize_url as string);
  }, [notify]);

  const handleStudioDownload = useCallback(async (asset: MediaAsset) => {
    const event = snapshot.events.find((item) => item.id === asset.eventId);
    if (!event) throw new Error('The event for this file is unavailable.');
    const storedWatermark = { ...DEFAULT_WATERMARK_SETTINGS, ...studioWatermark };
    const watermark = {
      ...storedWatermark,
      enabled: Boolean(storedWatermark.enabled && (storedWatermark.logoStoragePath || storedWatermark.logoDriveFileId)),
    };
    const ownerId = asset.driveOwnerId ?? authUserId;
    if (asset.driveFileId && (!ownerId || !supabase)) {
      throw new Error('Sign in to the FRAMVIX Lens studio account before downloading Drive originals.');
    }
    const studio = ownerId ? { ownerId, eventId: event.id } : undefined;
    const source = asset.driveFileId && studio && supabase
      ? await fetchDriveMediaBlob('', asset.id, 'download', { studio, expectedMimeType: asset.mimeType })
      : asset.blob;
    if (!source) throw new Error('The original is not available in Drive or this browser. Re-sync the event folder.');
    const logo = watermark.enabled && (watermark.logoStoragePath || watermark.logoDriveFileId) && studio && supabase
      ? await fetchDriveMediaBlob('', undefined, 'watermark', { studio, expectedMimeType: 'image/png' })
      : null;
    const prepared = await createDeliveryBlob(source, logo, watermark);
    const baseName = asset.name.replace(/\.[^.]+$/, '') || 'framvix-media';
    const extension = asset.mimeType.startsWith('video/')
      ? (asset.name.split('.').pop() || prepared.extension).toLowerCase()
      : prepared.extension;
    const outputName = baseName + (watermark.enabled && asset.mimeType.startsWith('image/') ? '-watermarked.' : '.') + extension;
    triggerBlobDownload(prepared.blob, outputName);
    notify('Download started: ' + outputName, 'success');
  }, [authUserId, notify, snapshot.events, studioWatermark]);

  const handleSaveMedia = useCallback(async (asset: MediaAsset) => {
    await saveMedia(asset.driveFileId ? { ...asset, blob: undefined } : asset);
    if (authUserId && supabase && asset.driveFileId) {
      try {
        await updateCloudMediaMetadata(authUserId, asset);
      } catch (error) {
        notify('Saved locally, but cloud media settings did not sync: ' + (error instanceof Error ? error.message : 'Unknown error'), 'error');
      }
    }
    await refresh();
  }, [authUserId, notify, refresh]);

  const handleOpenCatEye = useCallback((eventId: string) => {
    navigate('/cateye?event=' + encodeURIComponent(eventId));
  }, [navigate]);

  const handleSignOut = useCallback(async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) notify('Could not sign out: ' + error.message, 'error');
    else notify('Signed out of FRAMVIX Lens.', 'info');
  }, [notify]);

  const handleDeletePhoto = useCallback(async (asset: MediaAsset) => {
    if (!window.confirm('Remove "' + asset.name + '" from this Lens workspace? Its original file in Google Drive will not be deleted.')) return;
    if (authSession?.user?.id && supabase) {
      try {
        await deleteMediaFromCloud(authSession.user.id, asset.id);
      } catch (error) {
        notify('Could not remove the cloud media metadata: ' + (error instanceof Error ? error.message : 'Unknown error'), 'error');
        return;
      }
    }
    await deleteMedia(asset.id);
    setSelectedPhoto(null);
    await refresh();
    notify('Removed from this Lens workspace. Any Google Drive original remains untouched.', 'info');
  }, [authSession?.user?.id, notify, refresh]);

  const handleEventExport = useCallback(async (event: LensEvent) => {
    try {
      const sourceAssets = snapshot.media.filter((asset) => asset.eventId === event.id);
      if (sourceAssets.length === 0) {
        notify('This event has no media to export yet.', 'info');
        return;
      }
      const assets = await Promise.all(sourceAssets.map(async (asset) => {
        if (asset.blob) return asset;
        const ownerId = asset.driveOwnerId ?? authUserId;
        if (!asset.driveFileId || !ownerId) throw new Error('A source file is unavailable for export: ' + asset.name);
        const blob = await fetchDriveMediaBlob('', asset.id, 'download', {
          studio: { ownerId, eventId: asset.eventId },
        });
        return { ...asset, blob };
      }));
      const watermark = { ...DEFAULT_WATERMARK_SETTINGS, ...studioWatermark };
      let watermarkLogo: Blob | null = null;
      if (watermark.enabled) {
        if (!watermark.logoStoragePath && !watermark.logoDriveFileId) throw new Error('Upload a studio watermark logo in the event Watermark tab before exporting.');
        const ownerId = assets.find((asset) => asset.driveOwnerId)?.driveOwnerId ?? authUserId;
        if (!ownerId) throw new Error('Sign in to the Studio account before exporting a watermarked archive.');
        watermarkLogo = await fetchDriveMediaBlob('', undefined, 'watermark', {
          studio: { ownerId, eventId: event.id },
        });
      }
      const archive = await buildEventArchive(event, assets, watermarkLogo);
      downloadBlob(archive, 'FRAMVIX-' + event.name.replace(/[^a-z0-9-_]+/gi, '-') + '.zip');
      notify('Event archive prepared for download.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not prepare event archive.', 'error');
    }
  }, [authUserId, notify, snapshot.media, studioWatermark]);

  const handleRefresh = useCallback(async () => {
    await refresh();
    notify('Workspace refreshed.', 'info');
  }, [notify, refresh]);

  const routeEvent = location.pathname.startsWith('/events/')
    ? snapshot.events.find((item) => item.id === location.pathname.split('/').pop())
    : undefined;

  const pageTitle = location.pathname.startsWith('/events/')
    ? 'Event workspace'
    : location.pathname.startsWith('/galleries/')
      ? 'Gallery'
      : ({
          '/': 'Main Dashboard',
          '/events': 'Events & QR',
          '/galleries': 'Client Galleries',
          '/cateye': 'CatEye AI',
          '/settings': 'Studio Settings',
        } as Record<string, string>)[location.pathname] ?? 'Workspace';

  if (location.pathname === '/client') return <ClientAccessPage />;

  if (!ready || !authReady) {
    return <div className="boot-screen"><div className="boot-mark"><Aperture size={28} /></div><div className="boot-wordmark">FRAMVIX <span>LENS</span></div><div className="boot-loader" /><p>Opening your studio workspace…</p></div>;
  }

  if (location.pathname.startsWith('/g/') || location.pathname.startsWith('/guest/')) {
    return (
      <Routes>
        <Route path="/g/:slug/:token" element={<ClientGalleryPage events={snapshot.events} media={snapshot.media} onFavorite={handleClientFavorite} onSelect={handleClientSelection} onView={handleGalleryView} onDownload={handleGalleryDownload} />} />
        <Route path="/guest/:slug/:token" element={<GuestGalleryPage events={snapshot.events} media={snapshot.media} onRegister={handleRegisterGuest} onSearch={handleGuestSearchCount} onDownload={handleGalleryDownload} />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    );
  }

  if (isSupabaseConfigured && !authSession) return <AuthScreen />;

  return (
    <div className="lens-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <img src={BRAND_LOGO} alt="FRAMVIX Studio" />
          <span className="brand-product">LENS <i /> STUDIO WORKSPACE</span>
        </div>

        <div className="nav-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {primaryLinks.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => 'side-link' + (isActive ? ' is-active' : '')}
              onClick={() => setMobileMenuOpen(false)}
            >
              <item.icon size={18} strokeWidth={1.8} />
              <span>{item.label}</span>
              {item.to === '/cateye' && <span className="nav-new">AI</span>}
            </NavLink>
          ))}
        </nav>

        <div className="nav-label nav-label-spaced">STUDIO</div>
        <button className="side-link side-link-muted" type="button" disabled title="Live Connect is planned for a later milestone.">
          <Wifi size={18} strokeWidth={1.8} />
          <span>Live Connect</span>
          <span className="nav-later">LATER</span>
        </button>
        <NavLink to="/settings" className={({ isActive }) => 'side-link' + (isActive ? ' is-active' : '')}>
          <Settings2 size={18} strokeWidth={1.8} />
          <span>Studio Settings</span>
        </NavLink>

        <div className="sidebar-bottom">
          <div className="local-status-card">
            <div className="local-status-icon"><HardDrive size={16} /></div>
            <div><strong>{authSession ? 'Cloud studio account' : 'Local workspace'}</strong><span>{authSession ? 'Events + media metadata in cloud' : 'Saved on this device'}</span></div>
            <span className="local-status-dot" />
          </div>
          <div className="studio-profile">
            <div className="studio-avatar">F</div>
            <div><strong>FRAMVIX Studio</strong><span>Photography · Films</span></div>
            <MoreHorizontal size={17} />
          </div>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div className="mobile-drawer-backdrop" onClick={() => setMobileMenuOpen(false)}>
          <div className="mobile-drawer" onClick={(event) => event.stopPropagation()}>
            <div className="mobile-drawer-head"><img src={BRAND_LOGO} alt="FRAMVIX Studio" /><button className="icon-btn" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu"><X size={19} /></button></div>
            <nav className="side-nav">
              {primaryLinks.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => 'side-link' + (isActive ? ' is-active' : '')}>
                  <item.icon size={18} /><span>{item.label}</span>
                </NavLink>
              ))}
              <NavLink to="/settings" onClick={() => setMobileMenuOpen(false)} className={({ isActive }) => 'side-link' + (isActive ? ' is-active' : '')}><Settings2 size={18} /><span>Studio Settings</span></NavLink>
            </nav>
          </div>
        </div>
      )}

      <div className="main-area">
        <div className="plan-banner">
          <div className="plan-banner-brand"><span>F</span><strong>FRAMVIX STUDIO</strong></div>
          <div className="plan-banner-message"><strong>{authSession ? 'FRAMVIX Drive-first studio' : 'Studio workspace preview'}</strong><span>{authSession ? 'Events + metadata sync · originals in Google Drive · local working copy' : 'Local mode · Your event files stay on this browser'}</span></div>
          <button onClick={() => navigate('/settings')}>Backup workspace <ArrowUpRight size={13} /></button>
        </div>
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-btn mobile-menu-btn" onClick={() => setMobileMenuOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
            <div className="topbar-crumb"><span>STUDIO OVERVIEW</span><ChevronRight size={14} /><strong>{pageTitle}</strong></div>
          </div>
          <div className="topbar-right">
            <button className="top-tool-button" onClick={() => navigate('/cateye')}><ScanFace size={15} /> CatEye AI</button>
            <button className="icon-btn top-refresh" onClick={handleRefresh} title="Refresh workspace" aria-label="Refresh workspace"><RefreshCw size={16} /></button>
            <button className="top-tool-button top-settings-button" onClick={() => navigate('/settings')}><Settings2 size={15} /> Studio Settings</button>
            {authSession && <button className="top-tool-button top-signout-button" onClick={() => void handleSignOut()}><LogOut size={15} /> Sign out</button>}
            <div className="top-avatar" title={authSession?.user.email ?? 'FRAMVIX Studio'}>{authSession?.user.email?.slice(0, 1).toUpperCase() || 'F'}</div>
          </div>
        </header>

        <main className="page-wrap">
          <Routes>
            <Route path="/drive/callback" element={<DriveOAuthCallback onComplete={handleDriveOAuthResult} />} />
            <Route path="/" element={<DashboardPage events={snapshot.events} media={snapshot.media} onNew={() => setEventDialog('new')} onOpenPhoto={setSelectedPhoto} />} />
            <Route path="/events" element={<EventsPage events={snapshot.events} media={snapshot.media} onNew={() => setEventDialog('new')} onEdit={(event) => setEventDialog(event)} onDelete={handleDeleteEvent} onUpdate={handleUpdateEvent} />} />
            <Route path="/events/:id" element={routeEvent ? <EventStudioWorkspace event={routeEvent} studioOwnerId={authUserId} studioWatermark={studioWatermark} onSaveStudioWatermark={handleSaveStudioWatermark} media={snapshot.media} uploading={uploading} onEdit={(event) => setEventDialog(event)} onUpdate={handleUpdateEvent} onUpload={handleUpload} onImportDriveFiles={handleDriveImport} onMarkDriveUploaded={handleMarkDriveUploaded} onDriveSyncComplete={handleDriveSyncComplete} onUploadWatermarkLogo={handleUploadWatermarkLogo} onConnectDrive={() => { void handleConnectDrive(); }} onOpenPhoto={setSelectedPhoto} onSaveMedia={handleSaveMedia} onFavorite={handleFavorite} onDeleteMedia={handleDeletePhoto} onExport={handleEventExport} onSaveGuestAccess={handleSaveGuestAccess} onRemoveGuestAccess={handleRemoveGuestAccess} onUpdateSelection={handleStudioSelection} onExportSelected={handleExportSelectedOriginals} onCreateSelectionDelivery={handleCreateSelectionDelivery} onDeleteEvent={handleDeleteEvent} onOpenCatEye={handleOpenCatEye} /> : <NotFoundPage />} />
            <Route path="/galleries" element={<GalleryListPage events={snapshot.events} media={snapshot.media} />} />
            <Route path="/galleries/:eventId" element={<GalleryDetailPage events={snapshot.events} media={snapshot.media} onOpenPhoto={setSelectedPhoto} onFavorite={handleFavorite} onUpload={handleUpload} uploading={uploading} onExport={handleEventExport} />} />
            <Route path="/cateye" element={<CatEyePage events={snapshot.events} media={snapshot.media} onRefresh={refresh} onOpenPhoto={setSelectedPhoto} notify={notify} />} />
            <Route path="/settings" element={<SettingsPage events={snapshot.events} media={snapshot.media} onRefresh={refresh} notify={notify} onReplace={async (data) => { await replaceWorkspace(data); await refresh(); }} />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {primaryLinks.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => 'mobile-tab' + (isActive ? ' is-active' : '')}>
            <item.icon size={19} /><span>{item.label === 'Overview' ? 'Home' : item.label === 'Smart Galleries' ? 'Galleries' : item.label}</span>
          </NavLink>
        ))}
      </nav>

      {eventDialog && (
        <EventDialog
          key={eventDialog === 'new' ? 'new' : eventDialog.id}
          event={eventDialog === 'new' ? undefined : eventDialog}
          onClose={() => setEventDialog(null)}
          onSave={handleSaveEvent}
        />
      )}

      {selectedPhoto && (
        <PhotoViewer
          asset={snapshot.media.find((item) => item.id === selectedPhoto.id) ?? selectedPhoto}
          assets={snapshot.media.filter((item) => item.eventId === selectedPhoto.eventId).sort((left, right) => left.createdAt.localeCompare(right.createdAt))}
          studioOwnerId={authUserId}
          watermarkSettings={studioWatermark}
          onNavigate={setSelectedPhoto}
          onClose={() => setSelectedPhoto(null)}
          onFavorite={handleFavorite}
          onDelete={handleDeletePhoto}
          onDownload={handleStudioDownload}
        />
      )}

      {toast && <div className={'toast toast-' + toast.tone}><span className="toast-icon">{toast.tone === 'success' ? <CheckCircle2 size={16} /> : toast.tone === 'error' ? <CircleAlert size={16} /> : <Info size={16} />}</span>{toast.message}</div>}
    </div>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>
      {action && <div className="page-heading-action">{action}</div>}
    </div>
  );
}

function PrimaryButton({ children, onClick, type = 'button', disabled = false }: { children: ReactNode; onClick?: () => void; type?: 'button' | 'submit'; disabled?: boolean }) {
  return <button className="btn-primary" type={type} onClick={onClick} disabled={disabled}>{children}</button>;
}

function StatusBadge({ status }: { status: EventStatus }) {
  const labels: Record<EventStatus, string> = {
    upcoming: 'Upcoming',
    live: 'Live',
    processing: 'Processing',
    delivered: 'Delivered',
    archived: 'Archived',
  };
  return <span className={'status-badge status-' + status}><i />{labels[status]}</span>;
}

function DashboardPage({
  events,
  media,
  onNew,
  onOpenPhoto,
}: {
  events: LensEvent[];
  media: MediaAsset[];
  onNew: () => void;
  onOpenPhoto: (asset: MediaAsset) => void;
}) {
  const navigate = useNavigate();
  const totalPhotos = media.filter((asset) => asset.mimeType.startsWith('image/')).length;
  const activeEvents = events.filter((event) => event.status !== 'archived').length;
  const activeGalleries = events.filter((event) => media.some((asset) => asset.eventId === event.id) || event.galleryEnabled).length;
  const indexedPhotos = media.filter((asset) => Boolean(asset.faceIndexedAt)).length;
  const favourites = media.filter((asset) => asset.favorite).length;
  const totalBytes = media.reduce((sum, asset) => sum + asset.size, 0);
  const upcoming = events.filter((event) => new Date(event.date + 'T23:59:59').getTime() >= Date.now() && event.status !== 'archived').length;
  const awaitingAI = media.filter((asset) => asset.mimeType.startsWith('image/') && !asset.faceIndexedAt).length;
  const recentEvents = [...events].filter((event) => event.status !== 'archived').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const recentMedia = [...media].slice(0, 5);

  return (
    <>
      <section className="dashboard-welcome">
        <div>
          <div className="eyebrow"><Aperture size={13} /> YOUR STUDIO AT A GLANCE</div>
          <h1>Studio Overview</h1>
          <p>Welcome back to FRAMVIX Studio. Here's what's happening across your events and galleries.</p>
        </div>
        <div className="welcome-actions">
          <button className="btn-outline" onClick={() => navigate('/cateye')}><ScanFace size={15} /> Start AI discovery</button>
          <PrimaryButton onClick={onNew}><Plus size={16} /> Create new event</PrimaryButton>
        </div>
      </section>

      <div className="stats-grid stats-grid-main">
        <MetricCard icon={CalendarDays} label="Total Events" value={String(events.length)} helper={activeEvents + ' active in workspace'} tone="copper" />
        <MetricCard icon={Images} label="Total Photos" value={totalPhotos.toLocaleString('en-IN')} helper={media.length.toLocaleString('en-IN') + ' photos & videos'} tone="ivory" />
        <MetricCard icon={FolderOpen} label="Client Galleries" value={String(activeGalleries)} helper="Event collections created" tone="violet" />
        <MetricCard icon={ScanFace} label="AI Indexed Photos" value={indexedPhotos.toLocaleString('en-IN')} helper="CatEye event index" tone="blue" />
      </div>

      <section className="dashboard-section">
        <div className="section-title-row">
          <div><div className="eyebrow">STUDIO OPERATIONS</div><h2>Media & activity</h2></div>
          <button className="text-action" onClick={() => navigate('/settings')}>Storage details <ArrowUpRight size={14} /></button>
        </div>
        <div className="operations-grid">
          <div className="operation-card operation-upcoming">
            <div className="operation-card-top"><span className="operation-label">UPCOMING EVENTS</span><CalendarDays size={16} /></div>
            <div className="operation-value">{upcoming}</div>
            <div className="operation-foot"><span>Scheduled shoots in your workspace</span><span className="operation-spark">↗</span></div>
          </div>
          <div className="operation-card operation-ai">
            <div className="operation-card-top"><span className="operation-label">PHOTOS TO INDEX</span><ScanFace size={16} /></div>
            <div className="operation-value">{awaitingAI.toLocaleString('en-IN')}</div>
            <div className="operation-foot"><span>Images waiting for CatEye AI</span><button onClick={() => navigate('/cateye')}>Open AI <ArrowUpRight size={12} /></button></div>
          </div>
          <div className="operation-card operation-favourites">
            <div className="operation-card-top"><span className="operation-label">FAVOURITE FRAMES</span><Heart size={16} /></div>
            <div className="operation-value">{favourites.toLocaleString('en-IN')}</div>
            <div className="operation-foot"><span>{formatBytes(totalBytes)} media stored locally</span><button onClick={() => navigate('/galleries')}>View galleries <ArrowUpRight size={12} /></button></div>
          </div>
        </div>
      </section>

      <div className="dashboard-grid dashboard-grid-gallery">
        <section className="panel events-panel">
          <PanelHeader eyebrow="EVENT MANAGEMENT" title="Recent Events" action={<button className="text-action" onClick={() => navigate('/events')}>View all <ArrowUpRight size={14} /></button>} />
          {recentEvents.length === 0 ? (
            <EmptyState icon={CalendarDays} title="No events created yet" text="Create your first wedding, engagement or studio event. Your event workspace will appear here." action={<PrimaryButton onClick={onNew}><Plus size={15} /> Create event</PrimaryButton>} />
          ) : (
            <div className="recent-event-list">
              {recentEvents.map((event) => {
                const count = media.filter((asset) => asset.eventId === event.id).length;
                return (
                  <button className="recent-event-row" key={event.id} onClick={() => navigate('/events/' + event.id)}>
                    <div className="date-tile"><strong>{new Date(event.date + 'T12:00:00').toLocaleDateString('en-IN', { day: '2-digit' })}</strong><span>{new Date(event.date + 'T12:00:00').toLocaleDateString('en-IN', { month: 'short' })}</span></div>
                    <div className="recent-event-copy"><strong>{event.name}</strong><span>{event.type} <i /> {event.venue || 'Venue not added'}</span></div>
                    <div className="recent-event-meta"><StatusBadge status={event.status} /><small>{count} files</small></div>
                    <ChevronRight size={17} className="muted-chevron" />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel quick-panel">
          <PanelHeader eyebrow="STUDIO SHORTCUTS" title="Quick Tools" />
          <QuickAction icon={CalendarDays} title="Events & QR" text="Organise shoots and event details." onClick={() => navigate('/events')} tone="copper" />
          <QuickAction icon={Images} title="Client Galleries" text="Browse and prepare media collections." onClick={() => navigate('/galleries')} tone="ivory" />
          <QuickAction icon={ScanFace} title="CatEye AI" text="Find event photographs by selfie." onClick={() => navigate('/cateye')} tone="violet" />
          <div className="privacy-footnote"><ShieldCheck size={14} /> Private local workspace · No cloud sync active.</div>
        </section>
      </div>

      <section className="panel recent-media-panel">
        <PanelHeader eyebrow="LATEST ADDED" title="Recent Media" action={<button className="text-action" onClick={() => navigate('/galleries')}>Open galleries <ArrowUpRight size={14} /></button>} />
        {recentMedia.length === 0 ? (
          <div className="media-empty"><div className="media-empty-icon"><FileImage size={23} /></div><strong>Your photo library starts here</strong><span>Open an event and upload your first photographs.</span></div>
        ) : (
          <div className="recent-media-strip">
            {recentMedia.map((asset) => <MediaThumb key={asset.id} asset={asset} onClick={() => onOpenPhoto(asset)} compact />)}
          </div>
        )}
      </section>
    </>
  );
}

function MetricCard({ icon: Icon, label, value, helper, tone }: { icon: typeof Activity; label: string; value: string; helper: string; tone: 'copper' | 'ivory' | 'violet' | 'blue' }) {
  return <div className="metric-card"><div className={'metric-icon metric-' + tone}><Icon size={18} strokeWidth={1.8} /></div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-helper">{helper}</div></div>;
}

function PanelHeader({ eyebrow, title, action }: { eyebrow: string; title: string; action?: ReactNode }) {
  return <div className="panel-heading"><div><div className="eyebrow">{eyebrow}</div><h2>{title}</h2></div>{action}</div>;
}

function QuickAction({ icon: Icon, title, text, onClick, tone }: { icon: typeof Activity; title: string; text: string; onClick: () => void; tone: string }) {
  return <button className="quick-action" onClick={onClick}><span className={'quick-action-icon quick-' + tone}><Icon size={18} /></span><span className="quick-action-copy"><strong>{title}</strong><small>{text}</small></span><ArrowUpRight size={15} /></button>;
}

function EmptyState({ icon: Icon, title, text, action }: { icon: typeof Activity; title: string; text: string; action?: ReactNode }) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={22} /></div><strong>{title}</strong><p>{text}</p>{action}</div>;
}

function EventsPage({
  events,
  media,
  onNew,
  onEdit,
  onDelete,
  onUpdate,
}: {
  events: LensEvent[];
  media: MediaAsset[];
  onNew: () => void;
  onEdit: (event: LensEvent) => void;
  onDelete: (event: LensEvent) => void;
  onUpdate: (event: LensEvent, action?: string) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'ready' | 'completed' | 'uploading' | 'selection'>('all');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [sortBy, setSortBy] = useState<'event' | 'created'>('event');
  const [view, setView] = useState<'list' | 'grid'>('list');
  const navigate = useNavigate();

  const photosCount = media.filter((asset) => asset.mimeType.startsWith('image/')).length;
  const activeCount = events.filter((event) => !['delivered', 'archived'].includes(event.status)).length;
  const readyCount = events.filter((event) => Boolean(event.settings?.published) && !['delivered', 'archived'].includes(event.status)).length;
  const completedCount = events.filter((event) => event.status === 'delivered').length;
  const uploadingCount = events.filter((event) => event.status === 'processing').length;
  const selectionCount = events.filter((event) => event.settings?.selectionPhase === 'final').length;

  const filtered = useMemo(() => {
    const value = query.toLowerCase().trim();
    return events
      .filter((event) => {
        if (filter === 'ready') return Boolean(event.settings?.published) && !['delivered', 'archived'].includes(event.status);
        if (filter === 'completed') return event.status === 'delivered';
        if (filter === 'uploading') return event.status === 'processing';
        if (filter === 'selection') return event.settings?.selectionPhase === 'final';
        return true;
      })
      .filter((event) => !value || [
        event.name,
        event.type,
        event.venue,
        event.clientName,
        event.id,
        event.date,
      ].some((field) => field.toLowerCase().includes(value)))
      .sort((first, second) => {
        const firstValue = sortBy === 'created' ? first.createdAt : first.date;
        const secondValue = sortBy === 'created' ? second.createdAt : second.date;
        return sort === 'newest' ? secondValue.localeCompare(firstValue) : firstValue.localeCompare(secondValue);
      });
  }, [events, filter, query, sort, sortBy]);

  const openShare = (event: LensEvent) => navigate('/events/' + event.id + '?tab=sharing');
  const statusChange = (event: LensEvent, status: EventStatus) => {
    void onUpdate({ ...event, status, updatedAt: new Date().toISOString() }, 'Gallery status updated');
  };

  return (
    <>
      <PageHeading eyebrow="EVENT & GALLERY MANAGEMENT" title="All Galleries" description="Manage event collections, review photo selections, control gallery access and share private galleries with clients." action={<PrimaryButton onClick={onNew}><Plus size={16} /> Add Gallery</PrimaryButton>} />
      <div className="gallery-admin-stats">
        <div><span>Total Galleries</span><strong>{events.length}</strong><i><Images size={19} /></i></div>
        <div><span>Total Photos</span><strong>{photosCount.toLocaleString('en-IN')}</strong><i className="stat-orange"><FileImage size={19} /></i></div>
        <div><span>Active Projects</span><strong>{activeCount}</strong><i className="stat-green"><Activity size={19} /></i></div>
      </div>

      <div className="gallery-status-tabs">
        {([
          ['all', 'All', events.length],
          ['ready', 'Ready', readyCount],
          ['completed', 'Completed', completedCount],
          ['uploading', 'Uploading', uploadingCount],
          ['selection', 'In Selection', selectionCount],
        ] as Array<[typeof filter, string, number]>).map(([value, label, count]) => (
          <button key={value} className={filter === value ? 'is-active' : ''} onClick={() => setFilter(value)}>
            {filter === value && <i />} {label} <span>({count})</span>
          </button>
        ))}
      </div>

      <div className="gallery-admin-toolbar">
        <label className="search-box"><Search size={15} /><input value={query} onChange={(change) => setQuery(change.target.value)} placeholder="Search by Name, ID or Date" /></label>
        <div className="toolbar-select"><select value={sortBy} onChange={(change) => setSortBy(change.target.value as 'event' | 'created')}><option value="created">Created Date</option><option value="event">Event Date</option></select><ChevronDown size={13} /></div>
        <div className="toolbar-select"><select value={sort} onChange={(change) => setSort(change.target.value as 'newest' | 'oldest')}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select><ChevronDown size={13} /></div>
        <div className="gallery-admin-toolbar-actions">
          <PrimaryButton onClick={onNew}><Plus size={14} /> Add Gallery</PrimaryButton>
          <div className="gallery-view-toggle"><button className={view === 'list' ? 'is-active' : ''} onClick={() => setView('list')} title="List view"><List size={15} /></button><button className={view === 'grid' ? 'is-active' : ''} onClick={() => setView('grid')} title="Grid view"><Grid2X2 size={15} /></button></div>
        </div>
        <span className="toolbar-count">{filtered.length} / {events.length}</span>
      </div>

      {filtered.length === 0 ? (
        <div className="panel empty-events-panel"><EmptyState icon={query ? Search : CalendarDays} title={events.length === 0 ? 'No galleries created yet' : 'No galleries match this view'} text={events.length === 0 ? 'Create your first wedding, engagement or studio event. Each one receives its own gallery workspace.' : 'Try another search or status filter.'} action={events.length === 0 ? <PrimaryButton onClick={onNew}><Plus size={15} /> Create first gallery</PrimaryButton> : undefined} /></div>
      ) : view === 'list' ? (
        <div className="gallery-table-wrap">
          <table className="gallery-admin-table">
            <thead><tr><th>SR</th><th>IMAGE</th><th>EVENT ID</th><th>EVENT DATE</th><th>EVENT / COUPLE NAME</th><th>STATUS</th><th>CREATED DATE</th><th>TOTAL PHOTOS</th><th>GUESTS</th><th>ACTION</th></tr></thead>
            <tbody>
              {filtered.map((event, index) => {
                const eventAssets = media.filter((asset) => asset.eventId === event.id);
                const photoCount = eventAssets.filter((asset) => asset.mimeType.startsWith('image/')).length;
                const cover = eventAssets.find((asset) => asset.id === event.coverMediaId) ?? eventAssets.find((asset) => asset.mimeType.startsWith('image/'));
                return (
                  <tr key={event.id}>
                    <td>{index + 1}</td>
                    <td><button className="gallery-table-thumb" onClick={() => navigate('/events/' + event.id)}>{cover ? <TableMediaPreview asset={cover} /> : <Aperture size={19} />}</button></td>
                    <td><span className="gallery-id">{event.id.slice(-5).toUpperCase()}</span></td>
                    <td>{formatDate(event.date)}</td>
                    <td><button className="gallery-table-name" onClick={() => navigate('/events/' + event.id)}>{event.name}</button><small>{event.type}{event.venue ? ' · ' + event.venue : ''}</small></td>
                    <td><select className={'gallery-status-select status-' + event.status} value={event.status} onChange={(change) => statusChange(event, change.target.value as EventStatus)}><option value="upcoming">Upcoming</option><option value="live">Live</option><option value="processing">Processing</option><option value="delivered">Completed</option><option value="archived">Archived</option></select></td>
                    <td>{new Date(event.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                    <td>{photoCount.toLocaleString('en-IN')}</td>
                    <td>{(event.guests ?? []).length}</td>
                    <td><div className="gallery-table-actions"><button className="gallery-share-button" onClick={() => openShare(event)}><QrCode size={13} /> Share</button><button className="mini-icon-btn" title="Open event workspace" onClick={() => navigate('/events/' + event.id)}><MoreHorizontal size={15} /></button></div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="event-card-grid">
          {filtered.map((event) => {
            const eventAssets = media.filter((asset) => asset.eventId === event.id);
            const cover = eventAssets.find((asset) => asset.id === event.coverMediaId) ?? eventAssets.find((asset) => asset.mimeType.startsWith('image/'));
            return (
              <article className="event-card" key={event.id}>
                <button className="event-cover" onClick={() => navigate('/events/' + event.id)}>
                  {cover ? <MediaThumb asset={cover} onClick={() => navigate('/events/' + event.id)} compact /> : <div className="event-cover-empty"><Aperture size={29} /><span>FRAMVIX / EVENT</span></div>}
                  <span className="event-cover-count"><Images size={12} /> {eventAssets.length} files</span>
                </button>
                <div className="event-card-body">
                  <div className="event-card-overline"><span>{event.type}</span><StatusBadge status={event.status} /></div>
                  <button className="event-card-title" onClick={() => navigate('/events/' + event.id)}>{event.name}</button>
                  <div className="event-meta-row"><CalendarDays size={13} />{formatDate(event.date)}</div>
                  <div className="event-meta-row"><UserRound size={13} />{event.clientName || 'Client not added'}</div>
                  <div className="event-card-footer">
                    <button className="event-open-link" onClick={() => navigate('/events/' + event.id)}>Open workspace <ArrowRight size={14} /></button>
                    <div className="event-card-tools"><button className="mini-icon-btn" title="Share gallery" onClick={() => openShare(event)}><QrCode size={13} /></button><button className="mini-icon-btn" title="Edit event" onClick={() => onEdit(event)}><Pencil size={14} /></button><button className="mini-icon-btn mini-danger" title="Delete event" onClick={() => onDelete(event)}><Trash2 size={14} /></button></div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

function TableMediaPreview({ asset }: { asset: MediaAsset }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!asset.blob || asset.driveFileId) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob, asset.driveFileId]);
  if (asset.driveFileId && asset.driveOwnerId) {
    return <DriveMediaImage token="" studioOwnerId={asset.driveOwnerId} eventId={asset.eventId} mediaAssetId={asset.id} variant="thumbnail" alt={asset.name} />;
  }
  return url ? <img src={url} alt={asset.name} /> : null;
}

function GalleryListPage({ events, media }: { events: LensEvent[]; media: MediaAsset[] }) {
  const navigate = useNavigate();
  const items = events.map((event) => {
    const assets = media.filter((asset) => asset.eventId === event.id);
    return { event, assets, cover: assets.find((asset) => asset.mimeType.startsWith('image/')) };
  }).filter((item) => item.assets.length > 0 || item.event.galleryEnabled);

  return (
    <>
      <PageHeading eyebrow="PHOTO COLLECTIONS" title="Smart galleries." description="Browse every event collection, preview photographs, save favourites and prepare delivery archives." />
      {items.length === 0 ? (
        <div className="panel gallery-empty"><EmptyState icon={Images} title="Your galleries are waiting" text="Create an event and upload photographs. Each event automatically gets its own private gallery in this browser." action={<PrimaryButton onClick={() => navigate('/events')}>Go to events <ArrowRight size={14} /></PrimaryButton>} /></div>
      ) : (
        <div className="gallery-collection-grid">
          {items.map(({ event, assets, cover }) => (
            <article className="gallery-collection-card" key={event.id}>
              <div className="gallery-collection-cover">
                {cover ? <MediaThumb asset={cover} onClick={() => navigate('/galleries/' + event.id)} compact /> : <div className="gallery-cover-placeholder"><Images size={30} /><span>NO COVER YET</span></div>}
                <span className="gallery-collection-count">{assets.length} FILES</span>
              </div>
              <button type="button" className="gallery-collection-copy" onClick={() => navigate('/galleries/' + event.id)}>
                <div className="event-card-overline"><span>{event.type}</span><span>{formatDate(event.date)}</span></div>
                <h3>{event.name}</h3>
                <div className="gallery-collection-footer"><span><Heart size={13} /> {assets.filter((asset) => asset.favorite).length} favourites</span><span>Open gallery <ArrowRight size={14} /></span></div>
              </button>
            </article>
          ))}
        </div>
      )}
      <div className="gallery-local-note"><Info size={14} /> These are local studio galleries, not public guest links. Online client delivery will be connected with a separate Lens backend later.</div>
    </>
  );
}

function GalleryDetailPage({
  events,
  media,
  onOpenPhoto,
  onFavorite,
  onUpload,
  uploading,
  onExport,
}: {
  events: LensEvent[];
  media: MediaAsset[];
  onOpenPhoto: (asset: MediaAsset) => void;
  onFavorite: (asset: MediaAsset) => void;
  onUpload: (eventId: string, files: FileList | File[]) => void;
  uploading: boolean;
  onExport: (event: LensEvent) => void;
}) {
  const { eventId = '' } = useParams();
  const event = events.find((item) => item.id === eventId);
  const assets = media.filter((asset) => asset.eventId === eventId);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'favorites' | 'photos' | 'videos'>('all');
  const filtered = assets.filter((asset) => {
    const matchesQuery = asset.name.toLowerCase().includes(query.toLowerCase());
    const matchesFilter = filter === 'all'
      || (filter === 'favorites' && asset.favorite)
      || (filter === 'photos' && asset.mimeType.startsWith('image/'))
      || (filter === 'videos' && asset.mimeType.startsWith('video/'));
    return matchesQuery && matchesFilter;
  });
  const navigate = useNavigate();

  if (!event) return <div className="panel"><EmptyState icon={Images} title="Gallery not found" text="Return to your gallery collections." action={<PrimaryButton onClick={() => navigate('/galleries')}>All galleries</PrimaryButton>} /></div>;

  const handleUpload = (change: ChangeEvent<HTMLInputElement>) => {
    if (change.target.files) onUpload(eventId, change.target.files);
    change.target.value = '';
  };

  return (
    <>
      <button className="back-link" onClick={() => navigate('/galleries')}><ArrowLeft size={14} /> All galleries</button>
      <PageHeading eyebrow={event.type.toUpperCase() + ' / EVENT GALLERY'} title={event.name} description={formatDate(event.date) + ' · ' + (event.venue || 'Venue not added')} action={<div className="page-heading-buttons"><button className="btn-outline" onClick={() => onExport(event)} disabled={!assets.length}><Download size={14} /> Export ZIP</button><label className="btn-primary upload-label" htmlFor="gallery-upload"><Upload size={14} />{uploading ? 'Adding…' : 'Add media'}<input id="gallery-upload" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,video/quicktime" disabled={uploading} onChange={handleUpload} /></label></div>} />
      <div className="gallery-toolbar">
        <label className="search-box"><Search size={15} /><input value={query} onChange={(change) => setQuery(change.target.value)} placeholder="Search file names" /></label>
        <div className="gallery-filter-group">
          {(['all', 'photos', 'videos', 'favorites'] as const).map((item) => <button key={item} className={filter === item ? 'is-selected' : ''} onClick={() => setFilter(item)}>{item === 'all' ? 'All files' : item === 'favorites' ? 'Favourites' : item === 'photos' ? 'Photos' : 'Videos'}</button>)}
        </div>
        <span className="toolbar-count">{filtered.length} files</span>
      </div>
      {filtered.length === 0 ? <div className="panel gallery-empty"><EmptyState icon={Images} title={assets.length === 0 ? 'No media in this gallery' : 'No matching files'} text={assets.length === 0 ? 'Upload your selected event photographs and videos to build this gallery.' : 'Try another search or filter.'} /></div> : <MediaGrid assets={filtered} onOpen={onOpenPhoto} onFavorite={onFavorite} />}
      <div className="gallery-local-note"><ShieldCheck size={14} /> Guest access and public share links are intentionally unavailable in local-first mode.</div>
    </>
  );
}

function MediaGrid({ assets, onOpen, onFavorite }: { assets: MediaAsset[]; onOpen: (asset: MediaAsset) => void; onFavorite?: (asset: MediaAsset) => void }) {
  return <div className="media-grid">{assets.map((asset) => <MediaThumb key={asset.id} asset={asset} onClick={() => onOpen(asset)} onFavorite={onFavorite ? () => onFavorite(asset) : undefined} />)}</div>;
}

function MediaThumb({ asset, onClick, onFavorite, compact = false }: { asset: MediaAsset; onClick: () => void; onFavorite?: () => void; compact?: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!asset.blob || asset.driveFileId) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob, asset.driveFileId]);
  const isVideo = asset.mimeType.startsWith('video/');
  return (
    <article className={'media-card' + (compact ? ' media-compact' : '')}>
      <button className="media-preview" onClick={onClick} title={asset.name}>
        {asset.driveFileId && asset.driveOwnerId
          ? <DriveMediaImage token="" studioOwnerId={asset.driveOwnerId} eventId={asset.eventId} mediaAssetId={asset.id} variant="thumbnail" alt={asset.name} />
          : url && (isVideo ? <video src={url} muted preload="metadata" /> : <img src={url} alt={asset.name} loading="lazy" />)}
        {isVideo && <span className="video-kind"><FileVideo size={18} /> VIDEO</span>}
        <span className="media-view"><Eye size={15} /> View</span>
      </button>
      {!compact && <div className="media-card-info"><div className="media-file-copy"><strong title={asset.name}>{asset.name}</strong><span>{formatBytes(asset.size)} · {formatDate(asset.createdAt.slice(0, 10))}</span></div>{onFavorite && <button className={'favorite-btn' + (asset.favorite ? ' is-favorite' : '')} onClick={onFavorite} title={asset.favorite ? 'Remove favourite' : 'Add favourite'}><Heart size={16} fill={asset.favorite ? 'currentColor' : 'none'} /></button>}</div>}
    </article>
  );
}

function PhotoViewer({ asset, assets, studioOwnerId, watermarkSettings, onNavigate, onClose, onFavorite, onDelete, onDownload }: { asset: MediaAsset; assets: MediaAsset[]; studioOwnerId?: string; watermarkSettings: WatermarkSettings; onNavigate: (asset: MediaAsset) => void; onClose: () => void; onFavorite: (asset: MediaAsset) => void; onDelete: (asset: MediaAsset) => void; onDownload: (asset: MediaAsset) => Promise<void> }) {
  const [url, setUrl] = useState('');
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const assetIndex = Math.max(0, assets.findIndex((item) => item.id === asset.id));
  const canNavigate = assets.length > 1;
  const navigate = useCallback((direction: -1 | 1) => {
    if (!canNavigate) return;
    const nextIndex = Math.min(assets.length - 1, Math.max(0, assetIndex + direction));
    if (nextIndex !== assetIndex) onNavigate(assets[nextIndex]);
  }, [canNavigate, assets, assetIndex, onNavigate]);
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowLeft') { event.preventDefault(); navigate(-1); }
      if (event.key === 'ArrowRight') { event.preventDefault(); navigate(1); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, assets, assetIndex, navigate]);
  useEffect(() => {
    if (!asset.blob || asset.driveFileId) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(asset.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [asset.blob, asset.driveFileId]);
  useEffect(() => {
    setNaturalSize(null);
    setDownloadError('');
  }, [asset.id]);
  useEffect(() => {
    const updateViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);
  const isVideo = asset.mimeType.startsWith('video/');
  const handleMediaLoad = (width: number, height: number) => {
    if (width > 0 && height > 0) setNaturalSize({ width, height });
  };
  const maxPhotoWidth = Math.min(viewport.width * 0.78, 1040);
  const maxPhotoHeight = Math.min(viewport.height * 0.64, 640);
  const photoScale = naturalSize
    ? Math.min(maxPhotoWidth / naturalSize.width, maxPhotoHeight / naturalSize.height, 1)
    : 1;
  const stageWidth = naturalSize ? Math.max(1, Math.round(naturalSize.width * photoScale)) : Math.min(maxPhotoWidth, 420);
  const stageHeight = naturalSize ? Math.max(1, Math.round(naturalSize.height * photoScale)) : Math.min(maxPhotoHeight, 300);
  const handleDownloadClick = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError('');
    try {
      await onDownload(asset);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'Could not prepare the original download.');
    } finally {
      setDownloading(false);
    }
  };
  return (
    <div className="viewer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="photo-viewer" role="dialog" aria-modal="true" aria-label="Media preview">
        <div className="viewer-top">
          <div><strong>{asset.name}</strong><span>{formatBytes(asset.size)} · {formatDate(asset.createdAt.slice(0, 10))}</span></div>
          {canNavigate && <span className="viewer-counter">{assetIndex + 1} / {assets.length}</span>}
          <button className="icon-btn" onClick={onClose} aria-label="Close preview"><X size={19} /></button>
        </div>
        {canNavigate && <button className="viewer-nav viewer-nav-prev" onClick={() => navigate(-1)} disabled={assetIndex === 0} aria-label="Previous photo"><ChevronLeft size={22} /></button>}
        <div className="viewer-stage" style={{ width: stageWidth, height: stageHeight }}>
          {asset.driveFileId && asset.driveOwnerId
            ? <DriveMediaImage
                token=""
                studioOwnerId={asset.driveOwnerId}
                eventId={asset.eventId}
                mediaAssetId={asset.id}
                // The hosted v4 proxy understands "download" for studio-authenticated originals.
                // "original" is recognised only by the newer, not-yet-deployed function.
                variant={isVideo ? 'thumbnail' : 'download'}
                mimeType={asset.mimeType}
                onImageLoad={handleMediaLoad}
                alt={asset.name}
                loading="eager"
                className="viewer-original-image"
              />
            : url && (isVideo
              ? <video className="viewer-original-image" src={url} controls autoPlay onLoadedMetadata={(event) => handleMediaLoad(event.currentTarget.videoWidth, event.currentTarget.videoHeight)} />
              : <img className="viewer-original-image" src={url} alt={asset.name} onLoad={(event) => handleMediaLoad(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />)}
          {!isVideo && watermarkSettings.enabled && (watermarkSettings.logoStoragePath || watermarkSettings.logoDriveFileId) && (asset.driveOwnerId || studioOwnerId) && (
            <div
              className="studio-viewer-watermark"
              style={{
                width: Math.max(5, Math.min(35, watermarkSettings.sizePercent)) + '%',
                opacity: Math.max(8, Math.min(100, watermarkSettings.opacity)) / 100,
                left: watermarkSettings.position.includes('left') ? '4%' : watermarkSettings.position === 'center' ? '50%' : undefined,
                right: watermarkSettings.position.includes('right') ? '4%' : undefined,
                top: watermarkSettings.position.includes('top') ? '4%' : watermarkSettings.position === 'center' ? '50%' : undefined,
                bottom: watermarkSettings.position.includes('bottom') ? '4%' : undefined,
                transform: watermarkSettings.position === 'center' ? 'translate(-50%, -50%)' : undefined,
              }}
            >
              <DriveMediaImage token="" studioOwnerId={asset.driveOwnerId ?? studioOwnerId} eventId={asset.eventId} variant="watermark" alt="FRAMVIX Studio watermark" loading="eager" />
            </div>
          )}
          {isVideo && asset.driveFileId && <p className="viewer-private">Video original is safely stored in Google Drive. Open Drive to play or hand it over.</p>}
        </div>
        {canNavigate && <button className="viewer-nav viewer-nav-next" onClick={() => navigate(1)} disabled={assetIndex === assets.length - 1} aria-label="Next photo"><ChevronRight size={22} /></button>}
        <div className="viewer-bottom">
          <span className="viewer-private"><ShieldCheck size={14} /> {asset.driveFileId ? 'Private Google Drive source' : 'Local recovery file'}</span>
          <div className="viewer-actions">
            <button className={'btn-outline' + (asset.favorite ? ' is-active' : '')} onClick={() => onFavorite(asset)}><Heart size={14} fill={asset.favorite ? 'currentColor' : 'none'} />{asset.favorite ? 'Favourited' : 'Favourite'}</button>
            <button className="btn-outline" onClick={() => void handleDownloadClick()} disabled={downloading}><Download size={14} /> {downloading ? 'Preparing…' : 'Download'}</button>
            <button className="btn-outline btn-danger-outline" onClick={() => onDelete(asset)}><Trash2 size={14} /> Delete</button>
          </div>
          {downloadError && <p className="viewer-download-error" role="alert">{downloadError}</p>}
        </div>
      </section>
    </div>
  );
}

function EventDialog({ event, onClose, onSave }: { event?: LensEvent; onClose: () => void; onSave: (draft: EventDraft, existing?: LensEvent) => void }) {
  const [name, setName] = useState(event?.name ?? '');
  const [type, setType] = useState(event?.type ?? 'Wedding');
  const [date, setDate] = useState(event?.date ?? new Date().toISOString().slice(0, 10));
  const [venue, setVenue] = useState(event?.venue ?? '');
  const [clientName, setClientName] = useState(event?.clientName ?? '');
  const [clientPhone, setClientPhone] = useState(event?.clientPhone ?? '');
  const [notes, setNotes] = useState(event?.notes ?? '');
  const [galleryWelcome, setGalleryWelcome] = useState(event?.galleryWelcome ?? 'The beautiful moments, thoughtfully captured and gathered in one place.');
  const [status, setStatus] = useState<EventStatus>(event?.status ?? 'upcoming');

  const submit = (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    if (!name.trim() || !date) return;
    const draft: EventDraft = {
      name: name.trim(),
      type,
      date,
      venue: venue.trim(),
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim(),
      notes: notes.trim(),
      galleryWelcome: galleryWelcome.trim(),
    };
    if (event) onSave({ ...draft, status } as EventDraft, { ...event, status });
    else onSave(draft);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(eventMouse) => { if (eventMouse.target === eventMouse.currentTarget) onClose(); }}>
      <section className="event-modal" role="dialog" aria-modal="true" aria-labelledby="event-modal-heading">
        <div className="modal-heading"><div><div className="eyebrow">{event ? 'UPDATE STUDIO RECORD' : 'NEW STUDIO RECORD'}</div><h2 id="event-modal-heading">{event ? 'Edit event.' : 'Create an event.'}</h2><p>Keep all the essential event details in one place.</p></div><button className="icon-btn" onClick={onClose} aria-label="Close dialog"><X size={19} /></button></div>
        <form onSubmit={submit}>
          <div className="form-grid">
            <div className="form-field form-field-wide"><label htmlFor="event-name">Event name <b>*</b></label><input id="event-name" value={name} onChange={(change) => setName(change.target.value)} required placeholder="e.g. Aditi & Rohan Wedding" autoFocus /></div>
            <div className="form-field"><label htmlFor="event-type">Event type</label><select id="event-type" value={type} onChange={(change) => setType(change.target.value)}><option>Wedding</option><option>Engagement</option><option>Reception</option><option>Mehendi</option><option>Haldi</option><option>Pre-wedding</option><option>Birthday</option><option>Corporate</option><option>Other</option></select></div>
            <div className="form-field"><label htmlFor="event-date">Event date <b>*</b></label><input id="event-date" type="date" value={date} onChange={(change) => setDate(change.target.value)} required /></div>
            <div className="form-field"><label htmlFor="event-client">Client name</label><input id="event-client" value={clientName} onChange={(change) => setClientName(change.target.value)} placeholder="Client or couple name" /></div>
            <div className="form-field"><label htmlFor="event-phone">Client phone</label><input id="event-phone" value={clientPhone} onChange={(change) => setClientPhone(change.target.value)} placeholder="Optional contact number" /></div>
            <div className="form-field form-field-wide"><label htmlFor="event-venue">Venue / location</label><input id="event-venue" value={venue} onChange={(change) => setVenue(change.target.value)} placeholder="Venue, city or address" /></div>
            {event && <div className="form-field"><label htmlFor="event-status">Event status</label><select id="event-status" value={status} onChange={(change) => setStatus(change.target.value as EventStatus)}><option value="upcoming">Upcoming</option><option value="live">Live</option><option value="processing">Processing</option><option value="delivered">Delivered</option><option value="archived">Archived</option></select></div>}
            <div className="form-field form-field-wide"><label htmlFor="event-notes">Studio notes</label><textarea id="event-notes" value={notes} onChange={(change) => setNotes(change.target.value)} rows={3} placeholder="Shoot brief, deliverables, schedule or reminders…" /></div>
            <div className="form-field form-field-wide"><label htmlFor="event-gallery-welcome">Client gallery welcome message</label><textarea id="event-gallery-welcome" value={galleryWelcome} onChange={(change) => setGalleryWelcome(change.target.value)} rows={2} placeholder="A personal note for the couple and their family…" /></div>
          </div>
          <div className="modal-footer"><span><ShieldCheck size={14} /> Saved to this browser</span><div><button type="button" className="btn-outline" onClick={onClose}>Cancel</button><PrimaryButton type="submit"><Check size={15} /> {event ? 'Save changes' : 'Create event'}</PrimaryButton></div></div>
        </form>
      </section>
    </div>
  );
}

function CatEyePage({
  events,
  media,
  onRefresh,
  onOpenPhoto,
  notify,
}: {
  events: LensEvent[];
  media: MediaAsset[];
  onRefresh: () => Promise<WorkspaceSnapshot>;
  onOpenPhoto: (asset: MediaAsset) => void;
  notify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}) {
  const currentLocation = useLocation();
  const requestedEventId = new URLSearchParams(currentLocation.search).get('event') ?? '';
  const [selectedEvent, setSelectedEvent] = useState(requestedEventId || events[0]?.id || '');
  const [indexConsent, setIndexConsent] = useState(false);
  const [guestConsent, setGuestConsent] = useState(false);
  const [engineReady, setEngineReady] = useState(false);
  const [engineLoading, setEngineLoading] = useState(false);
  const [engineMessage, setEngineMessage] = useState('AI models have not been loaded on this device yet.');
  const [indexing, setIndexing] = useState(false);
  const [indexProgress, setIndexProgress] = useState({ done: 0, total: 0 });
  const [selfie, setSelfie] = useState<File | null>(null);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<Array<{ media: MediaAsset; distance: number }>>([]);
  const [threshold, setThreshold] = useState(0.55);
  const [error, setError] = useState('');
  const event = events.find((item) => item.id === selectedEvent);
  const eventMedia = media.filter((item) => item.eventId === selectedEvent);
  const images = eventMedia.filter((item) => item.mimeType.startsWith('image/'));
  const indexedImages = images.filter((item) => item.faceIndexedAt);
  const searchableImages = images.filter((item) => item.faceDescriptors.length > 0);
  const detectedFaces = indexedImages.reduce((total, item) => total + item.faceDescriptors.length, 0);

  useEffect(() => {
    if (requestedEventId && events.some((eventItem) => eventItem.id === requestedEventId)) {
      setSelectedEvent(requestedEventId);
      return;
    }
    if (events.length && !events.some((eventItem) => eventItem.id === selectedEvent)) setSelectedEvent(events[0].id);
  }, [events, requestedEventId, selectedEvent]);

  const handleLoadEngine = async () => {
    setEngineLoading(true);
    setError('');
    try {
      await loadFaceModels(setEngineMessage);
      setEngineReady(true);
      notify('CatEye AI models are ready on this device.');
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : 'Could not load CatEye AI models.';
      setError(message);
      notify(message, 'error');
    } finally {
      setEngineLoading(false);
    }
  };

  const handleIndex = async () => {
    if (!selectedEvent || !indexConsent) return;
    setIndexing(true);
    setError('');
    try {
      if (supabase) {
        const { data: consentData, error: consentError } = await supabase.functions.invoke('gallery-access-drive', {
          body: {
            action: 'set-face-index-consent',
            event_id: selectedEvent,
            accepted: true,
          },
        });
        if (consentError || consentData?.error) {
          throw new Error(consentData?.error || consentError?.message || 'Could not record studio face-index consent.');
        }
      }

      const targets = images.filter((asset) =>
        !asset.faceIndexedAt ||
        (Boolean(supabase) && !asset.faceIndexCloudSyncedAt)
      );
      const needsModel = targets.some((asset) => !asset.faceIndexedAt);
      if (needsModel && !engineReady) {
        await loadFaceModels(setEngineMessage);
        setEngineReady(true);
      }
      setIndexProgress({ done: 0, total: targets.length });
      let cloudFailed = 0;
      let sourceFailed = 0;
      let totalFaces = 0;
      let photosWithoutFaces = 0;
      const sourceErrors: string[] = [];
      const cloudErrors: string[] = [];

      for (let index = 0; index < targets.length; index += 1) {
        const asset = targets[index];
        let descriptors = asset.faceDescriptors ?? [];
        let indexedAt = asset.faceIndexedAt;
        let faceIndexCloudSyncedAt = asset.faceIndexCloudSyncedAt;

        if (!asset.faceIndexedAt) {
          try {
            const sourceBlob = asset.blob ?? (asset.driveFileId && asset.driveOwnerId
              ? await fetchDriveMediaBlob('', asset.id, 'preview', {
                  studio: { ownerId: asset.driveOwnerId, eventId: asset.eventId },
                  timeoutMs: 60_000,
                })
              : null);
            if (!sourceBlob) throw new Error('The original photo is unavailable. Sync it from Google Drive and retry.');
            const scan = await extractFaceDescriptors(sourceBlob);
            descriptors = scan.descriptors;
            indexedAt = new Date().toISOString();
            totalFaces += scan.faceCount;
            if (scan.faceCount === 0) photosWithoutFaces += 1;
          } catch (sourceError) {
            sourceFailed += 1;
            const detail = sourceError instanceof Error ? sourceError.message : String(sourceError);
            sourceErrors.push(asset.name + ': ' + detail);
            // Keep this photo retryable. A failed Drive read or image decode is not a completed face scan.
            await saveMedia({
              ...asset,
              blob: asset.driveFileId ? undefined : asset.blob,
              faceIndexCloudSyncedAt: undefined,
            });
            setIndexProgress({ done: index + 1, total: targets.length });
            continue;
          }
        } else {
          totalFaces += descriptors.length;
        }

        if (supabase) {
          const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
          if (isUuid(selectedEvent) && isUuid(asset.id)) {
            const { data, error: syncError } = await supabase.functions.invoke('gallery-access-drive', {
              body: {
                action: 'index-faces',
                event_id: selectedEvent,
                media_asset_id: asset.id,
                descriptors,
              },
            });
            const expectedFaces = descriptors.length;
            const syncedFaces = Number(data?.indexed_faces ?? 0);
            if (syncError || data?.error || syncedFaces !== expectedFaces) {
              cloudFailed += 1;
              faceIndexCloudSyncedAt = undefined;
              cloudErrors.push(asset.name + ': ' + (data?.error || syncError?.message || 'The cloud index count did not match the detected faces.'));
            } else {
              faceIndexCloudSyncedAt = new Date().toISOString();
            }
          } else {
            cloudFailed += 1;
            faceIndexCloudSyncedAt = undefined;
            cloudErrors.push(asset.name + ': invalid event or photo ID for cloud indexing.');
          }
        }

        await saveMedia({
          ...asset,
          blob: asset.driveFileId ? undefined : asset.blob,
          faceDescriptors: descriptors,
          faceIndexedAt: indexedAt,
          faceIndexCloudSyncedAt,
        });
        setIndexProgress({ done: index + 1, total: targets.length });
      }

      await onRefresh();
      setIndexConsent(false);
      setEngineMessage(sourceFailed || cloudFailed
        ? 'Indexing finished with issues. Review the error details and retry failed photos.'
        : (supabase
          ? 'Private event index sync complete. Guest searches run against the server index; selfie files stay on the guest device.'
          : 'Local index complete. Connect the Lens cloud project to enable cross-device guest search.'));
      const issueSummary = [
        sourceFailed ? sourceFailed + ' photo(s) could not be scanned. ' + sourceErrors.slice(0, 3).join(' | ') : '',
        cloudFailed ? cloudFailed + ' photo(s) could not sync to the private cloud index. ' + cloudErrors.slice(0, 3).join(' | ') : '',
      ].filter(Boolean).join(' ');
      if (issueSummary) {
        setError(issueSummary);
        notify('Face indexing finished with ' + (sourceFailed + cloudFailed) + ' issue(s). Review the CatEye error details.', 'error');
      } else if (targets.length === 0) {
        notify('All event photos are already indexed and synced to the cloud.', 'success');
      } else if (totalFaces === 0) {
        setError('The scan completed, but no faces were detected in the selected photos. Use clear, face-visible images and try again.');
        notify('No faces were detected in these photos.', 'info');
      } else if (supabase) {
        notify('Indexed ' + totalFaces + ' face(s) and synced ' + targets.length + ' photo(s) to the private cloud index. ' + photosWithoutFaces + ' photo(s) had no detectable faces.', 'success');
      } else {
        notify('Indexed ' + totalFaces + ' face(s) locally. Cloud sync is unavailable.', 'info');
      }
    } catch (indexError) {
      const message = indexError instanceof Error ? indexError.message : 'Could not index event photographs.';
      setError(message);
      notify(message, 'error');
    } finally {
      setIndexing(false);
    }
  };

  const handleClearIndex = async () => {
    if (!selectedEvent) return;
    if (!window.confirm('Delete this event’s private face index from the cloud and this browser? Original Drive photos and videos will remain.')) return;
    try {
      if (supabase) {
        const { data, error: clearError } = await supabase.functions.invoke('gallery-access-drive', {
          body: { action: 'clear-face-index', event_id: selectedEvent },
        });
        if (clearError || data?.error) throw new Error(data?.error || clearError?.message || 'Could not clear the private cloud face index.');
      }
      const count = await clearFaceIndex(selectedEvent);
      await onRefresh();
      setResults([]);
      notify('Face index cleared for ' + count + ' local photo(s).', 'info');
    } catch (clearError) {
      const message = clearError instanceof Error ? clearError.message : 'Could not clear the event face index.';
      setError(message);
      notify(message, 'error');
    }
  };

  const handleSelfieChange = (change: ChangeEvent<HTMLInputElement>) => {
    setSelfie(change.target.files?.[0] ?? null);
    setResults([]);
    setError('');
    change.target.value = '';
  };

  const handleSearch = async () => {
    if (!selfie || !guestConsent || searchableImages.length === 0) return;
    setSearching(true);
    setError('');
    try {
      if (!engineReady) {
        await loadFaceModels(setEngineMessage);
        setEngineReady(true);
      }
      const indexed = searchableImages.map((asset) => ({ mediaId: asset.id, descriptors: asset.faceDescriptors }));
      const matches = await findFaceMatches(selfie, indexed, threshold);
      const mediaById = new Map(eventMedia.map((asset) => [asset.id, asset]));
      setResults(matches.flatMap((match) => {
        const asset = mediaById.get(match.mediaId);
        return asset ? [{ media: asset, distance: match.distance }] : [];
      }));
      setSelfie(null);
      setGuestConsent(false);
      notify(matches.length ? matches.length + ' possible photo match(es) found.' : 'No close matches found. Try another clear selfie.', 'info');
    } catch (searchError) {
      const message = searchError instanceof Error ? searchError.message : 'Could not complete the selfie search.';
      setError(message);
      notify(message, 'error');
    } finally {
      setSearching(false);
    }
  };

  return (
    <>
      <PageHeading eyebrow="ON-DEVICE PHOTO DISCOVERY" title="CatEye AI." description="Find a guest's moments by comparing an opted-in selfie against one event's indexed photographs." action={<span className={'engine-pill' + (engineReady ? ' engine-ready' : '')}><span />{engineReady ? 'ENGINE READY' : 'LOCAL ENGINE'}</span>} />
      <div className="cateye-intro">
        <div className="cateye-intro-mark"><ScanFace size={30} /></div>
        <div><div className="eyebrow">CAT EYE / FACE DISCOVERY</div><h2>One selfie. One event.<br /><em>All their moments.</em></h2><p>Face descriptors are extracted on this device and synced to the private, event-scoped Lens index. Guest selfies stay in memory and are never uploaded.</p></div>
        <div className="cateye-intro-meta"><span>01 — SELECT</span><span>02 — INDEX</span><span>03 — DISCOVER</span></div>
      </div>

      <div className="ai-workspace-grid">
        <section className="panel ai-panel">
          <PanelHeader eyebrow="01 / EVENT SCOPE" title="Choose an event" />
          <div className="ai-panel-body">
            <div className="form-field"><label htmlFor="ai-event">Event gallery</label><div className="select-wrap"><select id="ai-event" value={selectedEvent} onChange={(change) => { setSelectedEvent(change.target.value); setResults([]); }}><option value="">Select an event</option>{events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><ChevronDown size={15} /></div></div>
            {event ? (
              <div className="ai-event-stats"><div><span>PHOTOS</span><strong>{images.length}</strong></div><div><span>INDEXED</span><strong>{indexedImages.length}</strong></div><div><span>FACES</span><strong>{detectedFaces}</strong></div></div>
            ) : <div className="ai-empty-event">Create an event and upload photos before starting CatEye AI.</div>}
            <div className="ai-consent-box"><label className="checkbox-row"><input type="checkbox" checked={indexConsent} onChange={(change) => setIndexConsent(change.target.checked)} /><span><strong>I confirm that the people in these event photographs have received clear notice and agreed to event-specific face indexing.</strong><small>Do not index photos without appropriate consent. This acknowledgement is recorded against the event and your studio account before indexing. Guest selfies are never uploaded or stored; you can clear the event index at any time.</small></span></label></div>
            <button className="btn-primary btn-block" onClick={handleIndex} disabled={!event || !images.length || !indexConsent || indexing || engineLoading}>
              {indexing ? <><RefreshCw size={15} className="spin" /> Indexing {indexProgress.done}/{indexProgress.total}</> : <><ScanFace size={15} /> {indexedImages.length ? 'Index new photographs' : 'Index event photographs'}</>}
            </button>
            {indexing && <div className="progress-track"><span style={{ width: (indexProgress.total ? indexProgress.done / indexProgress.total * 100 : 0) + '%' }} /></div>}
            {indexedImages.length > 0 && <button className="btn-text-danger" onClick={handleClearIndex} disabled={indexing}><Trash2 size={13} /> Clear this event's face index</button>}
          </div>
        </section>

        <section className="panel ai-panel">
          <PanelHeader eyebrow="02 / GUEST SELFIE" title="Find their photographs" />
          <div className="ai-panel-body">
            <div className="engine-status-row"><span className={'engine-dot' + (engineReady ? ' ready' : '')} /><div><strong>{engineReady ? 'CatEye is ready' : 'On-device AI engine'}</strong><small>{engineMessage}</small></div><button className="icon-btn" onClick={handleLoadEngine} disabled={engineLoading} title="Load AI models">{engineLoading ? <RefreshCw size={15} className="spin" /> : <ArrowDownToLine size={15} />}</button></div>
            <label className="selfie-upload" htmlFor="guest-selfie">
              <input id="guest-selfie" type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={handleSelfieChange} />
              <span className="selfie-upload-icon"><UserRound size={25} /></span>
              <strong>{selfie ? selfie.name : 'Choose a guest selfie'}</strong>
              <small>{selfie ? formatBytes(selfie.size) + ' · Ready to scan' : 'Use a clear, front-facing photo with one person'}</small>
              <span className="selfie-browse">{selfie ? 'Choose another' : 'Browse photo'} <ArrowUpRight size={13} /></span>
            </label>
            <label className="checkbox-row guest-consent-row"><input type="checkbox" checked={guestConsent} onChange={(change) => setGuestConsent(change.target.checked)} /><span><strong>The guest has actively opted in to this selfie search.</strong><small>The selfie is used only for this search and is not saved.</small></span></label>
            <div className="threshold-row"><label htmlFor="face-threshold">Match sensitivity</label><select id="face-threshold" value={threshold} onChange={(change) => setThreshold(Number(change.target.value))}><option value="0.48">Strict</option><option value="0.55">Balanced</option><option value="0.62">Broad</option></select></div>
            <button className="btn-primary btn-block" onClick={handleSearch} disabled={!selfie || !guestConsent || !searchableImages.length || searching || indexing}>
              {searching ? <><RefreshCw size={15} className="spin" /> Searching event…</> : <><Sparkles size={15} /> Find guest photos</>}
            </button>
            <p className="ai-inline-note"><ShieldCheck size={13} /> Search is restricted to the selected event.</p>
          </div>
        </section>
      </div>

      {error && <div className="inline-error"><CircleAlert size={15} />{error}</div>}
      {results.length > 0 && (
        <section className="panel ai-results-panel">
          <PanelHeader eyebrow="03 / POSSIBLE MATCHES" title={results.length + ' photographs found'} action={<span className="results-review-label">Review each match</span>} />
          <div className="ai-results-grid">{results.map(({ media: asset, distance }) => <div className="ai-result-card" key={asset.id}><MediaThumb asset={asset} onClick={() => onOpenPhoto(asset)} /><div><strong>{asset.name}</strong><span>Face distance {distance.toFixed(3)} · Review before delivery</span></div><button className="result-open" onClick={() => onOpenPhoto(asset)}><Eye size={14} /></button></div>)}</div>
        </section>
      )}
      {error === '' && results.length === 0 && searchableImages.length > 0 && <div className="ai-discovery-note"><Info size={15} /> Face matches are suggestions, not identity verification. Review results manually before sharing.</div>}
      {error === '' && indexedImages.length > 0 && searchableImages.length === 0 && <div className="ai-discovery-note"><Info size={15} /> Photos have been scanned, but no faces were detected. Check the photo quality or retry the index after fixing any scan errors.</div>}
      {error === '' && indexedImages.length === 0 && <div className="ai-discovery-note"><Info size={15} /> Start by selecting an event, confirming studio notice/consent and indexing its photographs.</div>}
      <div className="privacy-strip"><ShieldCheck size={19} /><div><strong>Privacy is built into the workflow.</strong><span>Event-scoped private index · explicit studio notice and guest opt-in · selfie not uploaded or retained · clearable face descriptors.</span></div></div>
    </>
  );
}

function SettingsPage({
  events,
  media,
  onRefresh,
  notify,
  onReplace,
}: {
  events: LensEvent[];
  media: MediaAsset[];
  onRefresh: () => Promise<WorkspaceSnapshot>;
  notify: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onReplace: (snapshot: WorkspaceSnapshot) => Promise<void>;
}) {
  const [storage, setStorage] = useState<{ usage?: number; quota?: number }>({});
  const [busy, setBusy] = useState(false);
  const mediaLibraryBytes = media.reduce((sum, asset) => sum + asset.size, 0);

  useEffect(() => {
    if ('storage' in navigator && navigator.storage?.estimate) {
      navigator.storage.estimate().then((estimate) => setStorage({ usage: estimate.usage, quota: estimate.quota })).catch(() => undefined);
    }
  }, [media.length]);

  const handleBackup = async () => {
    setBusy(true);
    try {
      const snapshot = await getWorkspaceSnapshot();
      const archive = await buildWorkspaceArchive(snapshot);
      downloadBlob(archive, 'FRAMVIX-Lens-Workspace-Backup-' + new Date().toISOString().slice(0, 10) + '.zip');
      notify('Workspace backup prepared. Keep this ZIP somewhere safe.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not create workspace backup.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (change: ChangeEvent<HTMLInputElement>) => {
    const file = change.target.files?.[0];
    change.target.value = '';
    if (!file) return;
    if (!window.confirm('Restore this backup and replace the current local workspace? Export your current data first if you need it.')) return;
    setBusy(true);
    try {
      const restored = await restoreWorkspaceArchive(file);
      await onReplace(restored);
      notify('Workspace restored from backup. Face indexes need to be rebuilt.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not restore this backup.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    if (!window.confirm('Permanently clear all events, uploaded media and face indexes from this browser workspace?')) return;
    if (!window.confirm('Final confirmation: this action cannot be undone. Continue?')) return;
    setBusy(true);
    try {
      await replaceWorkspace({ events: [], media: [] });
      await onRefresh();
      notify('This browser workspace has been cleared.', 'info');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not clear the workspace.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const usedPercent = storage.usage && storage.quota ? Math.min(100, (storage.usage / storage.quota) * 100) : 0;

  return (
    <>
      <PageHeading eyebrow="STUDIO CONFIGURATION" title="Settings." description="Manage local workspace storage, privacy, backups and the services planned for later milestones." />
      <section className="settings-hero"><div className="settings-hero-icon"><HardDrive size={24} /></div><div><div className="eyebrow">GOOGLE DRIVE MEDIA STORAGE</div><h2>Drive keeps originals. This browser keeps a working copy.</h2><p>Google Drive stores synced original photos and videos. This browser stores workspace metadata and any local-only media blobs; Supabase stores event/media references, permissions, consent and private face-search records—not photo or video bytes.</p></div><span className="settings-local-tag"><i /> DRIVE + LOCAL CACHE</span></section>
      <div className="settings-metrics">
        <div className="settings-stat"><span>EVENTS</span><strong>{events.length}</strong></div>
        <div className="settings-stat"><span>MEDIA FILES</span><strong>{media.length}</strong></div>
        <div className="settings-stat"><span>MEDIA LIBRARY SIZE</span><strong>{formatBytes(mediaLibraryBytes)}</strong></div>
        <div className="settings-stat"><span>BROWSER STORAGE USED</span><strong>{storage.usage ? formatBytes(storage.usage) : '—'}</strong></div>
      </div>
      <section className="panel settings-panel">
        <PanelHeader eyebrow="DATA SAFETY" title="Backup & restore" />
        <div className="settings-action-row"><div className="settings-action-icon"><Download size={18} /></div><div className="settings-action-copy"><strong>Download workspace backup</strong><span>Exports event records and uploaded media into one ZIP file. Face embeddings are excluded and can be rebuilt later.</span></div><PrimaryButton onClick={handleBackup} disabled={busy}><Download size={14} /> {busy ? 'Preparing…' : 'Download backup'}</PrimaryButton></div>
        <div className="settings-action-row"><div className="settings-action-icon"><RefreshCw size={18} /></div><div className="settings-action-copy"><strong>Restore from backup</strong><span>Replace this browser workspace with a previously exported FRAMVIX Lens ZIP.</span></div><label className={'btn-outline upload-label' + (busy ? ' is-disabled' : '')}>Choose backup<input type="file" accept=".zip,application/zip" onChange={handleRestore} disabled={busy} /></label></div>
        <div className="settings-action-row settings-danger-row"><div className="settings-action-icon"><Trash2 size={18} /></div><div className="settings-action-copy"><strong>Clear local workspace</strong><span>Delete all events, media and face indexes from this browser.</span></div><button className="btn-outline btn-danger-outline" onClick={handleClear} disabled={busy}>Clear workspace</button></div>
        {storage.quota && <div className="quota-wrap"><div><span>Browser space used / estimated limit</span><strong>{formatBytes(storage.usage ?? 0)} / {formatBytes(storage.quota)}</strong></div><div className="quota-track"><span style={{ width: usedPercent + '%' }} /></div><small>This is the browser's per-site storage estimate, not Google Drive space. Your Google Drive account quota is separate; only browser-cached/local-only data counts toward this number. Keep regular ZIP backups.</small></div>}
      </section>
      <section className="panel settings-panel integration-panel">
        <PanelHeader eyebrow="CONNECTED SERVICES" title="Service integrations" />
        <IntegrationRow icon={ShieldCheck} title="Supabase Auth + Postgres" text="Studio sign-in, event metadata, token permissions, consent records and private CatEye index. Original photo/video files remain in Drive." status="Connected" tone="available" />
        <IntegrationRow icon={ScanFace} title="CatEye AI" text="Face extraction on-device, private event-scoped index, consent-based guest search. Guest selfie files are never uploaded." status="Backend deployed · QA pending" tone="available" />
        <IntegrationRow icon={HardDrive} title="Google Drive Originals" text="Original photos/videos in event-specific folders, with direct uploads and manual source sync." status="Per-event connection" />
        <IntegrationRow icon={Wifi} title="Live Connect" text="Camera Wi-Fi/FTP and USB/OTG ingestion." status="Later milestone" />
        <IntegrationRow icon={Users} title="Client & guest delivery" text="Server-issued links, client proofing, guest registration, CatEye matches and permission-checked downloads. Only private preview derivatives are delivered." status="Backend deployed · QA pending" tone="available" />
      </section>
      <div className="settings-privacy-note"><ShieldCheck size={16} /><div><strong>Google Drive is the original-media archive</strong><span>Original photos/videos and gallery previews are served from Google Drive through a private media proxy. Supabase stores event/media metadata, permissions, activity, consent and private face descriptors—not photo/video bytes or preview derivatives. Drive originals are never exposed through raw public URLs. Keep regular ZIP backups until cloud restore is tested.</span></div></div>
    </>
  );
}

function IntegrationRow({ icon: Icon, title, text, status, tone }: { icon: typeof Activity; title: string; text: string; status: string; tone?: string }) {
  return <div className="integration-row"><span className="integration-icon"><Icon size={18} /></span><div className="integration-copy"><strong>{title}</strong><small>{text}</small></div><span className={'integration-status' + (tone ? ' integration-' + tone : '')}>{status}</span></div>;
}

function DriveOAuthCallback({ onComplete }: {
  onComplete: (message: string, tone: 'success' | 'error') => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const started = useRef(false);
  const [status, setStatus] = useState('Completing your secure Google Drive connection…');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    const state = params.get('state');
    const googleError = params.get('error');

    if (googleError) {
      const message = googleError === 'access_denied'
        ? 'Google Drive connection was cancelled. No account was connected.'
        : 'Google returned a Drive authorization error. Please start the connection again.';
      setStatus(message);
      setFailed(true);
      onComplete(message, 'error');
      return;
    }
    if (!code || !state) {
      const message = 'The Google callback is incomplete. Return to the event and connect Drive again.';
      setStatus(message);
      setFailed(true);
      onComplete(message, 'error');
      return;
    }
    if (!supabase) {
      const message = 'Lens authentication is not configured. Google Drive was not connected.';
      setStatus(message);
      setFailed(true);
      onComplete(message, 'error');
      return;
    }

    void (async () => {
      const { data, error } = await supabase.functions.invoke('drive-connect', {
        body: { action: 'exchange', code, state, redirect_uri: window.location.origin + '/drive/callback' },
      });
      if (error || data?.connected !== true) {
        const message = data?.error || error?.message || 'Could not securely finish the Google Drive connection.';
        setStatus(message);
        setFailed(true);
        onComplete(message, 'error');
        return;
      }
      const message = data.message || 'Google Drive connected to FRAMVIX Lens.';
      setStatus(message);
      setFailed(false);
      onComplete(message, 'success');
      navigate('/events', { replace: true });
    })().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Google Drive connection failed.';
      setStatus(message);
      setFailed(true);
      onComplete(message, 'error');
    });
  }, [location.search, navigate, onComplete]);

  return (
    <div className="client-link-unavailable">
      <div className="client-unavailable-card">
        <span>{failed ? <CircleAlert size={25} /> : <HardDrive size={25} />}</span>
        <div className="eyebrow">FRAMVIX LENS / GOOGLE DRIVE</div>
        <h1>{failed ? 'Drive connection needs attention.' : 'Securing your Drive connection…'}</h1>
        <p>{status}</p>
        {failed && <button className="btn-primary" onClick={() => navigate('/events', { replace: true })}>Return to Lens</button>}
      </div>
    </div>
  );
}

function NotFoundPage() {
  const navigate = useNavigate();
  return <div className="panel not-found-panel"><EmptyState icon={Search} title="This page isn't in the workspace" text="Head back to your studio overview." action={<PrimaryButton onClick={() => navigate('/')}>Go to overview</PrimaryButton>} /></div>;
}

export default App;
