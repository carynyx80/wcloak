"use client";

import { copy } from "@qcloak/config";
import { cn } from "@/lib/cn";
import { useTokenInfo } from "./hooks";

const S = copy.status;
const names = { webhook: copy.alerts.channels.webhook, telegram: copy.alerts.channels.telegram, email: copy.alerts.channels.email } as const;

/**
 * One line on /status: is the alert watcher answering, and which channels it can send on.
 * `fromStatus` is the watcher flag from /v1/status when present (undefined while loading).
 */
export function WatcherLine({ fromStatus }: { fromStatus?: boolean | null }) {
  const q = useTokenInfo();
  const notConfigured = q.error && "notConfigured" in q.error && (q.error as { notConfigured: boolean }).notConfigured;
  const ok = fromStatus ?? q.data?.watcher?.ok ?? null;
  const state: "ok" | "down" | "off" | "unknown" = notConfigured ? "off" : ok === true ? "ok" : ok === false || q.isError ? "down" : "unknown";
  const ch = q.data?.channels;
  const avail = ch ? (Object.keys(names) as (keyof typeof names)[]).filter((k) => ch[k]) : [];
  return (
    <div className="card flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 text-sm sm:px-7" aria-live="polite">
      <span className={cn("size-2 rounded-full", state === "ok" ? "bg-moon" : state === "down" ? "bg-ember" : "bg-shade")} aria-hidden />
      <span className="font-semibold">{S.watcher}</span>
      <span className={cn("font-mono", state === "down" ? "text-ember" : state === "ok" ? "text-mist" : "text-shade")}>
        {q.isLoading && fromStatus === undefined ? "…" : state === "ok" ? S.watcherOk : state === "down" ? S.watcherDown : state === "off" ? S.watcherOff : S.unknown}
      </span>
      {avail.length > 0 && (
        <span className="ml-auto text-xs text-shade">
          {S.watcherChannels}: {avail.map((k) => names[k]).join(", ")}
        </span>
      )}
    </div>
  );
}
