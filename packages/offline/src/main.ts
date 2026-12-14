import "./style.css";
import { brand } from "../../config/src/brand";
import data from "./generated/data.json";
import { decodeBool, encodeVerify, maskedCodeHash } from "./abi";

type Vector = { no: number; corruption: string; expected: boolean; digest: string; root: string; leaf: number; sig: string };
type Hash = { name: string; address: string | null; codeHash: string; immutables: { start: number; length: number }[] };
type Data = {
  vectors: Vector[];
  notice: string;
  hashes: { chainId: number | null; blockNumber: number | null; gitCommit: string | null; contracts: Hash[] };
  deployments: Record<string, { addresses: Record<string, string>; blockNumber: number | null; gitCommit: string | null }>;
};
const D = data as Data;

const NETWORKS = [
  { id: 4663, label: `${brand.chain.name} mainnet`, rpc: "https://rpc.mainnet.chain.robinhood.com" },
  { id: 46630, label: `${brand.chain.name} testnet`, rpc: "https://rpc.testnet.chain.robinhood.com" },
];
const NAMES = ["WotsVerifier", "QcloakVault", "QcloakVerifierRouter", "EcdsaVerifier", "QcloakKeys"];

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isAddr = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s);

const MARK = `<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="#6ff0d2" fill-rule="evenodd" d="M32 4C17.6 4 9.5 15.6 9.5 30.5c0 11.2-2.6 20.6-6.5 29.5h19.2c1.7-3.8 5.4-6.2 9.8-6.2s8.1 2.4 9.8 6.2H61c-3.9-8.9-6.5-18.3-6.5-29.5C54.5 15.6 46.4 4 32 4Zm0 15.5a8.2 8.2 0 0 0-4.6 15L25.6 47h12.8l-1.8-12.5a8.2 8.2 0 0 0-4.6-15Z"/><path fill="#07080c" fill-opacity=".38" d="M32 4C21 4 13.4 11 10.6 21.4 16.8 13.8 24 10.6 32 19.5 40 10.6 47.2 13.8 53.4 21.4 50.6 11 43 4 32 4Z"/></svg>`;

function addressesFor(chainId: number): Record<string, string> {
  const fromDeploy = D.deployments[String(chainId)]?.addresses ?? {};
  const out: Record<string, string> = { ...fromDeploy };
  if (D.hashes.chainId === chainId) for (const c of D.hashes.contracts) if (c.address && !out[c.name]) out[c.name] = c.address;
  return out;
}

function render() {
  document.title = `${brand.name} offline verifier`;
  $("#app").innerHTML = `
  <main>
    <header>${MARK}<span class="name">${esc(brand.name)}</span><span class="tag">Offline verifier</span></header>
    <h1>Check the verifier yourself.</h1>
    <p class="lede">This file holds ${D.vectors.length} test vectors, the published build hashes and the deployed addresses. It talks only to the RPC URL you type below. Nothing is loaded from anywhere else, and nothing is stored.</p>

    <section class="card" aria-labelledby="setup">
      <div class="eyebrow" id="setup">Setup</div>
      <div class="row">
        <div>
          <label for="net">Network</label>
          <select id="net">
            ${NETWORKS.map((n) => `<option value="${n.id}">${esc(n.label)} (${n.id})</option>`).join("")}
            <option value="custom">Other chain (read the chain id from the RPC)</option>
          </select>
        </div>
        <div>
          <label for="rpc">RPC URL</label>
          <input id="rpc" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://…" />
          <div class="chips" id="rpcChips"></div>
        </div>
      </div>
      <label for="verifier">WOTS verifier address</label>
      <input id="verifier" class="mono" autocomplete="off" spellcheck="false" placeholder="0x…" />
      <p class="muted" id="addrNote"></p>
      <div class="actions">
        <button class="btn" id="run" type="button">Run the checks</button>
        <span class="muted" id="state" role="status" aria-live="polite"></span>
      </div>
    </section>

    <section class="card" aria-labelledby="vec">
      <div class="eyebrow" id="vec">A · Test vectors via eth_call</div>
      <div class="summary"><span class="big" id="score">–/${D.vectors.length}</span><span class="muted" id="blk">Not run yet.</span></div>
      <div class="grid" id="grid"></div>
    </section>

    <section class="card" aria-labelledby="code">
      <div class="eyebrow" id="code">B · Deployed code against published build hashes</div>
      <p class="muted" id="codeNote"></p>
      <div class="tw"><table><thead><tr><th>Contract</th><th>Address</th><th>keccak256 (immutables masked)</th><th>Result</th></tr></thead><tbody id="codes"></tbody></table></div>
    </section>

    <section class="card" aria-labelledby="worth">
      <div class="eyebrow" id="worth">What this is worth</div>
      <ul class="notes">
        <li>A full ${D.vectors.length}/${D.vectors.length} means the verifier at that address accepts the valid signatures and rejects the corrupted ones, at that block.</li>
        <li>A code-hash match means the deployed bytecode equals what the published source compiles to. It does not mean the source is correct.</li>
        <li>The vault's verifier address is immutable. The router's admin can point schemes elsewhere; check the router separately.</li>
        <li>Your RPC answers every question here. Use one you trust, or your own node.</li>
      </ul>
    </section>
    <footer>${esc(D.notice)}</footer>
  </main>`;
}

let running = false;

function setupForm() {
  const net = $<HTMLSelectElement>("#net");
  const rpc = $<HTMLInputElement>("#rpc");
  const verifier = $<HTMLInputElement>("#verifier");
  const chips = $("#rpcChips");
  const sync = () => {
    const n = NETWORKS.find((x) => String(x.id) === net.value);
    chips.innerHTML = n ? `<button class="chip" type="button" data-rpc="${esc(n.rpc)}">Use public RPC: ${esc(n.rpc)}</button>` : "";
    const a = n ? addressesFor(n.id) : {};
    verifier.value = a.WotsVerifier ?? "";
    $("#addrNote").textContent = n
      ? a.WotsVerifier
        ? `Address from the deployment record bundled in this file.`
        : `No deployment record for this network was bundled in this file. Paste the verifier address from /contracts.`
      : `Paste the verifier address for the chain your RPC serves.`;
  };
  net.addEventListener("change", sync);
  chips.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button[data-rpc]") as HTMLButtonElement | null;
    if (b) rpc.value = b.dataset.rpc ?? "";
  });
  $("#run").addEventListener("click", () => void run());
  sync();
  paintGrid(D.vectors.map(() => "idle"));
}

type St = "idle" | "pending" | "match" | "mismatch" | "unavailable";
function paintGrid(st: St[], got: (boolean | undefined)[] = []) {
  $("#grid").innerHTML = D.vectors
    .map((v, i) => {
      const s = st[i];
      const label = s === "match" ? "match" : s === "mismatch" ? `mismatch (got ${got[i]})` : s === "unavailable" ? "no answer" : s === "pending" ? "…" : "";
      return `<div class="vec ${s}"><div><span class="n">#${v.no}</span> expects <b>${v.expected}</b></div><div class="n">${esc(v.corruption)}</div><div class="s">${label}</div></div>`;
    })
    .join("");
}

let rid = 0;
async function rpcCall(url: string, method: string, params: unknown[]): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rid, method, params }),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message ?? "error"}`);
  return j.result as string;
}

async function pool<T>(items: T[], n: number, fn: (t: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

async function run() {
  if (running) return;
  const url = $<HTMLInputElement>("#rpc").value.trim();
  const verifier = $<HTMLInputElement>("#verifier").value.trim();
  const state = $("#state");
  if (!/^https?:\/\//.test(url)) { state.innerHTML = `<span class="err">Type an http(s) RPC URL first.</span>`; return; }
  if (!isAddr(verifier)) { state.innerHTML = `<span class="err">The verifier address must be 0x followed by 40 hex characters.</span>`; return; }
  running = true;
  const btn = $<HTMLButtonElement>("#run");
  btn.disabled = true;
  state.textContent = "Reading the chain…";
  const st: St[] = D.vectors.map(() => "pending");
  const got: (boolean | undefined)[] = [];
  paintGrid(st);
  try {
    const chainId = parseInt(await rpcCall(url, "eth_chainId", []), 16);
    const net = $<HTMLSelectElement>("#net").value;
    if (net !== "custom" && Number(net) !== chainId) throw new Error(`This RPC serves chain ${chainId}, not ${net}.`);
    const block = await rpcCall(url, "eth_blockNumber", []);
    $("#blk").textContent = `Chain ${chainId}, pinned to block ${parseInt(block, 16).toLocaleString("en-US")}.`;
    let matched = 0;
    await pool(D.vectors, 2, async (v, i) => {
      try {
        const ret = await rpcCall(url, "eth_call", [{ to: verifier, data: encodeVerify(v.digest, v.root, v.leaf, v.sig) }, block]);
        got[i] = decodeBool(ret);
        st[i] = got[i] === v.expected ? "match" : "mismatch";
        if (st[i] === "match") matched++;
      } catch {
        st[i] = "unavailable";
      }
      paintGrid(st, got);
      $("#score").textContent = `${matched}/${D.vectors.length}`;
    });
    const score = $("#score");
    score.className = `big ${matched === D.vectors.length ? "ok" : "bad"}`;

    const addrs = net === "custom" ? {} : addressesFor(chainId);
    addrs.WotsVerifier = verifier;
    const published = D.hashes.chainId === chainId ? D.hashes.contracts : [];
    $("#codeNote").textContent = published.length
      ? `Build hashes published for chain ${chainId} at block ${D.hashes.blockNumber ?? "?"}${D.hashes.gitCommit ? `, commit ${D.hashes.gitCommit.slice(0, 10)}` : ""}.`
      : `No build hashes for chain ${chainId} are bundled in this file, so hashes are shown without a comparison.`;
    const rows: string[] = [];
    for (const name of NAMES) {
      const a = addrs[name];
      if (!a || !isAddr(a)) { rows.push(`<tr><td>${name}</td><td class="muted">unknown</td><td class="muted">–</td><td><span class="pill na">not checked</span></td></tr>`); continue; }
      try {
        const code = await rpcCall(url, "eth_getCode", [a, block]);
        const pub = published.find((p) => p.name === name);
        if (code === "0x") { rows.push(`<tr><td>${name}</td><td class="mono">${a}</td><td class="muted">no code</td><td><span class="pill bad">no code</span></td></tr>`); continue; }
        const h = maskedCodeHash(code, pub?.immutables ?? []);
        const res = pub ? (pub.codeHash.toLowerCase() === h ? `<span class="pill ok">match</span>` : `<span class="pill bad">mismatch</span>`) : `<span class="pill na">no published hash</span>`;
        rows.push(`<tr><td>${name}</td><td class="mono">${a}</td><td class="mono">${h}</td><td>${res}</td></tr>`);
      } catch {
        rows.push(`<tr><td>${name}</td><td class="mono">${a}</td><td class="muted">RPC did not answer</td><td><span class="pill na">unavailable</span></td></tr>`);
      }
    }
    $("#codes").innerHTML = rows.join("");
    state.textContent = matched === D.vectors.length ? "Done. Every vector matched." : "Done. Some vectors did not match; see the grid.";
  } catch (e) {
    state.innerHTML = `<span class="err">${esc((e as Error).message || "The RPC did not answer.")}</span>`;
    paintGrid(D.vectors.map(() => "idle"));
  } finally {
    running = false;
    btn.disabled = false;
  }
}

render();
setupForm();
