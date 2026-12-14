import { notFound } from "next/navigation";
import { copy, deployments } from "@qcloak/config";
import { pageMeta } from "@/lib/meta";
import { TokenStats } from "@/components/TokenStats";

export const metadata = pageMeta({ title: copy.token.title, description: copy.token.description, path: "/token" });

export default function TokenPage() {
  if (!deployments.token) notFound();
  return (
    <div className="mx-auto max-w-[860px] px-4 pt-10 md:px-8 md:pt-16">
      <h1 className="text-[clamp(2.3rem,5vw,3.6rem)] font-light leading-[1.05]">{copy.token.title}</h1>
      <p className="mt-4 text-lg leading-relaxed text-mist/75">{copy.token.description}</p>
      <TokenStats address={deployments.token} />
      <p className="mt-6 text-sm text-shade">{copy.token.note}</p>
    </div>
  );
}
