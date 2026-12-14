import { copy } from "@qcloak/config";
import { pageMeta } from "@/lib/meta";
import { PageTitle } from "@/components/ui/Field";
import { VaultApp } from "@/components/vault/VaultApp";

export const metadata = pageMeta({ title: copy.vault.title, description: copy.vault.description, path: "/vault" });

export default function VaultPage() {
  return (
    <>
      <PageTitle title={copy.vault.title} description={copy.vault.description} />
      <VaultApp />
    </>
  );
}
