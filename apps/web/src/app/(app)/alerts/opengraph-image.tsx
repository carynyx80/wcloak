import { copy } from "@qcloak/config";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = copy.alerts.title;

export default function Image() {
  return ogImage({ eyebrow: "Alerts", title: copy.alerts.title, description: copy.alerts.description });
}
