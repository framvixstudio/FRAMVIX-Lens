import { useEffect, useState, type ChangeEvent } from 'react';
import { Check, ImagePlus, LoaderCircle, ShieldCheck, Stamp, Upload } from 'lucide-react';
import type { Json } from '../lib/database.types';
import { DEFAULT_WATERMARK_SETTINGS, type WatermarkSettings, type WatermarkPosition } from '../lib/types';
import { downloadStudioWatermarkLogo } from '../lib/cloud-workspace';
import { supabase } from '../lib/supabase';
import './StudioWatermarkSettings.css';

type Props = {
  studioOwnerId?: string;
  onSaved?: (settings: WatermarkSettings) => void;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export default function StudioWatermarkSettings({ studioOwnerId, onSaved }: Props) {
  const [settings, setSettings] = useState<WatermarkSettings>({ ...DEFAULT_WATERMARK_SETTINGS });
  const [brandSettings, setBrandSettings] = useState<Record<string, unknown>>({});
  const [previewUrl, setPreviewUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    const load = async () => {
      if (!studioOwnerId || !supabase) {
        setLoading(false);
        return;
      }
      try {
        const { data, error: profileError } = await supabase
          .from('studio_profiles')
          .select('brand_settings')
          .eq('owner_id', studioOwnerId)
          .maybeSingle();
        if (profileError) throw profileError;
        const brand = asRecord(data?.brand_settings);
        const saved = asRecord(brand.watermark) as Partial<WatermarkSettings>;
        const merged = { ...DEFAULT_WATERMARK_SETTINGS, ...saved };
        const safe = { ...merged, enabled: Boolean(merged.enabled && merged.logoStoragePath) };
        if (!active) return;
        setBrandSettings(brand);
        setSettings(safe);
        if (safe.logoStoragePath) {
          const logo = await downloadStudioWatermarkLogo(safe.logoStoragePath);
          if (!active) return;
          objectUrl = URL.createObjectURL(logo);
          setPreviewUrl(objectUrl);
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load studio watermark settings.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [studioOwnerId]);

  const handleFile = (change: ChangeEvent<HTMLInputElement>) => {
    const file = change.target.files?.[0] ?? null;
    change.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/webp'].includes(file.type)) {
      setError('Please choose a transparent PNG or WebP logo.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('The watermark logo must be 5 MB or smaller.');
      return;
    }
    setError('');
    setNotice('');
    setSelectedFile(file);
    setPreviewUrl((current) => {
      if (current.startsWith('blob:')) URL.revokeObjectURL(current);
      return URL.createObjectURL(file);
    });
  };

  const save = async () => {
    if (!studioOwnerId || !supabase) {
      setError('Sign in to the FRAMVIX Studio account before saving a watermark.');
      return;
    }
    if (settings.enabled && !selectedFile && !settings.logoStoragePath) {
      setError('Upload a transparent logo before enabling watermarking.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    let uploadedPath = settings.logoStoragePath;
    try {
      if (selectedFile) {
        const extension = selectedFile.type === 'image/webp' ? 'webp' : 'png';
        uploadedPath = studioOwnerId + '/watermark/logo.' + extension;
        const { error: uploadError } = await supabase.storage
          .from('lens-brand-assets')
          .upload(uploadedPath, selectedFile, {
            upsert: true,
            contentType: selectedFile.type,
            cacheControl: '3600',
          });
        if (uploadError) throw uploadError;
      }

      const next: WatermarkSettings = {
        ...settings,
        logoStoragePath: uploadedPath,
        logoFileName: selectedFile?.name || settings.logoFileName || 'FRAMVIX watermark',
        logoDriveFileId: undefined,
        enabled: Boolean(settings.enabled && uploadedPath),
      };
      const nextBrand = { ...brandSettings, watermark: next };
      const { error: saveError } = await supabase
        .from('studio_profiles')
        .upsert({
          owner_id: studioOwnerId,
          studio_name: 'FRAMVIX Studio',
          brand_settings: nextBrand as unknown as Json,
          timezone: 'Asia/Kolkata',
        }, { onConflict: 'owner_id' });
      if (saveError) throw saveError;

      const previousPath = settings.logoStoragePath;
      if (previousPath && uploadedPath && previousPath !== uploadedPath) {
        await supabase.storage.from('lens-brand-assets').remove([previousPath]);
      }
      setBrandSettings(nextBrand);
      setSettings(next);
      setSelectedFile(null);
      setNotice('Studio watermark saved. It is now shared by every event and gallery.');
      onSaved?.(next);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save the studio watermark.');
    } finally {
      setBusy(false);
    }
  };

  const update = (patch: Partial<WatermarkSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
    setNotice('');
  };

  if (!studioOwnerId) {
    return <section className="panel studio-watermark-panel"><div className="studio-watermark-empty"><ShieldCheck size={20} /><strong>Sign in to manage the studio watermark.</strong></div></section>;
  }

  return (
    <section className="panel settings-panel studio-watermark-panel" id="watermark">
      <div className="studio-watermark-heading">
        <div className="studio-watermark-heading-icon"><Stamp size={20} /></div>
        <div><div className="eyebrow">GLOBAL BRANDING</div><h2>Studio watermark</h2><p>Upload your transparent logo once. FRAMVIX Lens reuses it in studio, client and guest previews and in photo downloads.</p></div>
        <span className="studio-watermark-scope">ALL EVENTS</span>
      </div>
      {loading ? (
        <div className="studio-watermark-loading"><LoaderCircle size={17} /> Loading saved watermark…</div>
      ) : (
        <>
          <div className="studio-watermark-editor">
            <div className="studio-watermark-upload">
              <div className="studio-watermark-preview">
                {previewUrl ? <img src={previewUrl} alt="Studio watermark preview" /> : <div><ImagePlus size={25} /><span>NO LOGO SET</span></div>}
              </div>
              <div className="studio-watermark-upload-copy">
                <strong>{selectedFile?.name || settings.logoFileName || 'Upload your studio logo'}</strong>
                <small>Transparent PNG or WebP · Maximum 5 MB · Stored privately in Supabase, not Google Drive.</small>
                <label className="btn-outline studio-watermark-file">
                  <Upload size={14} /> {selectedFile ? 'Replace selected logo' : 'Choose watermark logo'}
                  <input type="file" accept="image/png,image/webp" onChange={handleFile} disabled={busy} />
                </label>
              </div>
            </div>
            <div className="studio-watermark-controls">
              <label className="studio-watermark-toggle">
                <span><strong>Enable watermark</strong><small>Apply the saved logo to photo previews and generated downloads.</small></span>
                <input type="checkbox" checked={settings.enabled} disabled={busy || (!settings.logoStoragePath && !selectedFile)} onChange={(change) => update({ enabled: change.target.checked })} />
              </label>
              <label className="studio-watermark-field"><span>Logo position</span><select value={settings.position} onChange={(change) => update({ position: change.target.value as WatermarkPosition })}><option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option><option value="top-right">Top right</option><option value="top-left">Top left</option><option value="center">Centre</option></select></label>
              <label className="studio-watermark-field"><span>Logo size · {settings.sizePercent}%</span><input type="range" min="5" max="35" value={settings.sizePercent} onChange={(change) => update({ sizePercent: Number(change.target.value) })} /></label>
              <label className="studio-watermark-field"><span>Opacity · {settings.opacity}%</span><input type="range" min="8" max="100" value={settings.opacity} onChange={(change) => update({ opacity: Number(change.target.value) })} /></label>
              <label className="studio-watermark-field"><span>Download quality</span><select value={settings.downloadQuality} onChange={(change) => update({ downloadQuality: change.target.value as WatermarkSettings['downloadQuality'] })}><option value="original">Original quality</option><option value="compressed">Compressed delivery</option></select></label>
              {settings.downloadQuality === 'compressed' && <>
                <label className="studio-watermark-field"><span>Maximum dimension · {settings.compressedMaxDimension}px</span><input type="range" min="1200" max="6000" step="100" value={settings.compressedMaxDimension} onChange={(change) => update({ compressedMaxDimension: Number(change.target.value) })} /></label>
                <label className="studio-watermark-field"><span>JPEG quality · {settings.compressedQuality}%</span><input type="range" min="45" max="98" value={settings.compressedQuality} onChange={(change) => update({ compressedQuality: Number(change.target.value) })} /></label>
              </>}
            </div>
          </div>
          <div className="studio-watermark-footer">
            <div><ShieldCheck size={15} /><span>Original photos and videos stay untouched in Google Drive. The watermark is baked only into generated photo downloads.</span></div>
            <button className="btn-primary" onClick={() => void save()} disabled={busy || (!selectedFile && !settings.logoStoragePath && !settings.enabled)}>
              {busy ? <><LoaderCircle size={14} /> Saving…</> : <><Check size={14} /> Save studio watermark</>}
            </button>
          </div>
        </>
      )}
      {error && <div className="studio-watermark-message is-error" role="alert">{error}</div>}
      {notice && <div className="studio-watermark-message is-success" role="status">{notice}</div>}
    </section>
  );
}
