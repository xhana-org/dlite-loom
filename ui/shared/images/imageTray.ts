import { createSignal, onCleanup } from "solid-js";
import { shrink, shrunkName } from "./shrink";

// Pictures held for sending: pasted (or picked), shrunk, shown as thumbnails until sent or removed.

export type TrayImage = { id: number; name: string; blob: Blob; url: string };
/** Why pictures were not all taken: past the count, past the bytes, or not a picture that can go. */
export type TrayRefusal = "too-many" | "too-large" | "unsupported";

/** The pictures in a paste, when it pastes pictures and not text. */
export function pastedImages(e: ClipboardEvent): File[] {
  const data = e.clipboardData;
  if (!data || data.getData("text/plain")) return [];
  return [...data.files].filter(file => file.type.startsWith("image/"));
}

/** A tray of at most `max` pictures of `maxBytes` together, each of a type in `types`. */
export function createImageTray(limits: { max: number; maxBytes: number; types: readonly string[] }) {
  const [images, setImages] = createSignal<TrayImage[]>([]);
  let next = 0;
  const bytes = () => images().reduce((sum, image) => sum + image.blob.size, 0);

  /** Shrinks and keeps `files` in order; stops at the first that cannot be kept and says why. */
  async function add(files: File[]): Promise<TrayRefusal | null> {
    for (const file of files) {
      if (images().length >= limits.max) return "too-many";
      const blob = await shrink(file);
      if (!limits.types.includes(blob.type)) return "unsupported";
      if (bytes() + blob.size > limits.maxBytes) return "too-large";
      const image = { id: next++, name: shrunkName(file, blob), blob, url: URL.createObjectURL(blob) };
      setImages(list => [...list, image]);
    }
    return null;
  }

  function remove(id: number) {
    setImages(list => list.filter(image => {
      if (image.id === id) URL.revokeObjectURL(image.url);
      return image.id !== id;
    }));
  }

  function clear() {
    for (const image of images()) URL.revokeObjectURL(image.url);
    setImages(() => []);
  }

  onCleanup(clear);
  return { images, bytes, add, remove, clear };
}

export type ImageTray = ReturnType<typeof createImageTray>;
