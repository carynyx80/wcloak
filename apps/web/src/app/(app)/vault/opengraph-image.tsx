import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.vault.title;

export default function Image() {
  return ogImage({ eyebrow: "Vault", title: copy.vault.title, description: copy.vault.description });
}
