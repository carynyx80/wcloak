import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.token.title;

export default function Image() {
  return ogImage({ eyebrow: "Token", title: copy.token.title, description: copy.token.description });
}
