import { Suspense } from "react";
import { copy } from "@qcloak/config";
import { pageMeta } from "@/lib/meta";
import { PageTitle, Skeleton } from "@/components/ui/Field";
import { AlertsApp } from "@/components/alerts/AlertsApp";

export const metadata = pageMeta({ title: copy.alerts.title, description: copy.alerts.description, path: "/alerts" });

export default function AlertsPage() {
  return (
    <>
      <PageTitle title={copy.alerts.title} description={copy.alerts.description} />
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-[20px]" />}>
        <AlertsApp />
      </Suspense>
    </>
  );
}
