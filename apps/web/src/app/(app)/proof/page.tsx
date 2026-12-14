import { copy } from "@qcloak/config";
import { pageMeta } from "@/lib/meta";
import { PageTitle } from "@/components/ui/Field";
import { ProofApp } from "@/components/proof/ProofApp";

export const metadata = pageMeta({ title: copy.proof.title, description: copy.proof.description, path: "/proof" });

export default function ProofPage() {
  return (
    <>
      <PageTitle title={copy.proof.title} description={copy.proof.intro} />
      <ProofApp />
    </>
  );
}
