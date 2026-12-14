import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.proof.title;

export default function Image() {
  return ogImage({ eyebrow: "Proof", title: copy.proof.title, description: copy.proof.description });
}
