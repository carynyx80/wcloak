import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.status.title;

export default function Image() {
  return ogImage({ eyebrow: "Status", title: copy.status.title, description: copy.status.description });
}
