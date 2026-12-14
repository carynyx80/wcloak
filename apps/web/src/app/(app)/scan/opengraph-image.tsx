import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.scan.title;

export default function Image() {
  return ogImage({ eyebrow: "Scan", title: copy.scan.title, description: copy.scan.description });
}
