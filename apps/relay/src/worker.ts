import { and, asc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { isActive, paidUntilOf, PRODUCT, relayJobs, relayStatus, type Db } from "@qcloak/db";
import type { Address, Hex } from "viem";
import type { RelayChain } from "./chain.js";
import { cancelExitCalldata } from "./guard.js";
import type { Logger } from "./log.js";
import { bumpFees, checkLimits, initialFees, NonceManager, type Fees, type Limits } from "./policy.js";

export interface WorkerOptions {
  vault: Address;
  maxFeeWei: bigint;
  minBalanceWei: bigint;
  limits: Limits;
  stuckAfterMs: number;
  maxAttempts?: number;
  batch?: number;
  now?: () => number;
}

type Job = typeof relayJobs.$inferSelect;

const errText = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0]!.slice(0, 200) : String(e).slice(0, 200));
const isNonceError = (e: unknown) => /nonce too low|already known|replacement transaction underpriced|nonce has already been used/i.test(errText(e));

export class RelayWorker {
  readonly nonces: NonceManager;
  balance: bigint | null = null;
  lastError: string | null = null;
  sentCount = 0;
  private readonly now: () => number;

  constructor(
    private readonly db: Db,
    private readonly chain: RelayChain,
    private readonly opts: WorkerOptions,
    private readonly log: Logger,
  ) {
    this.nonces = new NonceManager(() => chain.getPendingNonce());
    this.now = opts.now ?? Date.now;
  }

  /** On boot: a job left in "sending" was never signed+persisted; put it back in the queue. */
  async recover(): Promise<void> {
    await this.db.update(relayJobs).set({ status: "queued", updatedAt: new Date(this.now()) }).where(eq(relayJobs.status, "sending"));
  }

  async tick(): Promise<void> {
    await this.reportBalance();
    await this.monitorSent();
    await this.processQueue();
  }

  async reportBalance(): Promise<void> {
    const balance = await this.chain.getBalance();
    this.balance = balance;
    const ok = balance >= this.opts.minBalanceWei;
    if (!ok) this.log.warn("relay float below minimum", { balanceWei: balance.toString(), minBalanceWei: this.opts.minBalanceWei.toString() });
    const row = {
      id: "relay",
      address: this.chain.address.toLowerCase(),
      balanceWei: balance.toString(),
      minBalanceWei: this.opts.minBalanceWei.toString(),
      ok,
      updatedAt: new Date(this.now()),
    };
    await this.db.insert(relayStatus).values(row).onConflictDoUpdate({ target: relayStatus.id, set: row });
  }

  /** Confirms mined jobs and bumps fees on stuck ones (same nonce, same cancelExit calldata). */
  async monitorSent(): Promise<void> {
    const sent = await this.db.select().from(relayJobs).where(eq(relayJobs.status, "sent")).orderBy(asc(relayJobs.txNonce));
    for (const job of sent) {
      let mined: "success" | "reverted" | null = null;
      let minedHash: string | null = null;
      for (const h of job.txHashes) {
        const s = await this.chain.getReceiptStatus(h as Hex);
        if (s) {
          mined = s;
          minedHash = h;
          break;
        }
      }
      if (mined) {
        await this.update(job.id, {
          status: mined === "success" ? "confirmed" : "failed",
          txHash: minedHash,
          lastError: mined === "reverted" ? "transaction reverted on-chain" : null,
        });
        this.log.info("relay tx mined", { status: mined });
        continue;
      }
      const last = job.lastBroadcastAt ?? job.sentAt;
      if (!last || this.now() - last.getTime() < this.opts.stuckAfterMs) continue;
      const prev: Fees = { maxFeePerGas: BigInt(job.maxFeePerGas ?? "0"), maxPriorityFeePerGas: BigInt(job.maxPriorityFeePerGas ?? "0") };
      const next = bumpFees(prev, this.opts.maxFeeWei);
      if (!next) continue; // already at the fee cap; keep waiting
      const data = cancelExitCalldata(job.account as Address, BigInt(job.nonce), job.leaf, job.sig as Hex);
      try {
        const gas = await this.chain.estimateGas(this.opts.vault, data).catch(() => 400_000n);
        const signed = await this.chain.sign({ to: this.opts.vault, data, nonce: job.txNonce!, gas: (gas * 5n) / 4n, ...next });
        await this.chain.broadcast(signed.raw);
        await this.update(job.id, {
          txHash: signed.hash,
          txHashes: [...job.txHashes, signed.hash],
          maxFeePerGas: next.maxFeePerGas.toString(),
          maxPriorityFeePerGas: next.maxPriorityFeePerGas.toString(),
          lastBroadcastAt: new Date(this.now()),
          attempts: job.attempts + 1,
        });
        this.log.info("relay tx fee bumped", { txNonce: job.txNonce!, maxFeePerGas: next.maxFeePerGas.toString() });
      } catch (err) {
        // "nonce too low" here means one of our earlier hashes was mined; the next tick sees its receipt.
        this.log.warn("fee bump failed", { error: errText(err) });
      }
    }
  }

  async processQueue(): Promise<void> {
    const now = this.now();
    const queued = await this.db
      .select()
      .from(relayJobs)
      .where(and(eq(relayJobs.status, "queued"), lte(relayJobs.nextAttemptAt, new Date(now))))
      // RELAY_PRIORITY entitlement holders are dequeued first (docs/token/spec.md, Relay change).
      .orderBy(
        sql`CASE WHEN EXISTS (SELECT 1 FROM entitlements e WHERE e.account = ${relayJobs.account} AND e.product = ${PRODUCT.RELAY_PRIORITY} AND e.paid_until > ${Math.floor(now / 1000)}) THEN 0 ELSE 1 END`,
        asc(relayJobs.createdAt),
      )
      .limit(this.opts.batch ?? 5);
    for (const job of queued) {
      const stop = await this.processJob(job);
      if (stop) break;
    }
  }

  /** Returns true when the queue should stop for this tick (global limit or fee cap). */
  private async processJob(job: Job): Promise<boolean> {
    const now = this.now();
    const hourAgo = new Date(now - 3_600_000);
    const sends = await this.db
      .select({ account: relayJobs.account, sentAt: relayJobs.sentAt })
      .from(relayJobs)
      .where(and(isNotNull(relayJobs.sentAt), gte(relayJobs.sentAt, hourAgo), inArray(relayJobs.status, ["sent", "confirmed", "failed"])));
    // Priority accounts skip the per-account hourly limit; the global limit still applies.
    const priority = isActive(await paidUntilOf(this.db, job.account, PRODUCT.RELAY_PRIORITY), Math.floor(now / 1000));
    const decision = checkLimits(
      sends.map((s) => s.sentAt!.getTime()),
      priority ? [] : sends.filter((s) => s.account === job.account).map((s) => s.sentAt!.getTime()),
      now,
      this.opts.limits,
    );
    if (!decision.ok) {
      await this.update(job.id, { nextAttemptAt: new Date(decision.retryAt), lastError: `rate limited (${decision.scope})` });
      this.log.warn("relay rate limit reached", { scope: decision.scope });
      return decision.scope === "global";
    }

    // claim (guards against a second relay instance)
    const claimed = await this.db
      .update(relayJobs)
      .set({ status: "sending", updatedAt: new Date(now) })
      .where(and(eq(relayJobs.id, job.id), eq(relayJobs.status, "queued")))
      .returning({ id: relayJobs.id });
    if (!claimed.length) return false;

    const data = cancelExitCalldata(job.account as Address, BigInt(job.nonce), job.leaf, job.sig as Hex);
    const retry = async (msg: string, delayMs: number) => {
      const attempts = job.attempts + 1;
      const failed = attempts >= (this.opts.maxAttempts ?? 5);
      await this.update(job.id, {
        status: failed ? "failed" : "queued",
        attempts,
        lastError: msg,
        nextAttemptAt: new Date(this.now() + delayMs),
      });
    };

    try {
      const sim = await this.chain.simulate(this.opts.vault, data);
      if (!sim.ok) {
        if (sim.reverted) {
          await this.update(job.id, { status: "failed", lastError: `simulation reverted: ${sim.reason}` });
          this.log.info("relay job dropped: simulation reverted", { reason: sim.reason });
        } else await retry(`simulation unavailable: ${sim.reason}`, 30_000);
        return false;
      }
      const [baseFee, prio] = await Promise.all([this.chain.getBaseFee(), this.chain.estimatePriorityFee()]);
      const fees = initialFees(baseFee, prio, this.opts.maxFeeWei);
      if (!fees) {
        await this.update(job.id, { status: "queued", lastError: "base fee above RELAY_MAX_FEE_GWEI; waiting", nextAttemptAt: new Date(this.now() + 60_000) });
        return true;
      }
      const gas = ((await this.chain.estimateGas(this.opts.vault, data)) * 5n) / 4n;
      const nonce = await this.nonces.next();
      const signed = await this.chain.sign({ to: this.opts.vault, data, nonce, gas, ...fees });
      // Persist before broadcasting so a crash can never lose track of a signed tx.
      await this.update(job.id, {
        status: "sent",
        txHash: signed.hash,
        txHashes: [signed.hash],
        txNonce: nonce,
        maxFeePerGas: fees.maxFeePerGas.toString(),
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas.toString(),
        sentAt: new Date(this.now()),
        lastBroadcastAt: new Date(this.now()),
        attempts: job.attempts + 1,
        lastError: null,
      });
      try {
        await this.chain.broadcast(signed.raw);
      } catch (err) {
        if (isNonceError(err)) this.nonces.reset();
        await this.update(job.id, { txHash: null, txHashes: [], txNonce: null, sentAt: null, lastBroadcastAt: null });
        await retry(`broadcast failed: ${errText(err)}`, 15_000);
        return false;
      }
      this.nonces.commit(nonce);
      this.sentCount++;
      this.log.info("relay tx sent", { txNonce: nonce });
      return false;
    } catch (err) {
      await retry(errText(err), 30_000);
      this.lastError = errText(err);
      return false;
    }
  }

  private async update(id: string, set: Partial<typeof relayJobs.$inferInsert>): Promise<void> {
    await this.db
      .update(relayJobs)
      .set({ ...set, updatedAt: new Date(this.now()) })
      .where(eq(relayJobs.id, id));
  }
}
