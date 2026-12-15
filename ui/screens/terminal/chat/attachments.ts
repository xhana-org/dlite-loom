import Camera from "@lucide/solid/icons/camera";
import FileText from "@lucide/solid/icons/file-text";
import Images from "@lucide/solid/icons/images";

/** The attach menu's rows: each opens the device's own picker, set for what it shows. */
export const PICKS = [
  { label: "카메라", icon: Camera, accept: "image/*", capture: true },
  { label: "사진", icon: Images, accept: "image/*", capture: false },
  { label: "파일", icon: FileText, accept: "", capture: false },
];

export interface AttachedItem {
  text: string;
  name: string;
  url: string | null;
}

/** A photo larger than the agent needs is sent as a JPEG of at most 2048 px a side; anything else as is. */
export async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return file;
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    return file;
  }
  const scale = Math.min(1, 2048 / Math.max(image.width, image.height));
  if (scale === 1 && file.size <= 1.5 * (1 << 20)) {
    image.close();
    return file;
  }
  const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const out = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  return out.size < file.size ? out : file;
}

export function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(",") + 1));
    reader.onerror = () => reject("attach");
    reader.readAsDataURL(blob);
  });
}
