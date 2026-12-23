import { backend } from './store';
import type { Media } from './types';

export const MAX_FILES = 10;
export const MAX_BYTES = 50 * 1024 * 1024;     // strop jednoho souboru na bezplatném Supabase
const VIDEO_OK = 12 * 1024 * 1024;             // menší videa se nahrávají tak, jak jsou
const FULL = 2048, THUMB = 480;

function draw(src: CanvasImageSource, w: number, h: number, max: number, q: number): Promise<{ blob: Blob; w: number; h: number }> {
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  const x = c.getContext('2d')!;
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(src, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok({ blob: b, w: c.width, h: c.height }) : no(new Error('Obrázek se nepodařilo převést.'))), 'image/jpeg', q));
}

async function image(file: File): Promise<Media> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('Tenhle formát obrázku prohlížeč neumí otevřít.'); });
    const w = img.naturalWidth, h = img.naturalHeight;
    const thumb = await draw(img, w, h, THUMB, 0.72);
    const keep = file.type === 'image/gif' && file.size <= 8 * 1024 * 1024;   // překreslení by zahodilo animaci
    const full = keep ? { blob: file as Blob, w, h } : await draw(img, w, h, FULL, 0.82);  // zároveň zahodí EXIF včetně GPS
    const [path, thumb_path] = await Promise.all([backend.upload(full.blob, keep ? 'gif' : 'jpg'), backend.upload(thumb.blob, 'jpg')]);
    return { kind: 'image', path, thumb_path, mime: full.blob.type, width: full.w, height: full.h, duration: null, size: full.blob.size };
  } finally { URL.revokeObjectURL(url); }
}

async function shrinkVideo(file: File, onProgress: (p: number) => void): Promise<Blob> {
  if (!('VideoEncoder' in window)) return file;
  try {
    const { Input, Output, Conversion, ALL_FORMATS, BlobSource, Mp4OutputFormat, BufferTarget } = await import('mediabunny');
    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input: new Input({ source: new BlobSource(file), formats: ALL_FORMATS }),
      output: new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target }),
      video: (track) => {
        const landscape = track.displayWidth >= track.displayHeight;
        const short = Math.min(track.displayWidth, track.displayHeight);
        return { codec: 'avc', bitrate: 2_500_000, ...(short > 720 ? (landscape ? { height: 720 } : { width: 720 }) : {}) };
      },
      audio: { codec: 'aac', bitrate: 128_000 },
    });
    // Když by převod zahodil obraz nebo zvuk, radši pošleme originál.
    if (!conversion.isValid || conversion.discardedTracks.some((t) => t.track.type !== 'subtitle')) return file;
    conversion.onProgress = onProgress;
    await conversion.execute();
    return target.buffer && target.buffer.byteLength < file.size ? new Blob([target.buffer], { type: 'video/mp4' }) : file;
  } catch { return file; }
}

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(msg)), ms))]);
}

async function video(file: File, onProgress: (p: number) => void): Promise<Media> {
  const small = file.size > VIDEO_OK ? await shrinkVideo(file, onProgress) : file;
  if (small.size > MAX_BYTES) throw new Error('Video má i po zmenšení přes 50 MB. Zkus ho zkrátit.');
  const url = URL.createObjectURL(small);
  const v = document.createElement('video');
  try {
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await withTimeout(new Promise<void>((ok, no) => { v.onloadeddata = () => ok(); v.onerror = () => no(new Error('Tohle video prohlížeč neumí přehrát.')); }), 20_000, 'Video se nepodařilo načíst.');
    let thumb_path: string | null = null;
    try {
      await withTimeout(new Promise<void>((ok) => { v.onseeked = () => ok(); v.currentTime = Math.min(0.5, (v.duration || 1) / 2); }), 4000, '');
      thumb_path = await backend.upload((await draw(v, v.videoWidth, v.videoHeight, THUMB, 0.72)).blob, 'jpg');
    } catch { /* bez náhledu se video pořád dá poslat */ }
    const type = ['video/mp4', 'video/quicktime', 'video/webm'].includes(small.type) ? small.type : 'video/mp4';
    const path = await backend.upload(small.type === type ? small : new Blob([small], { type }), type === 'video/webm' ? 'webm' : type === 'video/quicktime' ? 'mov' : 'mp4');
    return { kind: 'video', path, thumb_path, mime: type, width: v.videoWidth, height: v.videoHeight, duration: Number.isFinite(v.duration) ? v.duration : null, size: small.size };
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}

export function uploadMedia(file: File, onProgress: (p: number) => void): Promise<Media> {
  if (file.type.startsWith('video/')) return video(file, onProgress);
  if (file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)) return image(file);
  return Promise.reject(new Error('Poslat jde jen fotka nebo video.'));
}
