import { describe, expect, it } from "vitest";
import { entitlements, PRODUCT, relayJobs, relayStatus, type Db } from "@qcloak/db";
import { memoryDb } from "@qcloak/db/testing";
import { eq } from "drizzle-orm";
import { keccak256, toHex, type Address, type Hex } from "viem";
import type { RelayChain, SendRequest, SimResult } from "../src/chain.js";
import { assertCancelExitOnly, CANCEL_EXIT_SELECTOR } from "../src/guard.js";
import { createLogger } from "../src/log.js";
import { RelayWorker } from "../src/worker.js";

const VAULT = "0x00000000000000000000000000000000000000b1" as Address;
const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";
const SIG = "0x" + "ab".repeat(2500);
const log = createLogger("test", true);

class FakeRelayChain implements RelayChain {
  address = "0x00000000000000000000000000000000000000cc" as Address;
  balance = 10n ** 17n;
  pendingNonce = 7;
  baseFee = 10n;
  simulateResult: SimResult = { ok: true };
  signed: SendRequest[] = [];
  broadcasts: Hex[] = [];
  receipts = new Map<string, "success" | "reverted">();
  broadcastError: Error | null = null;
  async getBalance() { return this.balance; }
  async getPendingNonce() { return this.pendingNonce; }
  async getBaseFee() { return this.baseFee; }
  async estimatePriorityFee() { return 1n; }
  async simulate(to: Address, data: Hex) { assertCancelExitOnly({ to, data }, VAULT); return this.simulateResult; }
  async estimateGas(to: Address, data: Hex) { assertCancelExitOnly({ to, data }, VAULT); return 100_000n; }
  async sign(req: SendRequest) {
    assertCancelExitOnly({ to: req.to, data: req.data, value: 0n }, VAULT);
    this.signed.push(req);
    const raw = toHex(JSON.stringify({ ...req, gas: String(req.gas), maxFeePerGas: String(req.maxFeePerGas), maxPriorityFeePerGas: String(req.maxPriorityFeePerGas) }));
    return { hash: keccak256(raw), raw };
  }
  async broadcast(raw: Hex) { if (this.broadcastError) throw this.broadcastError; this.broadcasts.push(raw); }
  async getReceiptStatus(h: Hex) { return this.receipts.get(h) ?? null; }
}

let seq = 0;
async function addJob(db: Db, account: string, leaf: number, createdAt = new Date(1_000 + seq)) {
  const id = `00000000-0000-4000-8000-${(++seq).toString().padStart(12, "0")}`;
  await db.insert(relayJobs).values({ id, account, nonce: 1, leaf, sig: SIG, status: "queued", createdAt, nextAttemptAt: new Date(0) });
  return id;
}

function setup(db: Db, chain: FakeRelayChain, clock: { t: number }, limits = { perAccountPerHour: 2, globalPerHour: 3 }) {
  return new RelayWorker(db, chain, { vault: VAULT, maxFeeWei: 1000n, minBalanceWei: 10n ** 18n, limits, stuckAfterMs: 60_000, now: () => clock.t }, log);
}

describe("relay worker", () => {
  it("sends only cancelExit, with sequential nonces, and enforces per-account + global limits", async () => {
    const { db } = await memoryDb();
    const chain = new FakeRelayChain();
    const clock = { t: 10_000_000 };
    const w = setup(db, chain, clock);
    for (let i = 0; i < 3; i++) await addJob(db, A, i);
    for (let i = 0; i < 3; i++) await addJob(db, B, 10 + i);
    await w.tick();
    await w.tick();
    const jobs = await db.select().from(relayJobs);
    const sent = jobs.filter((j) => j.status === "sent");
    expect(sent).toHaveLength(3); // global limit
    expect(sent.filter((j) => j.account === A)).toHaveLength(2); // per-account limit
    expect(chain.signed.every((s) => s.to === VAULT && s.data.startsWith(CANCEL_EXIT_SELECTOR))).toBe(true);
    expect(chain.signed.map((s) => s.nonce)).toEqual([7, 8, 9]);
    expect(chain.signed.every((s) => s.maxFeePerGas <= 1000n)).toBe(true);
    const deferred = jobs.filter((j) => j.status === "queued");
    expect(deferred).toHaveLength(3);
    expect(deferred.every((j) => j.nextAttemptAt.getTime() > clock.t && /rate limited/.test(j.lastError ?? ""))).toBe(true);

    // an hour later the window has moved and the rest go out
    clock.t += 3_600_001;
    chain.pendingNonce = 10;
    await w.tick();
    expect((await db.select().from(relayJobs).where(eq(relayJobs.status, "sent"))).length).toBe(6);
  });

  it("drops a job whose re-simulation reverts and never signs it", async () => {
    const { db } = await memoryDb();
    const chain = new FakeRelayChain();
    chain.simulateResult = { ok: false, reverted: true, reason: "KeyAlreadyUsed" };
    const id = await addJob(db, A, 1);
    await setup(db, chain, { t: 5_000_000 }).tick();
    const [j] = await db.select().from(relayJobs).where(eq(relayJobs.id, id));
    expect(j).toMatchObject({ status: "failed", lastError: "simulation reverted: KeyAlreadyUsed" });
    expect(chain.signed).toHaveLength(0);
  });

  it("waits while the base fee is above the cap", async () => {
    const { db } = await memoryDb();
    const chain = new FakeRelayChain();
    chain.baseFee = 5000n;
    const id = await addJob(db, A, 1);
    await setup(db, chain, { t: 5_000_000 }).tick();
    const [j] = await db.select().from(relayJobs).where(eq(relayJobs.id, id));
    expect(j!.status).toBe("queued");
    expect(chain.signed).toHaveLength(0);
  });

  it("bumps a stuck tx with the same nonce up to the cap, then confirms", async () => {
    const { db } = await memoryDb();
    const chain = new FakeRelayChain();
    const clock = { t: 5_000_000 };
    const w = setup(db, chain, clock);
    const id = await addJob(db, A, 1);
    await w.tick();
    let [j] = await db.select().from(relayJobs).where(eq(relayJobs.id, id));
    expect(j).toMatchObject({ status: "sent", txNonce: 7, maxFeePerGas: "21" });
    clock.t += 30_000;
    await w.tick();
    expect(chain.signed).toHaveLength(1); // not stuck yet
    for (let i = 0; i < 40; i++) {
      clock.t += 61_000;
      await w.tick();
    }
    [j] = await db.select().from(relayJobs).where(eq(relayJobs.id, id));
    expect(chain.signed.length).toBeGreaterThan(5);
    expect(new Set(chain.signed.map((s) => s.nonce))).toEqual(new Set([7]));
    expect(BigInt(j!.maxFeePerGas!)).toBeLessThanOrEqual(1000n);
    const fees = chain.signed.map((s) => s.maxFeePerGas);
    expect(fees.every((f, i) => i === 0 || f > fees[i - 1]!)).toBe(true);
    expect(j!.txHashes.length).toBe(chain.signed.length);
    // the first (lowest-fee) hash gets mined
    chain.receipts.set(j!.txHashes[0]!, "success");
    await w.tick();
    [j] = await db.select().from(relayJobs).where(eq(relayJobs.id, id));
    expect(j).toMatchObject({ status: "confirmed", txHash: j!.txHashes[0] });
  });

  it("requeues and resyncs the nonce when broadcast fails with nonce too low", async () => {
    const { db } = await memoryDb();
    const chain = new FakeRelayChain();
    chain.broadcastError = new Error("nonce too low");
    const id = await addJob(db, A, 1);
    const w = setup(db, chain, { t: 5_000_000 });
    await w.tick();
    const [j] = await db.select().from(relayJobs).where(eq(relayJobs.id, id));
    expect(j).toMatchObject({ status: "queued", txHash: null, txNonce: null, attempts: 1 });
    expect(j!.lastError).toMatch(/nonce too low/);
  });

  it("reports the float and flags it low", async () => {
    const { db } = await memoryDb();
    const chain = new FakeRelayChain();
    await setup(db, chain, { t: 5_000_000 }).tick();
    const [s] = await db.select().from(relayStatus);
    expect(s).toMatchObject({ address: chain.address, balanceWei: (10n ** 17n).toString(), ok: false });
  });

  it("recover() requeues jobs left in sending", async () => {
    const { db } = await memoryDb();
    const id = await addJob(db, A, 1);
    await db.update(relayJobs).set({ status: "sending" }).where(eq(relayJobs.id, id));
    await setup(db, new FakeRelayChain(), { t: 1 }).recover();
    const [j] = await db.select().from(relayJobs).where(eq(relayJobs.id, id));
    expect(j!.status).toBe("queued");
  });

  it("RELAY_PRIORITY: dequeued first and skips the per-account limit, but not the global limit; still only cancelExit", async () => {
    const { db } = await memoryDb();
    const chain = new FakeRelayChain();
    const clock = { t: 10_000_000_000 };
    const w = setup(db, chain, clock, { perAccountPerHour: 1, globalPerHour: 3 });
    // B queued first (older), A has priority
    for (let i = 0; i < 2; i++) await addJob(db, B, 20 + i, new Date(1));
    for (let i = 0; i < 3; i++) await addJob(db, A, 30 + i, new Date(2 + i));
    await db.insert(entitlements).values({ account: A, product: PRODUCT.RELAY_PRIORITY, paidUntil: clock.t / 1000 + 3600, updatedBlock: 1 });
    await w.tick();
    const jobs = await db.select().from(relayJobs);
    const sent = jobs.filter((j) => j.status === "sent");
    expect(sent).toHaveLength(3); // global limit holds
    expect(sent.every((j) => j.account === A)).toBe(true); // 3 sends from A despite perAccountPerHour = 1
    expect(chain.signed.every((s) => s.to === VAULT && s.data.startsWith(CANCEL_EXIT_SELECTOR))).toBe(true);
  });

  it("an expired RELAY_PRIORITY entitlement gives no priority", async () => {
    const { db } = await memoryDb();
    const chain = new FakeRelayChain();
    const clock = { t: 10_000_000_000 };
    const w = setup(db, chain, clock, { perAccountPerHour: 1, globalPerHour: 10 });
    for (let i = 0; i < 2; i++) await addJob(db, A, 40 + i);
    await db.insert(entitlements).values({ account: A, product: PRODUCT.RELAY_PRIORITY, paidUntil: clock.t / 1000, updatedBlock: 1 });
    await w.tick();
    expect((await db.select().from(relayJobs).where(eq(relayJobs.status, "sent"))).length).toBe(1);
  });
});
