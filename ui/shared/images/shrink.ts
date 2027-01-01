// Pictures made as small as the one reading them needs, and read out as base64 for a host call.

const SHRINKABLE = /^image\/(jpeg|png|webp|heic|heif)$/;
const MAX_SIDE = 2048;
const KEEP_BYTES = 1.5 * (1 << 20);

/** A photo larger than needed becomes a JPEG of at most 2048 px a side; anything else stays as is. */
export async function shrink(file: File): Promise<Blob> {
  if (!SHRINKABLE.test(file.type)) return file;
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    return file;
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  if (scale === 1 && file.size <= KEEP_BYTES) {
    image.close();
    return file;
  }
  const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const out = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  return out.size < file.size ? out : file;
}

/** The name `file` goes by once shrunk into `sent`: a JPEG gets `.jpg`. */
export const shrunkName = (file: File, sent: Blob) =>
  sent === file ? file.name : file.name.replace(/\.[^.]*$/, "") + ".jpg";

export function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(",") + 1));
    reader.onerror = () => reject("attach");
    reader.readAsDataURL(blob);
  });
}
