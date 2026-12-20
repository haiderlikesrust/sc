// Images pasted or dropped into the chat: shrink them before they go anywhere.
// Vision models downscale big images anyway (Claude to ~1568px on the long edge), so sending more
// pixels only costs tokens and upload time.

export const MAX_IMAGES = 4;
const MAX_EDGE = 1568;
const KEEP_AS_IS = 400 * 1024; // small PNG/JPEG/WebP already under the edge limit: send untouched

const readAsDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error || new Error('Could not read the image'));
    r.readAsDataURL(blob);
  });

/** File → data: URL (PNG or JPEG, long edge ≤ 1568px). */
export async function imageToDataUrl(file: File | Blob): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Only images can be attached here');
  if (file.size > 25 * 1024 * 1024) throw new Error('That image is too large (max 25 MB)');
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error('Could not read that image — try PNG, JPEG or WebP');
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size <= KEEP_AS_IS && /^image\/(png|jpeg|webp)$/.test(file.type)) {
    bmp.close();
    return readAsDataUrl(file);
  }
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  // Screenshots (flat colours, text) stay sharper and often smaller as PNG; photos as JPEG.
  const png = canvas.toDataURL('image/png');
  if (png.length < 900 * 1024) return png;
  const flat = document.createElement('canvas');
  flat.width = w;
  flat.height = h;
  const fctx = flat.getContext('2d')!;
  fctx.fillStyle = '#fff'; // JPEG has no transparency
  fctx.fillRect(0, 0, w, h);
  fctx.drawImage(canvas, 0, 0);
  return flat.toDataURL('image/jpeg', 0.85);
}

/** Image files from a paste or drop event. */
export function imageFiles(list: DataTransfer | null): File[] {
  if (!list) return [];
  const out: File[] = [];
  for (const item of Array.from(list.items || [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) out.push(f);
    }
  }
  if (!out.length) for (const f of Array.from(list.files || [])) if (f.type.startsWith('image/')) out.push(f);
  return out;
}
