import { copy } from "@qcloak/config";
import { pageMeta } from "@/lib/meta";
import { PageTitle } from "@/components/ui/Field";
import { StatusApp } from "@/components/status/StatusApp";

export const metadata = pageMeta({ title: copy.status.title, description: copy.status.description, path: "/status" });

export default function StatusPage() {
  return (
    <>
      <PageTitle title={copy.status.title} description={copy.status.description} />
      <StatusApp />
    </>
  );
}
