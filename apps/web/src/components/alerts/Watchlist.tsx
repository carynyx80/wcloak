"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useId, useState } from "react";
import type { Address } from "viem";
import { copy } from "@qcloak/config";
import { Button } from "@/components/ui/Button";
import { Field, inputCls, Panel, Skeleton } from "@/components/ui/Field";
import { toast } from "@/components/ui/toast";
import { Icon } from "@/components/shell/icons";
import { cn } from "@/lib/cn";
import { watchApi } from "@/lib/token/api";
import { watchAddress } from "@/lib/token/message";
import { alertsErrorText, useSignAlert, useWatch } from "./hooks";

const W = copy.alerts.watchlist;
const verdictText: Record<string, string> = copy.scan.verdict;

export function Watchlist({ account, slots }: { account: Address; slots: number }) {
  const uid = useId();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const watch = useWatch(account);
  const qc = useQueryClient();
  const sign = useSignAlert(account);
  const list = watch.data?.watchlist ?? [];
  const used = list.length;
  const parsed = watchAddress(value);
  const full = used >= slots;

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    try {
      await fn();
      toast(ok, "ok");
      await qc.invalidateQueries({ queryKey: ["watch", account] });
      return true;
    } catch (e) {
      toast(alertsErrorText(e), "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card p-5 sm:p-7" aria-labelledby={`${uid}-h`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-1 text-moon">{Icon.watch("size-5")}</span>
          <div>
            <h2 id={`${uid}-h`} className="text-2xl font-normal">
              {W.title}
            </h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-mist/70">{W.body}</p>
          </div>
        </div>
        {slots > 0 && (
          <span className={cn("inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs", full ? "border-moon/50 text-moon" : "border-seam-strong text-shade")}>
            <span aria-hidden className={cn("size-2 rounded-full", full ? "bg-moon" : "border border-moon/60")} />
            {full ? W.slotUsed : W.slotFree}
          </span>
        )}
      </div>

      {slots === 0 && <Panel tone="warn" className="mt-4">{W.none}</Panel>}

      <ul className="mt-5 divide-y divide-seam rounded-2xl border border-seam">
        {watch.isLoading && (
          <li className="p-4">
            <Skeleton className="h-5 w-1/2" />
          </li>
        )}
        {watch.isError && <li className="p-4 text-sm text-ember">{alertsErrorText(watch.error)}</li>}
        {watch.data && list.length === 0 && <li className="p-4 text-sm text-shade">{W.empty}</li>}
        <AnimatePresence initial={false}>
          {list.map((a) => (
            <motion.li
              key={a.id ?? a.address}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-center gap-3 overflow-hidden px-4 py-3 text-sm"
            >
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{a.address}</span>
              {a.verdict && (
                <span
                  className={cn(
                    "shrink-0 rounded-full border px-2 py-0.5 text-[0.7rem]",
                    a.verdict === "exposed" ? "border-ember/50 text-ember" : a.verdict === "hidden" ? "border-moon/50 text-moon" : "border-seam-strong text-shade",
                  )}
                >
                  {verdictText[a.verdict] ?? a.verdict}
                </span>
              )}
              <Button
                size="sm"
                variant="quiet"
                disabled={!!busy}
                onClick={() => void run(`rm:${a.address}`, async () => watchApi.removeAddress(await sign("remove-watch-address", "address", a.id ?? a.address)), W.removed)}
              >
                {W.remove}
              </Button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      <form
        className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-start"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!parsed || full) return;
          const ok = await run("add", async () => watchApi.addAddress(await sign("add-watch-address", "address", parsed)), W.added);
          if (ok) setValue("");
        }}
      >
        <Field label={W.label} className="flex-1" error={value && !parsed ? W.invalid : value && full && slots > 0 ? W.full : null} hint={full && slots > 0 ? W.full : undefined}>
          <input className={cn(inputCls, "font-mono text-sm")} placeholder={W.placeholder} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
        <Button type="submit" className="sm:mt-[26px]" disabled={!!busy || !parsed || full}>
          {busy === "add" ? copy.alerts.sign.waiting : W.add}
        </Button>
      </form>
    </section>
  );
}
