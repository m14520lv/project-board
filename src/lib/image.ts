import { imageFromDataUrl, type AiImage } from '../logic/ai';

/** Long edge, in px, for images sent to the AI. Enough to read a whiteboard or a screenshot. */
const MAX_EDGE = 1600;

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    r.readAsDataURL(blob);
  });
}

/**
 * A picked, pasted, or dropped image → a JPEG no larger than MAX_EDGE, as the bridge expects. Small PNGs and WebPs
 * that already fit are sent as they are, so screenshots stay sharp.
 */
export async function prepareImage(file: Blob): Promise<{ ok: true; image: AiImage; preview: string } | { ok: false; reason: string }> {
  if (!/^image\/(png|jpeg|webp|heic|heif|gif)$/.test(file.type)) return { ok: false, reason: 'That file isn’t an image.' };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, reason: 'That image couldn’t be read.' };
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const keep = scale === 1 && file.size < 2_000_000 && /^image\/(png|jpeg|webp)$/.test(file.type);
  let url: string;
  if (keep) {
    url = await readDataUrl(file);
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    url = canvas.toDataURL('image/jpeg', 0.85);
  }
  bitmap.close();
  const r = imageFromDataUrl(url);
  return r.ok ? { ok: true, image: r.image, preview: url } : r;
}
