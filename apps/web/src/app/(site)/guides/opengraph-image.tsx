import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.guides.title;

export default function Image() {
  return ogImage({ eyebrow: "Guides", title: copy.guides.title, description: copy.guides.description });
}
