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
