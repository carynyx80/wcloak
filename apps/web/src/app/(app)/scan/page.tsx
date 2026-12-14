import { copy } from "@qcloak/config";
import { pageMeta } from "@/lib/meta";
import { PageTitle } from "@/components/ui/Field";
import { ScanApp } from "@/components/scan/ScanApp";

export const metadata = pageMeta({ title: copy.scan.title, description: copy.scan.description, path: "/scan" });

export default function ScanPage() {
  return (
    <>
      <PageTitle title={copy.scan.title} description={copy.scan.description} />
      <ScanApp />
    </>
  );
}
