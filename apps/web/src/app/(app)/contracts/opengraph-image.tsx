import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.contracts.title;

export default function Image() {
  return ogImage({ eyebrow: "Contracts", title: copy.contracts.title, description: copy.contracts.description });
}
