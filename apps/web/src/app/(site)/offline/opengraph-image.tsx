import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.offline.title;

export default function Image() {
  return ogImage({ eyebrow: "Offline verifier", title: copy.offline.title, description: copy.offline.description });
}
