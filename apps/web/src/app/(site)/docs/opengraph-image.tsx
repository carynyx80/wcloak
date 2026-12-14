import { copy } from "@qcloak/config";
import { docsIntro } from "@/content";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.docs.title;

export default function Image() {
  return ogImage({ eyebrow: "Docs", title: copy.docs.title, description: docsIntro.description });
}
