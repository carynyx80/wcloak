import { brand, copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = brand.tagline;

export default function Image() {
  return ogImage({ eyebrow: "Quantum-resistant vault", title: brand.tagline, description: copy.meta.description });
}
