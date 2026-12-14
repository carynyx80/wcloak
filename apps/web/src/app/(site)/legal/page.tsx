import { copy } from "@qcloak/config";
import { legal } from "@/content";
import { Article } from "@/components/content/Render";
import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta({ title: legal.title, description: legal.description, path: "/legal" });

export default function LegalPage() {
  return <Article page={legal} eyebrow={copy.legal.title} />;
}
