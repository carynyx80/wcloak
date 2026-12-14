"use client";

import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useId, useState } from "react";
import type { Address } from "viem";
import { copy } from "@qcloak/config";
import { Button, ButtonLink } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";
import { Field, inputCls, Panel, Skeleton } from "@/components/ui/Field";
import { toast } from "@/components/ui/toast";
import { Icon } from "@/components/shell/icons";
import { cn } from "@/lib/cn";
import { watchApi, type ChannelAvailability, type WatchChannel } from "@/lib/token/api";
import { isEmail, isHttpsUrl } from "@/lib/token/message";
import { alertsErrorText, useSignAlert, useWatch } from "./hooks";

const C = copy.alerts.channels;
type Kind = "webhook" | "telegram" | "email";
const label: Record<Kind, string> = { webhook: C.webhook, telegram: C.telegram, email: C.email };

/** Which kinds to offer. Unknown availability (older API) offers all three; reported unavailable ones are hidden. */
export function offeredKinds(av: ChannelAvailability | null | undefined): Kind[] {
  const all: Kind[] = ["webhook", "telegram", "email"];
  return av ? all.filter((k) => av[k]) : all;
}

export function Channels({
  account,
  available,
  exitWatchActive,
  canAdd,
}: {
  account: Address;
  available: ChannelAvailability | null;
  exitWatchActive: boolean;
  /** The API accepts channels only with an active Exit Watch or scan slot. */
  canAdd: boolean;
}) {
  const uid = useId();
  const kinds = offeredKinds(available);
  const [kind, setKind] = useState<Kind>(kinds[0] ?? "webhook");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [tg, setTg] = useState<{ code: string; url: string | null } | null>(null);
  const watch = useWatch(account);
  const qc = useQueryClient();
  const sign = useSignAlert(account);
  const channels = (watch.data?.channels ?? []).filter((c) => c.kind !== "address");

  const refresh = () => qc.invalidateQueries({ queryKey: ["watch", account] });

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    try {
      await fn();
      toast(ok, "ok");
      await refresh();
      return true;
    } catch (e) {
      toast(alertsErrorText(e), "error");
      return false;
    } finally {
      setBusy(null);
    }
  }

  const valid = kind === "webhook" ? isHttpsUrl(value) : kind === "email" ? isEmail(value) : true;
  const err = value && !valid ? (kind === "webhook" ? C.webhookInvalid : C.emailInvalid) : null;

  async function add() {
    const target = value.trim();
    const done = await run("add", async () => watchApi.subscribe(await sign("subscribe-exit-watch", kind, target)), C.added);
    if (done) setValue("");
  }

  async function linkTelegram() {
    setBusy("tg");
    try {
      setTg(await watchApi.telegramLink(account));
    } catch (e) {
      toast(alertsErrorText(e), "error");
    } finally {
      setBusy(null);
    }
  }

  async function confirmTelegram() {
    if (!tg) return;
    const done = await run("add", async () => watchApi.subscribe(await sign("subscribe-exit-watch", "telegram", tg.code)), C.added);
    if (done) setTg(null);
  }

  async function remove(c: WatchChannel) {
    await run(`rm:${c.id ?? c.target}`, async () => watchApi.unsubscribe(await sign("unsubscribe-exit-watch", c.kind as Kind, c.id ?? c.target)), C.removed);
  }

  async function test() {
    await run("test", async () => watchApi.test(await sign("send-test-alert", "all", "*")), C.testSent);
  }

  return (
    <section className="card p-5 sm:p-7" aria-labelledby={`${uid}-h`}>
      <div className="flex items-start gap-3">
        <span className="mt-1 text-moon">{Icon.alerts("size-5")}</span>
        <div>
          <h2 id={`${uid}-h`} className="text-2xl font-normal">
            {C.title}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-mist/70">{C.body}</p>
        </div>
      </div>
      {!exitWatchActive && <Panel tone="warn" className="mt-4">{C.inactive}</Panel>}

      <h3 className="eyebrow mt-6">{C.list}</h3>
      <ul className="mt-2 divide-y divide-seam rounded-2xl border border-seam">
        {watch.isLoading && (
          <li className="p-4">
            <Skeleton className="h-5 w-2/3" />
          </li>
        )}
        {watch.isError && <li className="p-4 text-sm text-ember">{alertsErrorText(watch.error)}</li>}
        {watch.data && channels.length === 0 && <li className="p-4 text-sm text-shade">{C.empty}</li>}
        <AnimatePresence initial={false}>
          {channels.map((c) => (
            <motion.li
              key={`${c.kind}:${c.id ?? c.target}`}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-center gap-3 overflow-hidden px-4 py-3 text-sm"
            >
              <span className="w-20 shrink-0 font-semibold">{label[c.kind as Kind] ?? c.kind}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-mist/75">{c.target}</span>
              {c.pending && <span className="shrink-0 rounded-full border border-lamp/40 px-2 py-0.5 text-[0.7rem] text-lamp">{C.pending}</span>}
              <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => void remove(c)} aria-label={`${C.remove} ${label[c.kind as Kind] ?? c.kind}`}>
                {C.remove}
              </Button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      {kinds.length === 0 ? (
        <Panel className="mt-5">{C.noneAvailable}</Panel>
      ) : (
        <div className="mt-6">
          <div role="tablist" aria-label={C.add} className="inline-flex rounded-full border border-seam-strong bg-ink/50 p-1">
            {kinds.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => {
                  setKind(k);
                  setValue("");
                }}
                className={cn("relative h-9 rounded-full px-4 text-sm font-semibold transition-colors", kind === k ? "text-moon-ink" : "text-shade hover:text-mist")}
              >
                {kind === k && <motion.span layoutId={`${uid}-pill`} className="absolute inset-0 rounded-full bg-moon" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                <span className="relative">{label[k]}</span>
              </button>
            ))}
          </div>

          {kind !== "telegram" ? (
            <form
              className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start"
              onSubmit={(e) => {
                e.preventDefault();
                if (valid && value.trim()) void add();
              }}
            >
              <Field label={kind === "webhook" ? C.webhookLabel : C.emailLabel} hint={kind === "webhook" ? C.webhookHint : C.emailHint} error={err} className="flex-1">
                <input
                  className={cn(inputCls, "text-sm", kind === "webhook" && "font-mono")}
                  type={kind === "email" ? "email" : "url"}
                  inputMode={kind === "email" ? "email" : "url"}
                  placeholder={kind === "email" ? "you@example.org" : "https://"}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  autoComplete={kind === "email" ? "email" : "off"}
                  spellCheck={false}
                />
              </Field>
              <Button type="submit" className="sm:mt-[26px]" disabled={!canAdd || !!busy || !value.trim() || !valid}>
                {busy === "add" ? copy.alerts.sign.waiting : C.add}
              </Button>
            </form>
          ) : (
            <div className="mt-4 space-y-3">
              {!tg ? (
                <Button variant="ghost" disabled={!canAdd || !!busy} onClick={() => void linkTelegram()}>
                  {C.telegramStart}
                </Button>
              ) : (
                <div className="rounded-2xl border border-seam bg-ink/40 p-4">
                  <p className="text-sm text-mist/80">{C.telegramStep}</p>
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-seam-strong bg-ink/60 px-3 py-2">
                    <code className="min-w-0 flex-1 break-all font-mono text-sm">/start {tg.code}</code>
                    <CopyButton value={`/start ${tg.code}`} />
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {tg.url && (
                      <ButtonLink href={tg.url} external variant="ghost" size="sm">
                        {C.telegramOpen}
                        {Icon.external("size-4")}
                      </ButtonLink>
                    )}
                    <Button size="sm" disabled={!!busy} onClick={() => void confirmTelegram()}>
                      {busy === "add" ? copy.alerts.sign.waiting : C.telegramConfirm}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 border-t border-seam pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-mist/70">{C.testBody}</p>
        <Button variant="ghost" size="sm" disabled={!canAdd || !!busy || channels.length === 0} onClick={() => void test()}>
          {busy === "test" ? copy.alerts.sign.waiting : C.test}
        </Button>
      </div>
    </section>
  );
}
