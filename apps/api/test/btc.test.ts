import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BtcScanner, detectBtcAddressType, extractBtcFacts, p2pkScript, scriptHash, type EsploraTx } from "../src/btc.js";

const load = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));

describe("detectBtcAddressType", () => {
  it.each([
    ["1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2", "p2pkh"],
    ["3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", "p2sh"],
    ["bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", "p2wpkh"],
    ["BC1QAR0SRRR7XFKVY5L643LYDNW9RE59GTZZWF5MDQ", "p2wpkh"],
    ["bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3", "p2wsh"],
    ["bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297", "p2tr"],
    ["02" + "ab".repeat(32), "p2pk"],
    ["04" + "cd".repeat(64), "p2pk"],
  ])("%s → %s", (a, t) => {
    expect(detectBtcAddressType(a)?.type).toBe(t);
  });
  it.each(["", "0x52908400098527886E0F7030069857D2E4169EE7", "bc1qAR0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx", "1O0", "05" + "ab".repeat(32)])(
    "rejects %s",
    (a) => {
      expect(detectBtcAddressType(a)).toBeNull();
    },
  );
});

describe("extractBtcFacts (fixtures)", () => {
  it("spent address with change back to itself and later receipts", () => {
    const f = load("esplora-spent-reused.json");
    const facts = extractBtcFacts(f.address, "p2wpkh", f.info, f.txs);
    expect(facts).toMatchObject({
      txCount: 4,
      unconfirmedTxCount: 1,
      fundedTxoCount: 4,
      fundedSum: 84000,
      spentTxoCount: 1,
      spentSum: 50000,
      balance: 34000,
      hasSpent: true,
      firstSpend: { txid: "bb".repeat(32), time: 1700002000, blockHeight: 200, confirmed: true },
      receivedAfterFirstSpend: true,
      receivedAfterFirstSpendSum: 19000 + 10000 + 5000,
      historyComplete: true,
      txsExamined: 4,
      keyInScript: false,
    });
  });
  it("never-spent address", () => {
    const f = load("esplora-unspent.json");
    const facts = extractBtcFacts(f.address, "p2pkh", f.info, f.txs);
    expect(facts).toMatchObject({ hasSpent: false, firstSpend: null, receivedAfterFirstSpend: false, balance: 10000, txCount: 2, historyComplete: true });
  });
  it("truncated history with an unseen spend reports unknown reuse", () => {
    const f = load("esplora-unspent.json");
    const info = { ...f.info, chain_stats: { ...f.info.chain_stats, tx_count: 500, spent_txo_count: 3, spent_txo_sum: 100 } };
    const facts = extractBtcFacts(f.address, "p2pkh", info, f.txs);
    expect(facts).toMatchObject({ hasSpent: true, firstSpend: null, receivedAfterFirstSpend: null, historyComplete: false });
  });
  it("spend found but no later receipt → false only when history is complete", () => {
    const f = load("esplora-spent-reused.json");
    const onlySpend = f.txs.filter((t: EsploraTx) => t.txid === "aa".repeat(32) || t.txid === "bb".repeat(32));
    onlySpend[0].vout = onlySpend[0].vout.filter((o: { scriptpubkey_address: string }) => o.scriptpubkey_address !== f.address);
    const info = { chain_stats: { ...f.info.chain_stats, tx_count: 2 }, mempool_stats: { ...f.info.mempool_stats, tx_count: 0 } };
    expect(extractBtcFacts(f.address, "p2wpkh", info, onlySpend).receivedAfterFirstSpend).toBe(false);
    const info2 = { ...info, chain_stats: { ...info.chain_stats, tx_count: 99 } };
    expect(extractBtcFacts(f.address, "p2wpkh", info2, onlySpend).receivedAfterFirstSpend).toBeNull();
  });
  it("P2TR / P2PK flag the key-in-script fact", () => {
    const f = load("esplora-unspent.json");
    expect(extractBtcFacts(f.address, "p2tr", f.info, f.txs).keyInScript).toBe(true);
  });
});

describe("P2PK scripthash", () => {
  it("builds <len><pubkey>OP_CHECKSIG and a reversed sha256", () => {
    const pk = "02" + "ab".repeat(32);
    expect(p2pkScript(pk)).toBe("21" + pk + "ac");
    expect(scriptHash("")).toBe("55b852781b9995a44c939b64e441ae2724b96f99c8f4fb9a141cfc9842c4b0e3");
  });
});

describe("BtcScanner", () => {
  function fakeFetch(routes: Record<string, unknown>, calls: string[]) {
    return (async (url: string) => {
      calls.push(url);
      const path = url.replace("https://btc.example/api", "");
      if (!(path in routes)) return new Response("not found", { status: 404 });
      return new Response(JSON.stringify(routes[path]), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
  }

  it("fetches info + txs, caches for 60 s, then refetches", async () => {
    const f = load("esplora-spent-reused.json");
    const calls: string[] = [];
    let t = 1_000_000;
    const s = new BtcScanner({
      baseUrl: "https://btc.example/api/",
      fetchImpl: fakeFetch({ [`/address/${f.address}`]: f.info, [`/address/${f.address}/txs`]: f.txs }, calls),
      now: () => t,
    });
    const a = await s.scan(f.address, "p2wpkh");
    expect(a.cached).toBe(false);
    expect(a.facts.receivedAfterFirstSpend).toBe(true);
    expect(calls).toHaveLength(2);
    t += 59_000;
    expect((await s.scan(f.address, "p2wpkh")).cached).toBe(true);
    expect(calls).toHaveLength(2);
    t += 2_000;
    expect((await s.scan(f.address, "p2wpkh")).cached).toBe(false);
    expect(calls).toHaveLength(4);
  });

  it("paginates confirmed history 25 at a time", async () => {
    const f = load("esplora-unspent.json");
    const mk = (i: number): EsploraTx => ({ txid: i.toString(16).padStart(64, "0"), vin: [], vout: [{ scriptpubkey_address: f.address, value: 1 }], status: { confirmed: true, block_height: 1000 - i, block_time: 1 } });
    const p1 = Array.from({ length: 25 }, (_, i) => mk(i));
    const p2 = Array.from({ length: 5 }, (_, i) => mk(25 + i));
    const info = { chain_stats: { funded_txo_count: 30, funded_txo_sum: 30, spent_txo_count: 0, spent_txo_sum: 0, tx_count: 30 }, mempool_stats: f.info.mempool_stats };
    const calls: string[] = [];
    const s = new BtcScanner({
      baseUrl: "https://btc.example/api",
      fetchImpl: fakeFetch({ [`/address/${f.address}`]: info, [`/address/${f.address}/txs`]: p1, [`/address/${f.address}/txs/chain/${p1[24]!.txid}`]: p2 }, calls),
    });
    const r = await s.scan(f.address, "p2pkh");
    expect(calls).toHaveLength(3);
    expect(r.facts.txsExamined).toBe(30);
    expect(r.facts.historyComplete).toBe(true);
  });

  it("uses the scripthash endpoint for P2PK and maps upstream 400 to a client error", async () => {
    const calls: string[] = [];
    const s = new BtcScanner({ baseUrl: "https://btc.example/api", fetchImpl: fakeFetch({}, calls) });
    const pk = "02" + "ab".repeat(32);
    await expect(s.scan(pk, "p2pk")).rejects.toMatchObject({ status: 400 });
    expect(calls[0]).toBe(`https://btc.example/api/scripthash/${scriptHash(p2pkScript(pk))}`);
  });
});
