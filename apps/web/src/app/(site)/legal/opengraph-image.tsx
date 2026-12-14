import { legal } from "@/content";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = legal.title;

export default function Image() {
  return ogImage({ eyebrow: "Legal", title: legal.title, description: legal.description });
}
