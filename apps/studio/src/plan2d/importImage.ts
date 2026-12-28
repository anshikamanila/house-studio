import type { AssetId, ImageMeta } from '@house/model';
import { MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS, imageType, type StoredAsset } from '@house/persistence';
import { unique } from '../app/services.ts';

export type ImportResult = { ok: true; meta: ImageMeta; asset: StoredAsset } | { ok: false; message: string };

/** Checks a floor-plan image before anything is stored. */
export async function readImageFile(file: File): Promise<ImportResult> {
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, message: 'This image is larger than 25 MB. Export a smaller version and try again.' };
  const bytes = await file.arrayBuffer();
  const mimeType = imageType(new Uint8Array(bytes));
  if (!mimeType) return { ok: false, message: 'Choose a PNG, JPEG or WebP image. A PDF page can be exported as one of these.' };
  let size: { width: number; height: number };
  try {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }));
    size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
  } catch {
    return { ok: false, message: 'This image is damaged and cannot be opened.' };
  }
  if (size.width * size.height > MAX_IMAGE_PIXELS) return { ok: false, message: 'This image has more than 50 megapixels. Export a smaller version and try again.' };
  const id: AssetId = `asset_${unique()}`;
  return {
    ok: true,
    meta: { id, fileName: file.name, mimeType, pixelWidth: size.width, pixelHeight: size.height, byteSize: file.size },
    asset: { id, mimeType, bytes },
  };
}
