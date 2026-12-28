export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 50_000_000;

export const MODEL_TYPE = 'model/gltf-binary';
export const MAX_MODEL_BYTES = 60 * 1024 * 1024;

/** Whether a file is a binary glTF model of version 2 that is as long as it says. */
export function isModelFile(bytes: Uint8Array): boolean {
  if (bytes.length < 20) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2 && view.getUint32(8, true) === bytes.length;
}

/** Identifies an image from its first bytes. File names and declared types can be wrong. */
export function imageType(bytes: Uint8Array): ImageType | null {
  const matches = (signature: number[], at = 0) => signature.every((byte, index) => bytes[at + index] === byte);
  if (matches([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (matches([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (matches([0x52, 0x49, 0x46, 0x46]) && matches([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}
