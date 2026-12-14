import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.answers.title;

export default function Image() {
  return ogImage({ eyebrow: "Answers", title: copy.answers.title, description: copy.answers.description });
}
