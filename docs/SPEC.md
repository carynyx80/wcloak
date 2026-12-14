# Qcloak — post-quantum vault on Robinhood Chain. Full build prompt (v2)

> Product name: **Qcloak**. Suggested ticker: **$QCLOAK**. Every user-visible string, color, logo path, domain, link and the ticker live in `src/config/brand.ts` (plus `src/config/copy.ts` for long copy). Nothing else in the codebase hard-codes the name.
>
> Tagline (placeholder, editable in brand.ts): **"Pull a cloak over your keys."**

---

## 0. Read this first — rules for the builder (Claude Code)

1. **This prompt is the spec.** Where it gives exact bytes, names, numbers or orders, implement exactly that. Where something is marked **[VERIFY]**, check it against the live chain or the official docs at build time, write what you found in `docs/verification-log.md` (command, output, date), and only then use it. Never guess a [VERIFY] value.
2. **No stubs, no mocks, no placeholders in production paths.** Every button does the real thing against the real chain. Mocks are allowed **only** inside test files and inside an e2e-only wallet connector that is compiled out of production builds (a CI check fails the build if `E2E_WALLET` code appears in the production bundle). No `TODO`, `FIXME`, `mock`, `dummy`, `lorem` or hard-coded fake data in `apps/*/src` (CI grep).
3. **Never fabricate.** No invented TVL, user counts, gas numbers, audit claims, partner logos or quotes. A number on screen must be (a) read live from the chain, (b) a config entry with `sourceUrl` + `asOf`, or (c) a measurement written by a test run into `docs/measurements.json`. The build fails if a config figure lacks a source.
4. **Original work.** Qcloak mirrors the *mechanics and information architecture* of an existing WOTS+ vault product, but all copy, visuals, illustrations, logo and code are written fresh. Do not copy any other product's text, assets, or color values, and never name or imitate another product in the UI, code or docs.
5. **Honesty in the UI.** Show an "Unaudited" badge on every vault screen until `brand.audit.reportUrl` is set. Never use "unhackable", "military-grade", "guaranteed", or any profit language (CI grep).
6. **Secrets only in env vars.** Commit `.env.example` files with names only. Add a secret scanner (gitleaks) to CI.
7. **Do not post, DM or message anyone** on any platform as part of this build.
8. **Done means done.** You may only declare the project complete when every box in section 20 (Definition of Done) is ticked with evidence (test output, screenshot path, or log line). If a box cannot be ticked, say which one and why; do not paper over it.

---

## 1. What Qcloak is

Qcloak is a **non-custodial vault on Robinhood Chain that a quantum computer can't open with your wallet key alone.**

Every EVM wallet signs with secp256k1 (ECDSA). Once an address has sent a transaction, its public key is recoverable from the signature, and Shor's algorithm on a large enough quantum computer derives the private key from the public key. Hash-based signatures don't have that weakness: their only assumption is the hash function.

So Qcloak puts a second lock on your coins:

- **Fast withdrawal = your wallet + a one-time WOTS+ signature.** The wallet sends the transaction (so `msg.sender` is you). Inside it is a 2,500-byte Winternitz one-time signature (WOTS+ over keccak256) made on your device, over the exact token, recipient and amount. Either one alone moves nothing.
- **1,024 one-time keys per root.** Your device generates a Merkle tree of 1,024 WOTS+ keys; the chain stores only its 32-byte root. Each key signs once. The vault records every key it has accepted and refuses it forever, for any action.
- **14-day wallet-only exit.** If you lose your key file, your wallet alone can request an exit. It unlocks after 14 days and can be executed for 7 more. During the wait, whoever holds the one-time key can cancel it. So a stolen (or quantum-broken) wallet key gets one slow, visible, cancellable move.
- **Rotation.** One transaction replaces your root: wallet + a signature from the old tree + a signature from the new tree.
- **No admin over your funds.** No proxy, no delegatecall, no selfdestruct, no pause, no freeze. The deployer can only sweep tokens that sit in the vault **above** the sum of all user balances (things sent there by mistake).
- **Verify it yourself.** /proof runs known-answer test vectors against the live verifier from your browser; /contracts shows code hashes and exactly what any admin can and can't change; /offline is one HTML file that runs the same checks with no Qcloak server involved.

Robinhood-native: Qcloak treats **WETH, USDG and Robinhood Stock Tokens** as first-class assets (with the Stock Token `uiMultiplier()` for display), on top of native ETH.

### 1.1 Feature parity list (what must exist)

| Area | Must exist |
|---|---|
| Contracts | Vault, WOTS+ verifier, verifier router (scheme ids), ECDSA verifier, key directory. All immutable code. |
| App | Create key in browser · backup code · set root · deposit · fast withdraw · rotate · request exit · cancel exit (own wallet, relay, or copy-as-raw-tx) · execute exit · "signed, not confirmed" resend tray · key usage meter (n / 1024) |
| Scan | Paste a Bitcoin or EVM address → exposure verdict with reasons (public key exposed? reuse? Taproot? time at risk) → fix list |
| Proof | Live reads (router admin, scheme 1, scheme 2, vault's immutable verifier) · 28 test vectors via `eth_call` · live gas estimate · code-hash check against `build-hashes.json` · "Run again" |
| Contracts page | Addresses + explorer links · published code hashes · "who can change what" table · live status reads |
| Offline | One self-contained HTML file that runs the proof checks against an RPC the user types in |
| Docs | Threat model · WOTS+ and single-use keys · The vault contract · Withdrawals and exits · Q-Day · Verify it yourself — each page cites contract file:line and ends with "What this does not protect against" |
| Guides | Open a vault · Scan an address · Withdraw to a fresh address · "Lockdown" (explains there is none, and what to do instead) · Verify the build |
| Answers | 10–12 short FAQs, 2–4 sentences each, each linking the deeper page |
| Status | Indexer lag, RPC health, relay float, last ten vault events |
| Landing | Cinematic intro → scroll story with interactive (honestly labelled) simulations explaining qubits, Shor and hash locks → the lock → Q-Day distance meter → three-screen summary (Scan · Vault · Q-Day) → CTA |

### 1.2 Deliberately NOT built
- No fake "real quantum hardware" or "pip install" section. Simulations are labelled as simulations.
- No Q-Day betting pool or prediction market.
- No protocol fee inside the vault (keeps the "owner can only sweep surplus" guarantee simple). The $QCLOAK token lives outside the vault (section 15).
- No caps, pause or lockdown switch in the vault (any such switch is an admin power over user funds).

### 1.3 Safety improvements Qcloak adds (small, keep them)
1. Full WOTS+ tweakable hashing with a 32-byte address structure (section 5), so no two hash calls anywhere share an input domain.
2. A root can be registered by **one account ever** (`rootOwner`), and retired roots can never be re-registered.
3. Rotation clears any pending exit (the rotator just proved key possession twice).
4. Deposits require the account to have a root (funds never sit unprotected).
5. Off-device signing ledger + "retire highest-used + 16 after restore" rule (section 5.9).
6. Optional final phase: **Exit Watch** alerts (section 19, phase 14).

---

## 2. Robinhood Chain facts ([VERIFY] each at build time against docs.robinhood.com/chain)

Values read from the official Robinhood Chain docs ("Connecting to Robinhood Chain", "Add network to your wallet", "Robinhood Chain Token Contracts", "Stock Tokens", "Building with Stock Tokens") on 2026-12-14. A live `eth_chainId` call to the public mainnet RPC returned `0x1237` (= 4663).

| Item | Mainnet | Testnet |
|---|---|---|
| Chain id | 4663 | 46630 |
| Gas token | ETH | ETH |
| Public RPC (rate-limited, not for production) | https://rpc.mainnet.chain.robinhood.com | https://rpc.testnet.chain.robinhood.com |
| Alchemy RPC (recommended) | https://robinhood-mainnet.g.alchemy.com/v2/{API_KEY} | https://robinhood-testnet.g.alchemy.com/v2/{API_KEY} |
| Websocket | wss://robinhood-mainnet.g.alchemy.com/v2/{API_KEY} | wss://robinhood-testnet.g.alchemy.com/v2/{API_KEY} |
| Explorer | https://robinhoodchain.blockscout.com | https://explorer.testnet.chain.robinhood.com |
| WETH | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` | [VERIFY] |
| USDG | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | [VERIFY] |
| Stack | Arbitrum L2 (Orbit/Nitro), Ethereum blobs for DA | same |

Stock Tokens (per official docs): standard ERC-20, 18 decimals, one contract per ticker, issued by Robinhood Assets (Jersey) Limited; each has a Chainlink price feed; corporate actions use an ERC-8056 `uiMultiplier()` (raw balance unchanged; display = raw × multiplier). The **only** valid allowlist source is the official Token Contracts page; a token with the same ticker at another address is not a Robinhood Stock Token.

### 2.1 Open items — verify at build time, never guess
| # | Item | How to verify | If it fails |
|---|---|---|---|
| V1 | Chain ids, RPC URLs, explorer URLs still as above | Fetch the docs pages; `cast chain-id --rpc-url …` on both | Update `chains.ts` |
| V2 | WETH/USDG addresses (mainnet) and testnet equivalents | Docs page + `cast code` non-empty + `symbol()`/`decimals()` | Update `tokens.ts`; omit testnet tokens if none |
| V3 | EVM version (PUSH0 / Shanghai; Cancun opcodes) | Deploy a probe contract on 46630 compiled with `evm_version=shanghai`, then one with `cancun` using `MCOPY` | Use the newest that works; default `shanghai` |
| V4 | Blockscout verification via Foundry | `forge verify-contract --verifier blockscout --verifier-url <explorer>/api/` on the testnet probe | Fall back to manual verification; document |
| V5 | Stock Token list + addresses | Script `scripts/fetch-stock-tokens.ts` reads the official page / on-chain registry the page describes; checks `decimals()==18` | Ship ETH/WETH/USDG only, show Stock Tokens "coming soon" |
| V6 | Chainlink feed addresses per Stock Token | Official "Oracles & Price Feeds" docs page; `latestRoundData()` live | Show balances without USD |
| V7 | Stock Token transfer restrictions (blocklists, paused states, session limits) that could make a vault payout revert | Fork test deposit + withdraw for ≥ 2 tickers | Show a per-token warning; never hide a revert |
| V8 | Public RPC limits for /proof (heavy `eth_call`s) | Run the 28 vectors against the public RPC | Run vectors 2 at a time; mark refused rows "unavailable", never "passed" |
| V9 | Bitcoin data API for /scan (mempool.space REST: `/api/address/:a`, `/api/address/:a/txs`) incl. CORS | `curl` + browser fetch from preview deploy | Proxy through the Qcloak API |
| V10 | Q-Day figures (qubits needed vs largest machine) | Primary papers/announcements | Show only the entries that have a primary source |
| V11 | Safe multisig availability on 4663 (for the deployer/owner and router admin) | Safe docs / deployed singleton addresses | Use a plain 2-of-3 multisig contract audited elsewhere, or an EOA hardware wallet — documented |
| V12 | Gas for `verify`, `withdraw`, `rotateRoot`, `cancelExit` including Arbitrum's L1 data component | `eth_estimateGas` on testnet + fork | Publish only measured numbers |

---

## 3. Architecture

~~~
qcloak/
  apps/
    web/          Next.js 15 (App Router) + TypeScript + Tailwind v4 + motion  -> Vercel
    api/          Fastify + TypeScript (status, scan proxy, relay intake)      -> Railway "api"
    indexer/      viem log indexer -> Postgres                                 -> Railway "indexer"
    relay/        submits cancelExit only                                      -> Railway "relay"
  packages/
    contracts/    Foundry, Solidity 0.8.26
    wots/         TypeScript WOTS+ library (the single shared spec in code)
    wots-ref/     Python 3.12 independent reference + KAT generator
    config/       brand.ts, copy.ts, chains.ts, tokens.ts, sources.ts
    abi/          ABIs exported from forge artifacts (generated, never hand-written)
    offline/      single-file verifier (Vite + vite-plugin-singlefile)
  kat/            known-answer test vectors (JSON), generated, checked in
  docs/           verification-log.md, measurements.json, build-hashes.json, threat-model.md
~~~

- pnpm workspaces + Turborepo, Node 22 LTS, TypeScript `strict`, ESLint, Prettier.
- Chain: **viem** everywhere; **wagmi v2** + **RainbowKit** (injected, WalletConnect, Coinbase Wallet; Robinhood Wallet if it exposes EIP-1193/WalletConnect [VERIFY]). Chains from `chains.ts` via `defineChain`.
- Hashing in TS: `@noble/hashes/sha3` `keccak_256` (audited, pure JS). Python: `pycryptodome` `keccak.new(digest_bits=256)` (Keccak-256, **not** SHA3-256 — test this explicitly: keccak256("") = `0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470`).
- Postgres (Railway) via Drizzle. The chain is the source of truth; the DB can be rebuilt from logs.
- `src/config/brand.ts` lives at `packages/config/src/brand.ts` and is re-exported as `@qcloak/config`; `apps/web/src/config/brand.ts` re-exports it so the conventional path exists.

---

## 4. Encoding conventions (apply everywhere)

- All integers inside hashed byte strings are **big-endian, fixed width**. `u32` = 4 bytes, `u256` = 32 bytes. Addresses inside packed strings are the raw **20 bytes**.
- `‖` means byte concatenation (Solidity `abi.encodePacked` / TS `concatBytes` / Python `b"".join`).
- `H(x)` = Keccak-256 (Ethereum's keccak256, original Keccak padding, not FIPS SHA3-256).
- ASCII tags are UTF-8 bytes with **no** length prefix and **no** terminator.
- Hex in JSON is lowercase, `0x`-prefixed, full width (32-byte values = 64 hex chars).
- These crypto constants are **frozen** at `qcloak/v1` and are not part of brand.ts (a rebrand must not change key derivation).

## 5. WOTS+ specification (the single shared spec)

This section is implemented identically in three places: `packages/contracts/src/WotsVerifier.sol` (verify only), `packages/wots/src/*.ts` (keygen, sign, verify), `packages/wots-ref/wots_ref.py` (keygen, sign, verify, KAT generator). Section 10 explains how they are forced to agree.

### 5.1 Parameters
| Symbol | Value | Meaning |
|---|---|---|
| n | 32 | hash output bytes |
| w | 16 | Winternitz parameter (each digit 4 bits, values 0..15) |
| len1 | 64 | message digits (32 bytes × 2 nibbles) |
| len2 | 3 | checksum digits |
| len | 67 | total chains |
| STEPS | 15 | w − 1 hash steps from secret to chain end |
| H_TREE | 10 | Merkle height |
| LEAVES | 1024 | 2^10 one-time keys per root |
| SIG_BYTES | 2500 | 4 + 32 + 67×32 + 10×32 |

### 5.2 Address structure ADRS (32 bytes)
| Bytes | Field | Type |
|---|---|---|
| 0..4 | type | u32 |
| 4..8 | leaf | u32 |
| 8..12 | chain | u32 |
| 12..16 | step | u32 |
| 16..20 | height | u32 |
| 20..24 | index | u32 |
| 24..32 | zero | 8 bytes of 0x00 |

As a uint256 (identical in all languages): `ADRS = (type << 224) | (leaf << 192) | (chain << 160) | (step << 128) | (height << 96) | (index << 64)`. Unused fields are 0.

| type | Name | Fields used |
|---|---|---|
| 0 | CHAIN | leaf, chain, step |
| 1 | LEAF_PK | leaf |
| 2 | TREE_NODE | height, index |
| 3 | ROOT | none |
| 4 | SECRET | leaf, chain |

### 5.3 Seeds
- **Master secret** `M` (32 bytes) = the 256-bit entropy of a 24-word BIP-39 English mnemonic (the entropy itself; **not** the BIP-39 PBKDF2 seed). Generated with `crypto.getRandomValues`. Never leaves the device unencrypted.
- `ctx = u256(chainId) ‖ vault(20 bytes) ‖ u32(epoch)` — 56 bytes. `epoch` starts at 0 and increases by 1 on every rotation.
- `skSeed = H("qcloak/v1/sk-seed" ‖ M ‖ ctx)`
- `pubSeed = H("qcloak/v1/pub-seed" ‖ M ‖ ctx)`
- Same mnemonic ⇒ unrelated trees per chain, per vault, per epoch.

### 5.4 Hash functions
- Secret chain start: `sk(leaf, c) = H(skSeed ‖ ADRS(type=4, leaf, chain=c))` — 64-byte input.
- Chain step: `F(leaf, c, s, x) = H(pubSeed ‖ ADRS(type=0, leaf, chain=c, step=s) ‖ x)` — 96-byte input, for s in 0..14.
- `chain(x, leaf, c, from, count)`: for `s = from … from+count−1`: `x = F(leaf, c, s, x)`; return x.
- Chain end: `end(leaf, c) = chain(sk(leaf,c), leaf, c, 0, 15)`.
- Leaf public key: `pkLeaf(leaf) = H(pubSeed ‖ ADRS(type=1, leaf) ‖ end(leaf,0) ‖ … ‖ end(leaf,66))` — 2,208-byte input.
- Tree node at height `h` (1..10), index `i`: `node(h,i) = H(pubSeed ‖ ADRS(type=2, height=h, index=i) ‖ node(h−1, 2i) ‖ node(h−1, 2i+1))` — 128-byte input. `node(0, i) = pkLeaf(i)`.
- `merkleRoot = node(10, 0)`.
- **Account root** (what the vault stores): `root = H(pubSeed ‖ ADRS(type=3) ‖ merkleRoot)` — 96-byte input. Committing pubSeed into the root is what lets the signature carry pubSeed safely.

### 5.5 Base-16 digits and checksum
Given a 32-byte digest `m`:
1. For `j = 0..31`: `d[2j] = m[j] >> 4`, `d[2j+1] = m[j] & 0x0f` (high nibble first).
2. `C = Σ_{i=0..63} (15 − d[i])` (range 0..960).
3. `d[64] = (C >> 8) & 0xf`, `d[65] = (C >> 4) & 0xf`, `d[66] = C & 0xf`.

Mandatory sanity vectors (unit tests in all three languages):
- `m = 0x00…00` → d[0..63] = 0, C = 960 = 0x3C0 → d[64..66] = 3, 12, 0.
- `m = 0xff…ff` → d[0..63] = 15, C = 0 → d[64..66] = 0, 0, 0.
- `m = 0x0123…ef` repeated (bytes 0x01,0x23,0x45,0x67,0x89,0xab,0xcd,0xef ×4) → digits 0,1,2,…,15 repeating; C = 4 × (15+14+…+0) = 480 = 0x1E0 → 1, 14, 0.

### 5.6 Signing (leaf ℓ, digest m)
1. Compute digits `d[0..66]`.
2. For each chain `c`: `σ_c = chain(sk(ℓ,c), ℓ, c, 0, d[c])` (the value after d[c] steps; d[c] = 0 means the secret itself).
3. Auth path: for `h = 0..9`: `auth[h] = node(h, (ℓ >> h) ^ 1)` (sibling at each level).
4. Signature bytes:

| Offset | Length | Field |
|---|---|---|
| 0 | 4 | ℓ as u32 big-endian |
| 4 | 32 | pubSeed |
| 36 | 2144 | σ_0 … σ_66 (32 bytes each) |
| 2180 | 320 | auth[0] … auth[9] (32 bytes each) |

### 5.7 Verification (`verify(m, root, ℓ, sig) → bool`)
1. Return false if `sig.length != 2500`, if `ℓ >= 1024`, or if `u32(sig[0..4]) != ℓ`.
2. Read pubSeed; compute digits of `m`.
3. For each chain `c`: `e_c = chain(σ_c, ℓ, c, d[c], 15 − d[c])`.
4. `x = H(pubSeed ‖ ADRS(1, leaf=ℓ) ‖ e_0 ‖ … ‖ e_66)`.
5. `idx = ℓ`; for `h = 0..9`: if `idx & 1 == 0`: `x = H(pubSeed ‖ ADRS(2, height=h+1, index=idx>>1) ‖ x ‖ auth[h])` else `x = H(pubSeed ‖ ADRS(2, height=h+1, index=idx>>1) ‖ auth[h] ‖ x)`; `idx >>= 1`.
6. Return `H(pubSeed ‖ ADRS(3) ‖ x) == root`.
Never revert inside `verify` (malformed input → false); the vault turns false into `BadSignature()`.

### 5.8 Why one-time (put in /docs/signature in Qcloak's own words)
Revealing step d of a chain lets anyone compute steps d+1…15. One signature is safe because raising any message digit lowers the checksum, which would require an earlier, unrevealed step. Two signatures of different digests under one leaf reveal each chain at the minimum of the two digits, enough to forge digests the attacker can grind for (the recipient is attacker-chosen). Hence: **a leaf must never sign two different digests — on chain or off.**

### 5.9 Signer discipline (client side, mandatory)
- **Ledger:** IndexedDB store `ledger(rootHex, leaf) → digestHex, signedAt, txHash?`. `signLeaf(leaf, m)`: if an entry exists with a *different* digest → throw `LeafAlreadySignedError`; same digest → return the identical signature; no entry → write the entry **before** returning the signature.
- **Leaf picking:** next leaf = lowest leaf that is unused on chain **and** absent from the ledger.
- **Broadcast-then-failed:** a signature that left the device but never landed stays in the "Signed, not confirmed" tray; the only allowed action is resend the exact same transaction.
- **Restore rule:** after restoring from the mnemonic on a device with no ledger, mark every leaf `≤ highestUsedOnChain + 16` as retired in the local ledger and prompt the user to rotate.
- **Epoch discovery on restore:** derive roots for epoch 0..255 until one equals `rootOf(account)` on chain; if none matches, explain that this mnemonic doesn't control this account's current root.
- **Tree building** runs in a Web Worker: 1,024 × 67 × 15 = 1,029,120 chain hashes + 1,024 secret derivations + 1,024 leaf compressions + 1,023 nodes. Show real progress; persist the 2,047 tree nodes (leaves + internal) encrypted in IndexedDB so signing needs only one leaf's chains.
- **At rest:** encrypt M with AES-256-GCM; key = scrypt(password, salt 16 bytes, N=2^17, r=8, p=1) via `@noble/hashes/scrypt` (no bare PBKDF2). Backup file = JSON `{v:1, kdf:"scrypt", N, r, p, salt, iv, ct, account, chainId, vault}`.

## 6. Message digests (vault actions)

Tags: `WITHDRAW_TAG = keccak256("qcloak/v1/withdraw")`, `ROTATE_TAG = keccak256("qcloak/v1/rotate")`, `CANCEL_TAG = keccak256("qcloak/v1/cancel")`.

~~~
withdrawDigest = keccak256(abi.encode(WITHDRAW_TAG, block.chainid, address(vault), account, root, token, to, amount, uint256(leaf)))
rotateDigest   = keccak256(abi.encode(ROTATE_TAG,   block.chainid, address(vault), account, oldRoot, newRoot))
cancelDigest   = keccak256(abi.encode(CANCEL_TAG,   block.chainid, address(vault), account, root, uint256(exitNonce)))
~~~
(`abi.encode` = 32-byte padded words. Native ETH token = `address(0)`.) TS uses viem `encodeAbiParameters` with the identical type list; Python uses `eth_abi.encode`. The vault exposes these as public view functions and the KATs include them.

## 7. Contracts (Foundry, Solidity 0.8.26, optimizer 10,000 runs, `via_ir = false` unless gas measurements justify it, `evm_version` per V3)

Global rules: no proxy, no `delegatecall`, no `selfdestruct`, no `tx.origin`, no upgradeability, no pause. OpenZeppelin Contracts v5 pinned (`SafeERC20`, `ReentrancyGuard`, `IERC20`). CI greps the sources and the deployed bytecode for the DELEGATECALL (0xf4) and SELFDESTRUCT (0xff) opcodes (opcode-aware disassembly, not a naive byte search).

### 7.1 `IWotsVerifier` / `WotsVerifier`
~~~solidity
interface IWotsVerifier {
    /// Returns true iff sig is a valid WOTS+ signature of digest under root at leaf. Never reverts on bad input.
    function verify(bytes32 digest, bytes32 root, uint32 leaf, bytes calldata sig) external view returns (bool);
    function SIG_BYTES() external pure returns (uint256); // 2500
    function LEAVES() external pure returns (uint256);    // 1024
}
~~~
Implementation notes: a single 96-byte scratch region `[pubSeed | ADRS | x]` reused for every chain step (write ADRS word and x, `keccak256(ptr, 96)`); a 2,208-byte buffer for the leaf compression; Yul inner loops; no dynamic allocation inside loops. Also implements `IKeyedVerifier` (7.4) with `key = abi.encode(bytes32 root, uint32 leaf)`.

### 7.2 `QcloakVault`
~~~solidity
contract QcloakVault is ReentrancyGuard {
    // constants
    address public constant NATIVE = address(0);
    uint64  public constant EXIT_DELAY  = 14 days;
    uint64  public constant EXIT_WINDOW = 7 days;
    uint32  public constant LEAVES = 1024;
    uint256 public constant MAX_TOKENS_PER_ACCOUNT = 32;
    bytes32 public constant WITHDRAW_TAG = keccak256("qcloak/v1/withdraw");
    bytes32 public constant ROTATE_TAG   = keccak256("qcloak/v1/rotate");
    bytes32 public constant CANCEL_TAG   = keccak256("qcloak/v1/cancel");

    // immutables
    IWotsVerifier public immutable verifier;   // never read from the router
    address       public immutable owner;      // may only call sweepSurplus

    struct Exit { address to; uint64 nonce; uint64 unlockAt; uint64 expiresAt; } // pending iff unlockAt != 0

    mapping(address => bytes32) public rootOf;              // account => current root (0 = none)
    mapping(bytes32 => address) public rootOwner;           // root => the one account that ever registered it
    mapping(bytes32 => bool)    public rootRetired;         // retired roots can never be used again
    mapping(address => bool)    public closed;              // set by executeExit; closed accounts can't set a root or deposit
    mapping(bytes32 => uint256[4]) internal _used;          // 1024-bit used-leaf bitmap per root
    mapping(address => mapping(address => uint256)) public balanceOf; // account => token => amount
    mapping(address => address[]) internal _tokensOf;       // tokens with non-zero balance (≤ 32)
    mapping(address => mapping(address => uint256)) internal _tokenSlot; // index+1 in _tokensOf
    mapping(address => uint256) public totalHeld;           // token => sum of all balances
    mapping(address => Exit)    public pendingExit;
    mapping(address => uint64)  public exitNonce;           // last issued nonce per account
}
~~~

**Events**
~~~solidity
event RootSet(address indexed account, bytes32 indexed root);
event RootRotated(address indexed account, bytes32 indexed oldRoot, bytes32 indexed newRoot);
event RootRetired(address indexed account, bytes32 indexed root);
event KeyUsed(bytes32 indexed root, uint32 leaf, uint8 action); // 1 withdraw, 2 rotate-old, 3 rotate-new, 4 cancel
event Deposited(address indexed account, address indexed token, uint256 amount);
event Withdrawn(address indexed account, address indexed token, address to, uint256 amount, uint32 leaf);
event ExitRequested(address indexed account, uint64 indexed nonce, address to, uint64 unlockAt, uint64 expiresAt);
event ExitCancelled(address indexed account, uint64 indexed nonce, uint32 leaf, bool wasPending);
event ExitExecuted(address indexed account, uint64 indexed nonce, address to);
event ExitTransfer(address indexed account, address indexed token, address to, uint256 amount, bool ok);
event ClosedClaim(address indexed account, address indexed token, address to, uint256 amount);
event SurplusSwept(address indexed token, address to, uint256 amount);
~~~

**Errors**
`ZeroRoot()`, `RootAlreadySet()`, `RootUnavailable(bytes32 root)`, `NoRoot()`, `AccountClosed()`, `AccountNotClosed()`, `LeafOutOfRange(uint32 leaf)`, `KeyAlreadyUsed(bytes32 root, uint32 leaf)`, `BadSignature()`, `ZeroAmount()`, `ZeroAddress()`, `InsufficientBalance(uint256 have, uint256 want)`, `NothingReceived()`, `TooManyTokens()`, `NoPendingExit()`, `ExitLocked(uint64 unlockAt)`, `ExitExpired(uint64 expiresAt)`, `NativeTransferFailed()`, `NotOwner()`, `NoSurplus()`.

**Functions (exact behaviour)**

| Function | Caller | Checks (in order) | Effects |
|---|---|---|---|
| `setRoot(bytes32 r)` | account | r≠0; !closed; rootOf==0; rootOwner[r]==0 and !rootRetired[r] | rootOf=r; rootOwner[r]=account; `RootSet` |
| `rotateRoot(bytes32 newRoot, uint32 oldLeaf, bytes oldSig, uint32 newLeaf, bytes newSig)` | account | rootOf≠0; newRoot≠0; rootOwner[newRoot]==0 and !retired; d=rotateDigest(old,new); _consume(old, oldLeaf, d, oldSig, 2); _consume(newRoot, newLeaf, d, newSig, 3) | rootRetired[old]=true; rootOf=newRoot; rootOwner[newRoot]=account; if pending exit: delete it and emit `ExitCancelled(nonce, oldLeaf, true)`; `RootRotated`, `RootRetired` |
| `deposit(address token, uint256 amount)` | account | token≠0; amount>0; rootOf≠0; !closed | pull with SafeERC20; credited = balanceAfter − balanceBefore; credited>0 else `NothingReceived`; add to token set (≤32 else `TooManyTokens`); balance, totalHeld; `Deposited` |
| `depositNative()` payable / `receive()` | account | msg.value>0; rootOf≠0; !closed | credit NATIVE; `Deposited` |
| `withdraw(address token, address to, uint256 amount, uint32 leaf, bytes sig)` | account | to≠0; amount>0; rootOf≠0; balance≥amount; d=withdrawDigest(...); _consume(root, leaf, d, sig, 1) | debit; totalHeld−=; remove from set if 0; transfer (SafeERC20 / call); `Withdrawn` |
| `requestExit(address to)` | account | to≠0; rootOf≠0; !closed | nonce = ++exitNonce; pendingExit = {to, nonce, now+14d, now+21d} (replaces any previous); `ExitRequested` |
| `cancelExit(address account, uint64 nonce, uint32 leaf, bytes sig)` | **anyone** | rootOf[account]≠0; d=cancelDigest(account, root, nonce); _consume(root, leaf, d, sig, 4) | wasPending = pending.unlockAt≠0 && pending.nonce==nonce; if so delete; `ExitCancelled(…, wasPending)` (leaf is burned either way) |
| `executeExit()` | account | pending.unlockAt≠0 else `NoPendingExit`; now ≥ unlockAt else `ExitLocked`; now < expiresAt else `ExitExpired` | delete pending; closed=true; retire root (`RootRetired`); rootOf=0; for each token in set: try transfer full balance to `to` (ERC-20 via low-level call that tolerates no-return tokens; native via call with all gas); on success debit and emit `ExitTransfer(ok=true)`, on failure keep the balance and emit `ExitTransfer(ok=false)`; `ExitExecuted` |
| `claimClosed(address token, address to)` | closed account | closed else `AccountNotClosed`; balance>0 | debit and transfer (reverts on failure, can be retried later); `ClosedClaim` |
| `sweepSurplus(address token, address to)` | owner | msg.sender==owner; surplus = actualBalance − totalHeld[token] > 0 | transfer surplus; `SurplusSwept` |

Internal `_consume(bytes32 root, uint32 leaf, bytes32 d, bytes calldata sig, uint8 action)`: `leaf < 1024` else `LeafOutOfRange`; if bit set → `KeyAlreadyUsed(root, leaf)`; set bit; `verifier.verify(d, root, leaf, sig)` else `BadSignature` (reverting undoes the bit); `KeyUsed(root, leaf, action)`.

Views: `isUsed(bytes32 root, uint32 leaf)`, `usedBitmap(bytes32 root, uint256 word)` (word 0..3), `usedCount(bytes32 root)` (popcount), `tokensOf(address)`, `withdrawDigest(account, token, to, amount, leaf)` (uses current rootOf[account]), `rotateDigest(account, oldRoot, newRoot)`, `cancelDigest(account, nonce)`, `exitState(address) returns (uint8 state, Exit memory e)` where state 0 NONE, 1 LOCKED, 2 OPEN, 3 EXPIRED.

Design notes the docs must explain:
- **Why exits are whole-account and close the account:** if an exit only moved one token and then let the wallet set a fresh root, a wallet-only attacker who got one exit through could register *their own* tree and drain everything else instantly. Closing the account after any executed exit removes that path. A legitimate user who lost their key file simply opens a new vault from a new address.
- **Why deposits are self-only (no depositFor):** stops anyone from filling an account's 32 token slots with junk tokens that could break exits.
- **Why `cancelExit` is open to anyone:** the one-time signature *is* the authorization, so a relay or any friend's wallet can submit it without the owner's gas or wallet.
- **Fee-on-transfer tokens** are credited what arrived. **Rebasing tokens** are unsupported (warned in UI). Stock Tokens keep a static raw balance; the multiplier is display-only, so raw accounting stays exact.
- **Exit spam:** each new request restarts the clock; each cancel spends one leaf. The guidance is to fast-withdraw to a new address rather than cancel forever.

### 7.3 Exit state machine
~~~
NONE --requestExit--> LOCKED (unlockAt = t+14d, expiresAt = t+21d)
LOCKED --requestExit--> LOCKED (new nonce, clock restarts)
LOCKED --cancelExit(nonce matches)--> NONE
LOCKED --rotateRoot--> NONE
LOCKED --time ≥ unlockAt--> OPEN
OPEN --executeExit--> CLOSED (account closed, root retired)
OPEN --cancelExit / rotateRoot--> NONE
OPEN --requestExit--> LOCKED (new nonce, clock restarts)
OPEN --time ≥ expiresAt--> EXPIRED (behaves as NONE; requestExit allowed)
any --cancelExit(stale nonce)--> unchanged, leaf burned
CLOSED: only claimClosed allowed
~~~
Unit-test every arrow and every non-arrow (forbidden transitions revert with the named error). Use `vm.warp` at exactly `unlockAt − 1`, `unlockAt`, `expiresAt − 1`, `expiresAt`.

### 7.4 `QcloakVerifierRouter`, `EcdsaVerifier`
~~~solidity
interface IKeyedVerifier { function verify(bytes32 digest, bytes calldata key, bytes calldata sig) external view returns (bool); }
contract QcloakVerifierRouter {
    address public admin; address public pendingAdmin;
    mapping(uint8 => address) public verifiers;        // 1 = ECDSA, 2 = WOTS+
    event VerifierSet(uint8 indexed scheme, address impl);
    event AdminTransferStarted(address indexed to);
    event AdminTransferred(address indexed from, address indexed to);
    function setVerifier(uint8 scheme, address impl) external;     // admin only; impl may be 0 to remove
    function transferAdmin(address to) external;                    // admin only; two-step
    function acceptAdmin() external;                                // pendingAdmin only
    function verify(uint8 scheme, bytes32 digest, bytes calldata key, bytes calldata sig) external view returns (bool); // false if unset
}
~~~
`EcdsaVerifier`: `key = abi.encode(address signer)`, 65-byte `r‖s‖v`, rejects high-s and v∉{27,28}, uses `ecrecover`. The **vault never touches the router**; /contracts and /proof show both the router's admin-changeable state and the vault's immutable `verifier()` side by side.

### 7.5 `QcloakKeys` (public directory)
`announce(bytes32 root)` stores `latestAnnounced[msg.sender]` and emits `RootAnnounced(account, root)` so other apps can discover a user's post-quantum root. Informational only; the vault never reads it. (No on-chain entropy contract: key material is generated only from the device CSPRNG; docs explain why.)

### 7.6 Deployment script
`script/Deploy.s.sol` deploys WotsVerifier → EcdsaVerifier → Router (admin = `ROUTER_ADMIN`, sets schemes 1 and 2) → QcloakVault(verifier, owner = `VAULT_OWNER`) → QcloakKeys; writes `deployments/<chainId>.json` (addresses, deploy tx, block, compiler settings, git commit). `script/BuildHashes.ts` reads `eth_getCode` at a recorded block, computes keccak256 per address, compares with `forge` artifacts (masking immutable references via the artifact's `immutableReferences`), writes `docs/build-hashes.json`.

## 8. Contract tests (Foundry)
- **Unit:** every function × every revert, every event with exact args (`vm.expectEmit`).
- **WOTS KATs:** load `kat/wots.json` (section 10) via `vm.readFile` + `vm.parseJson`; every valid vector verifies; every corrupted vector fails; intermediate values (digits, root) match through test-only harness functions.
- **Fuzz (≥ 10,000 runs each):** random single-bit flips anywhere in a valid signature → false; random lengths ≠ 2500 → false; leaf ≥ 1024 → false; random digests signed by the TS signer via `vm.ffi` (`node packages/wots/bin/sign.mjs`) → true; amounts/recipients/tokens on withdraw.
- **Invariants (handler-based, ≥ 256 runs × depth 64):** (I1) a (root, leaf) is consumed at most once; (I2) for every token: Σ balances == totalHeld ≤ actual holdings; (I3) no owner call sequence lowers any balance; (I4) a closed account never regains a root; (I5) a root has at most one rootOwner ever; (I6) an executed exit nonce never pays twice.
- **Adversarial:** reentrant ERC-20 (hook on transfer), reentrant ETH recipient, no-return-value token (USDT-style), fee-on-transfer token, token that reverts on transfer (exit must still close and emit ok=false), 32-token limit, forced ETH via selfdestruct-from-another-contract (counts as surplus).
- **Gas:** `forge snapshot` plus a gas report for verify (best/average/worst digit patterns: all-0 digest = most verify work, all-f = least), withdraw, rotate, cancel; written to `docs/measurements.json` with commit hash.
- **Fork tests** (`--fork-url $RH_RPC_MAINNET`, chain 4663): deposit/withdraw/exit with real WETH, USDG and ≥ 2 Stock Tokens (V5, V7); `eth_estimateGas` via `cast` against the fork to capture Arbitrum's L1 data component (V12).
- **Static analysis:** Slither (no unexplained high/medium), `forge fmt --check`, solhint. Optional: Halmos symbolic test of `_consume` bit logic.
- Coverage ≥ 95% lines/branches on `QcloakVault` and `WotsVerifier` (`forge coverage`).

## 9. TypeScript library `@qcloak/wots`
Exports: `digits(m)`, `adrs(fields)`, `deriveSeeds(M, chainId, vault, epoch)`, `buildTree(seeds, onProgress)` → `{root, merkleRoot, pubSeed, nodes}`, `sign(tree, skSeed, leaf, m)` (pure), `createSigner({tree, skSeed, ledger})` (enforces 5.9), `verify(m, root, leaf, sig)`, `withdrawDigest/rotateDigest/cancelDigest(...)`, `mnemonic.generate/toEntropy/fromEntropy` (@scure/bip39 English), `vault.encrypt/decrypt` (scrypt + AES-GCM via WebCrypto). Works in browser, Web Worker and Node 22. Vitest suites mirror every Foundry KAT and sanity vector. Bundle the worker with Next.js's native `new Worker(new URL(...), {type:"module"})` pattern.

## 10. Known-answer tests (the cross-language lock)
1. `packages/wots-ref/wots_ref.py` is written **from section 5 only**, without looking at the TS code (do it first, in its own commit).
2. `python packages/wots-ref/gen_kat.py` writes `kat/wots.json` deterministically from fixed public seeds: `M_i = keccak256("qcloak kat master " ‖ u32(i))` for i = 0..2, chainId ∈ {4663, 46630}, vault `0x00000000000000000000000000000000000000c1`, epoch ∈ {0, 1}. For each: `skSeed`, `pubSeed`, `merkleRoot`, `root`, 6 chosen leaves {0, 1, 511, 512, 1022, 1023} with `pkLeaf`, and signatures over digests {0x00…00, 0xff…ff, 0x0123…ef pattern, keccak256("qcloak kat digest " ‖ u32(k))}, plus the digit arrays.
3. `kat/proof-vectors.json`: exactly **28** vectors for /proof — 14 valid + 14 copies with one byte changed (flip the lowest bit) at: leaf header byte 3, pubSeed byte 0, pubSeed byte 31, chain 0 byte 0, chain 10 byte 17, chain 33 byte 5, chain 63 byte 31, checksum chain 64 byte 0, checksum chain 66 byte 31, auth level 0 byte 0, auth level 4 byte 9, auth level 9 byte 31, the digest byte 0, the expected root byte 31. Each row has `{no, corruption, expected, digest, root, leaf, sig}`. Seed string is public and documented as guarding nothing.
4. `kat/digests.json`: withdraw/rotate/cancel digests for fixed inputs computed in Python (`eth_abi`) — checked by Foundry (calling the vault's view functions on a local deploy at a fixed address via `vm.etch`/chainid cheat) and Vitest (viem).
5. CI job `kat-consistency`: regenerate KATs and fail if `git diff --exit-code kat/` is non-empty; run Foundry + Vitest + pytest against them. Any change to the spec must change all three implementations and the KATs in one PR.

## 11. Backend (Railway; mirrors a status-page indexer + optional relay)

### 11.1 `indexer`
- Polls `eth_getLogs` for all `QcloakVault`, `QcloakVerifierRouter` and `QcloakKeys` events in 2,000-block ranges (adaptive on RPC errors) from `START_BLOCK`; archive RPC (Alchemy) for backfill, public RPC as fallback.
- Reorg safety: keep the last 64 blocks provisional; on each tick compare stored block hashes with the chain; roll back and replay on mismatch.
- Tables (Drizzle): `blocks(number, hash)`, `accounts(address, root, closed, used_count, updated_block)`, `keys_used(root, leaf, action, tx, block)`, `exits(account, nonce, to, unlock_at, expires_at, state, tx_request, tx_final)`, `transfers(kind, account, token, amount, tx, block)`, `router_events`, `cursor(name, block)`.
- `pnpm --filter indexer reindex` drops and rebuilds from `START_BLOCK`. Handlers are idempotent (unique on `(tx, logIndex)`).

### 11.2 `api` (Fastify, zod validation, rate limits, CORS = web origin only, no PII logging)
- `GET /v1/status` → `{chainHead, indexedBlock, lagBlocks, rpc:[{name, ok, latencyMs}], relay:{balanceWei, ok}, lastEvents:[10]}`.
- `GET /v1/accounts/:address` → root, closed, used leaves list, pending exit, recent activity.
- `GET /v1/scan/btc/:address` → server-side proxy to the Bitcoin API (V9) with 60-second caching; returns raw facts, not a score.
- `POST /v1/relay/cancel` → body `{account, nonce, leaf, sig}`; zod-check (sig = 2500 bytes hex); `eth_call` simulate `cancelExit`; if ok, enqueue for `relay`; returns `{queued, id}`; `GET /v1/relay/:id` returns tx hash/status.
- Health `GET /healthz` for Railway.

### 11.3 `relay`
- One hot EOA (`RELAY_PRIVATE_KEY`) with a small ETH float. Submits **only** `cancelExit` — the only call where a relayer can't redirect anything because the one-time signature is the authorization. Never relays withdraw/rotate (they require the wallet as `msg.sender`; the UI explains this).
- Re-simulates right before sending; max fee cap; per-account and global rate limits; nonce manager; resubmits with bumped fee if stuck; reports low float on /status.
- The relay's own transaction is ECDSA-signed; docs state plainly that a quantum attacker could take the relay's gas money, never users' coins.

## 12. Frontend routes and flows (Next.js App Router on Vercel)

Marketing and docs pages use a full-bleed layout with a top bar; app pages (/vault, /scan, /status, /proof, /contracts) use the sidebar shell (section 14.4). Every page has its own `metadata`, OG image (generated with `next/og`, brand-driven), and canonical URL.

| Route | Contents |
|---|---|
| `/` | Intro (14.2) → hero ("cloak meter") → **The lock** (two keys, one-time, 14-day exit; an interactive "burn a key" toy using the real TS library on a demo tree) → scroll story with interactive, labelled simulations: qubit state-count doubling grid; a superposition arrow you drag and measure; an entangled pair; a tiny 3-qubit circuit you edit and "run 1,024 shots" on an in-browser statevector simulator; **Shor, illustrated** (period finding for N = 15 with selectable a, classical simulation, honestly labelled); **Some locks don't open** (a hash chain you can step forward but never back) → **The curve and what cuts it** (sourced stats from `sources.ts`) → **When** (Q-Day distance meter, section 12.4) → **Three screens** (Scan · Vault · Q-Day) → final CTA |
| `/vault` | The app (12.1). Tabs: Assets · Keys · Exits · Activity |
| `/scan` | Exposure scanner (section 13) |
| `/proof` | Live proof (12.2) |
| `/contracts` | Addresses (from `deployments/4663.json`), Blockscout links, published code hashes, live status, "who can change what" table, testnet table |
| `/offline` | Explains and links `/offline/qcloak-verify.html` (built from `packages/offline`) + its SHA-256 so users can check the file |
| `/docs` + `/docs/threat-model`, `/docs/signature`, `/docs/vault`, `/docs/withdrawal`, `/docs/qday`, `/docs/verify` | MDX pages; each cites `packages/contracts/src/File.sol:LINE` (generated at build by a script that finds the function's line, so citations never drift) and ends with "What this does not protect against" |
| `/guides` + `/guides/open-a-vault`, `/guides/scan`, `/guides/withdraw-fresh`, `/guides/lockdown`, `/guides/verify-build` | Step-by-step; every on-chain step names the function it calls |
| `/answers` | 10–12 FAQs (vault vs wallet; why WOTS+ not lattice; gas — link to measured numbers on /proof; Q-Day; key leaks; non-custodial scope; audited? (honest "no report yet" until one exists); what if Qcloak disappears; Stock Tokens in the vault; why exits close the account) |
| `/status` | From `/v1/status`: indexer lag, RPC health, relay float, last ten events with tx links |
| `/legal` | Terms, risk notice, Stock Token issuer disclaimer (official wording, linked) |
| `/404` | A cloak with nothing under it |

### 12.1 Vault flows (each is an e2e test)
1. **Connect** → if not on 4663, one-tap switch/add (wagmi `switchChain` with `chains.ts` values).
2. **Create key:** short explainer → set device password → worker builds tree (progress bar with real counts) → show 24 words once → confirm 3 random words → download encrypted backup file → `setRoot(root)` → success.
3. **Restore:** words or backup file → epoch discovery (5.9) → root match check → retire rule → rotate prompt.
4. **Deposit:** asset picker (ETH, WETH, USDG, Stock Tokens from `tokens.ts`; "custom token" with warning) → amount (max button, decimals-correct) → approve (exact amount, never unlimited) → deposit → stepper.
5. **Withdraw:** asset, amount, recipient (checksummed, shown in 4-char groups, "this address has never sent a transaction" hint via `getTransactionCount`, warning if it equals a known-exposed address) → review screen with digest preview → sign in worker → send → stepper **Signed → Sent → Included → Key burned**.
6. **Signed, not confirmed tray:** lists ledger entries without a matching `KeyUsed` event; "Send again exactly" rebuilds the identical tx; any other action on that leaf is impossible.
7. **Rotate:** shows keys left; nudge at ≤ 64, urgent at ≤ 16; new tree built for `epoch + 1`; new backup not needed (same mnemonic) but the encrypted file is re-saved.
8. **Exit (no key file):** explains whole-account exit + account closure → `requestExit(to)` → countdown (unlock and expiry, user's local time).
9. **Pending-exit alarm:** if `exitState` is LOCKED/OPEN and the device holds the key: full-width alarm, "Cancel now" with three send options: my wallet · relay (no gas) · copy raw calldata for any funded wallet; then "Move everything to a new account".
10. **Execute exit / claim closed:** after unlock; shows per-token results from `ExitTransfer` events; failed tokens get "Claim" buttons.
11. **Key meter:** 32 × 32 grid of 1,024 cells driven by `usedBitmap`; used cells dim, the next leaf glows; hover/tap shows leaf number and its tx.
Security reads (bitmap, root, exit state) go **directly to the chain** from the browser via two RPCs; if they disagree, show a warning and block signing.

### 12.2 /proof (must match this behaviour exactly)
- On load: read `blockNumber`, router `admin()`, `verifiers(1)`, `verifiers(2)`, vault `verifier()` at that block; show the block.
- **A. Vectors:** run the 28 rows from `kat/proof-vectors.json` through `WotsVerifier.verify` via `eth_call` at the shown block, 2 concurrent; each row shows expected vs browser result; a row the RPC refuses shows "unavailable", never "pass"; header "n of 28 match".
- **Gas:** `eth_estimateGas` for one verify call; displayed with the block; marked "estimate".
- **B. Code:** `eth_getCode` → keccak256 → compare with `docs/build-hashes.json` (immutables masked as in 7.6); show match/mismatch per contract.
- **C. Run again:** fresh block; results never stored. RPC selector (default public RPC; user may paste their own).
- Copy states clearly what the proof is and isn't worth (router admin can repoint schemes; the vault's verifier is immutable; a hash match ≠ correctness).

### 12.3 /offline file
Single HTML (no external requests except the RPC URL the user types), contains the 28 vectors, the build hashes, addresses and a minimal keccak; same checks as /proof. CI loads it in Playwright with network blocked except a local anvil RPC and asserts 28/28.

### 12.4 Q-Day distance meter
Config `sources.ts`: entries `{id, label, value, unit, asOf, sourceUrl, notes}`. Shows "estimated physical qubits to break one secp256k1 key" ÷ "largest machine today" as a distance on a log scale, with two estimates (conservative and most recent) and copy: "a distance, not a date". Build fails if an entry lacks `sourceUrl`/`asOf` (V10).

## 13. /scan logic
- **Input detection:** EVM (`0x` + 40 hex, checksum-validated), Bitcoin: P2PKH (`1…`), P2SH (`3…`), P2WPKH (`bc1q`, 42 chars), P2WSH (`bc1q`, 62 chars), P2TR (`bc1p`). Raw compressed/uncompressed pubkey hex is accepted as "P2PK".
- **EVM facts** (Robinhood Chain and Ethereum mainnet via viem): nonce > 0 ⇒ public key exposed; contract account ⇒ not an ECDSA key (explain); balances (ETH, WETH, USDG, Stock Tokens on 4663).
- **Bitcoin facts** (via `/v1/scan/btc`): has the address ever spent (any input) ⇒ key exposed; received after first spend ⇒ reuse; P2TR ⇒ tweaked key in the address itself; P2PK ⇒ exposed by definition; funded balance; first-spend time ⇒ time at risk.
- **Verdict:** Exposed / Hidden-until-spent / Not applicable, with the reasons listed and a fix list (EVM: "move to a Qcloak vault"; Bitcoin: "move to a fresh, never-spent address; follow post-quantum proposals such as BIP-360 [VERIFY status]"). No fake precision score.
- Nothing is stored server-side beyond the 60-second cache.

## 14. UI / UX (the bar: superbly done)

### 14.1 Identity — "the cloak"
- Concept: your public key is showing; Qcloak draws a veil over it. Motifs: woven threads (hash chains as threads), a drawn hood/veil, moonlight on dark fabric. Original, not a lab/cryostat theme.
- Palette (CSS variables, mirrored in brand.ts): `--ink #07080c` (ground) · `--weave #0f1118` (surface) · `--seam #ffffff14` (lines) · `--mist #ece9f3` (text) · `--shade #8e8a9f` (muted) · `--moon #6ff0d2` (primary accent: verified, cloaked, CTAs) · `--ember #ff5a6e` (used/burned keys, danger) · `--lamp #f3c56b` (warnings, countdowns). Optional light theme "linen": `#f3f1ec` ground, `#15131c` text, same accents darkened for AA.
- Type: display **Fraunces** (soft optical size, italic for emphasis), UI **Manrope**, mono **IBM Plex Mono** (via `next/font`, `display: swap`, subset latin). Tabular numerals for all counters and amounts.
- Logo: icon-only, flat, minimal — a hood/veil silhouette whose fold forms a keyhole. SVG in `/public/brand/`, path from brand.ts. No text in the mark.

### 14.2 Cinematic intro (Framer-style) + Enter
Built with `motion` (Framer Motion) + a WebGL fragment shader (fallback: Canvas 2D) for the fabric.
- **0.0–0.9 s:** black; a hex string (a sample public key, labelled "example") types itself in IBM Plex Mono, glowing faintly — "exposed".
- **0.9–2.6 s:** threads drift in from the edges (shader: flowing noise-displaced strands in `--weave`/`--moon` highlights), weaving into a 32 × 32 lattice; a counter ticks 0000 → 1024 ("one-time keys").
- **2.6–4.2 s:** the woven veil sweeps across and covers the hex string; it fades to nothing under the cloth; a single `--moon` seam of light runs along the hem.
- **4.2 s:** wordmark "Qcloak" (Fraunces, letter-spacing animates in) + tagline; **Enter** button appears (magnetic hover, soft moonlight ring pulse, focusable, Enter/Space keys work).
- **On Enter:** resume AudioContext (user gesture), play the "draw" sound, the veil lifts into the landing hero via a shared-layout transition (≤ 900 ms).
- Return visits (`sessionStorage`): 400 ms fade only; "Skip" always visible from 0.5 s; "Replay intro" in the sidebar/footer. `prefers-reduced-motion`: static composed frame + Enter, no shader motion. Shader pauses when the tab is hidden; DPR capped at 2; mobile uses a lighter shader.

### 14.3 Web Audio (synthesised, no files)
`lib/audio.ts` engine with one master gain, created only after Enter; mute toggle in the bar and sidebar, persisted; auto-mute when the tab is hidden.
- **Bed:** two sine oscillators 49 Hz / 49.3 Hz + a pink-noise source through a low-pass (cutoff LFO 0.05 Hz, 300–900 Hz) — "wind in fabric"; −34 dB.
- **Draw (Enter / cloak):** pink-noise burst through a band-pass whose frequency sweeps 400 → 3,000 Hz over 700 ms with an amplitude envelope (cloth swish) + a low sine (98 Hz) swell.
- **Burn (a key is used):** 30 ms noise click through a high-pass 2 kHz + a sine 660 → 330 Hz, 160 ms decay.
- **Tick:** 6 ms click, ±5% random pitch, throttled to 30/s (counters, meter hover).
- **Verified:** two-note sine chime (E5 → B5), soft attack.
- **Alarm:** 70 Hz thump ×2 for a pending exit.
- Convolver reverb from a generated 1.2 s impulse; all ramps via `setTargetAtTime`; peak ≤ −12 dBFS; `useSound(name)` hook; nodes disconnected after use (no leaks — checked in a test).

### 14.4 Shell, sidebar, responsiveness
- **Collapsible sidebar** (≥ 1024 px): 264 px ↔ 72 px icon rail; spring animation; tooltips on the rail; persisted in localStorage; shortcut `[`; sections: Vault, Scan, Proof, Contracts, Status, Docs, Guides, Answers; footer: sound, theme, replay intro, X link. Top bar: chain pill (Robinhood Chain), "Unaudited" badge, wallet button.
- **Tablet (768–1023 px):** rail collapsed by default, expandable as an overlay.
- **Mobile (< 768 px):** bottom tab bar (Vault · Scan · Proof · More) + "More" bottom sheet (drag to dismiss); tap targets ≥ 44 px; safe-area insets; key meter becomes a scrollable 16-column grid with a summary bar; numeric keyboards for amounts; no horizontal scroll at 320 px.
- Max content width 1,200 px; two-column vault on desktop (assets | actions).

### 14.5 Micro-interactions
Spring press on buttons; animated counters; balance changes flash `--moon` (up) / `--ember` (down); copy → check morph; toasts queue bottom-center (top on mobile); skeletons for every async block; tx stepper with live states and a short haptic (`navigator.vibrate(8)` where supported); focus-visible rings; route transitions 150–250 ms; the key meter "stitches" a cell closed when a key is burned.

### 14.6 Copy rules
Calm, precise, short sentences; every claim links to the contract line or the proof; "Unaudited" until an audit; no hype; all strings in `copy.ts`. Write everything fresh; never reuse another product's sentences.

## 15. $QCLOAK token (outside the vault)
- The vault does **not** reference the token and charges no fee. This keeps the core guarantee simple: nobody but you can move your balance.
- Token: standard ERC-20 with `burn()`, fixed supply minted once, no mint authority, no transfer tax, no blacklist, no trading switch. Launch venue (Pons at ponsfamily.com, or a Uniswap v4 pool) is chosen by Carynyx [VERIFY venue docs/addresses]; the app only needs `NEXT_PUBLIC_TOKEN_ADDRESS`.
- Honest utility for v1: a `/token` page (hidden until the address is set) showing address, supply and burned amount read on-chain. **Optional phase 15:** a separate opt-in "relay tip" contract (users may pay ETH for relayed cancels/priority alerts) whose proceeds buy back and burn $QCLOAK through a bounded-slippage swap, fully on-chain and shown on /token. Allocation numbers are Carynyx's decision; leave `docs/tokenomics.md` with empty fields — do not invent.

## 16. `src/config/brand.ts`
~~~ts
export const brand = {
  name: "Qcloak",
  ticker: "$QCLOAK",
  tagline: "Pull a cloak over your keys.",
  domain: process.env.NEXT_PUBLIC_SITE_URL ?? "",
  links: { x: "", github: "", docs: "/docs" },
  logo: { mark: "/brand/qcloak-mark-transparent.png", og: "/brand/og.png" },
  theme: {
    ink: "#07080c", weave: "#0f1118", mist: "#ece9f3", shade: "#8e8a9f",
    moon: "#6ff0d2", ember: "#ff5a6e", lamp: "#f3c56b",
    fonts: { display: "Fraunces", ui: "Manrope", mono: "IBM Plex Mono" },
  },
  chain: { id: 4663, testnetId: 46630, name: "Robinhood Chain" },
  audit: { reportUrl: null as string | null },
} as const;
~~~
CI fails if the literal "Qcloak" appears in `apps/*/src` outside `config/` and MDX content.

## 17. Environment variables (names only)
- **web (Vercel):** `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_CHAIN_ID`, `NEXT_PUBLIC_RPC_PRIMARY`, `NEXT_PUBLIC_RPC_SECONDARY`, `NEXT_PUBLIC_ETH_MAINNET_RPC`, `NEXT_PUBLIC_VAULT_ADDRESS`, `NEXT_PUBLIC_WOTS_VERIFIER_ADDRESS`, `NEXT_PUBLIC_ROUTER_ADDRESS`, `NEXT_PUBLIC_ECDSA_VERIFIER_ADDRESS`, `NEXT_PUBLIC_KEYS_ADDRESS`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`, `NEXT_PUBLIC_TOKEN_ADDRESS` (optional).
- **Railway shared:** `DATABASE_URL`, `CHAIN_ID`, `RPC_ARCHIVE_URL`, `RPC_FALLBACK_URL`, `VAULT_ADDRESS`, `ROUTER_ADDRESS`, `KEYS_ADDRESS`, `START_BLOCK`.
- **api:** `CORS_ORIGIN`, `BTC_API_BASE`, `RATE_LIMIT_PER_MIN`. **relay:** `RELAY_PRIVATE_KEY`, `RELAY_MAX_FEE_GWEI`, `RELAY_MIN_BALANCE_WEI`.
- **contracts (local/CI secrets only):** `DEPLOYER_KEYSTORE` / hardware wallet, `VAULT_OWNER`, `ROUTER_ADMIN`, `RH_RPC_MAINNET`, `RH_RPC_TESTNET`, `ALCHEMY_API_KEY`.
- Every app validates env at boot with zod and exits with a clear message if anything is missing.

## 18. Web testing
- **Vitest:** wots library (KATs, sanity vectors, ledger rules, epoch discovery, encryption round-trip, mnemonic round-trip), digest functions, scan classifiers (address-type fixtures), audio engine node cleanup, config source validation.
- **Playwright e2e** against a local **anvil fork of Robinhood Chain testnet/mainnet** with contracts deployed by the deploy script, using the e2e-only wallet connector (an anvil-key EIP-1193 provider, excluded from prod builds). Projects: **iPhone 14 (390×844, WebKit)**, **Pixel 7 (Chromium)**, **iPad (810×1080)**, **Desktop 1440×900 (Chromium, Firefox, WebKit)**. Specs — one per flow: intro (play, skip, reduced motion, Enter starts audio context), sidebar (collapse/persist/shortcut, mobile tab bar + sheet), create key → setRoot, deposit ETH/WETH/USDG/Stock Token (fork), withdraw (stepper reaches "Key burned"), ledger refusal of a second digest, signed-not-confirmed resend, restore from mnemonic + retire rule, rotate (and pending exit cleared), request exit → time-travel (anvil `evm_increaseTime`) → execute → account closed, cancel via own wallet / via relay (api + relay running in CI) / raw calldata, claimClosed, /scan (EVM + BTC fixtures served by a test double of the BTC API **in tests only**), /proof 28/28 + code-hash match, /offline file 28/28 with network blocked, /status, every docs/guides/answers page renders with no broken links (link crawler).
- Visual regression snapshots for key screens at each viewport.
- **Lighthouse CI** (mobile preset): Performance ≥ 90 on /, /vault (after intro skip), /docs; Accessibility ≥ 95; Best Practices ≥ 95; SEO ≥ 90. Budgets: first-load JS ≤ 220 KB gzip on marketing pages; LCP ≤ 2.5 s; CLS ≤ 0.05; INP ≤ 200 ms.
- **axe-core** in Playwright: zero serious/critical violations on every route; full keyboard path through vault flows; screen-reader label for the key meter ("412 of 1,024 keys used").
- Security headers test: CSP (no `unsafe-eval`; workers allowed), HSTS, frame-ancestors none, referrer-policy, permissions-policy.

## 19. Build phases (finish each with its tests green and a note in `docs/phases.md`)
1. **Verification pass:** V1–V4 on testnet 46630 (probe contract), log results.
2. **Python reference + KAT generator** (from section 5 only) + sanity vectors.
3. **TS library** — passes all KATs in Vitest; ledger + encryption + mnemonic.
4. **WotsVerifier** — passes KATs + fuzz in Foundry; gas measured.
5. **QcloakVault + Router + EcdsaVerifier + Keys** — full unit, state-machine, adversarial, invariant suites; Slither; coverage ≥ 95%.
6. **Fork tests** on Robinhood Chain (V5, V7, V12); deploy to testnet 46630; build hashes.
7. **Indexer + API + relay** on Railway staging against testnet.
8. **Web foundation:** config, design tokens, fonts, shell + collapsible sidebar + mobile nav, wallet/chain handling, audio engine.
9. **Intro + landing** with interactive simulations and the Q-Day meter.
10. **/vault** — all flows in 12.1.
11. **/proof, /contracts, /offline, /status.**
12. **/scan.**
13. **Docs, guides, answers** with generated file:line citations; link crawler green.
14. **(Optional) Exit Watch:** a `watcher` service that lets users subscribe (wallet-signed) to Telegram/email/webhook alerts for `ExitRequested` on their account; one test alert path per channel. Only messages opted-in users.
15. **(Optional) $QCLOAK /token page and relay-tip buyback contract** (section 15), only after the token exists.
16. **Hardening + full e2e + Lighthouse + axe + security headers**, then mainnet deploy (section 21).

## 20. Definition of Done (all must be true, with evidence, before declaring completion)

**Spec agreement**
- [ ] Python, TypeScript and Solidity agree on every entry in `kat/wots.json`, `kat/digests.json` and `kat/proof-vectors.json`; the three sanity vectors pass in all three.
- [ ] `kat-consistency` CI job green (regeneration produces no diff).
- [ ] Keccak-256 vs SHA3-256 trap test passes in Python.

**Contracts**
- [ ] All unit, state-machine (every arrow and forbidden transition), adversarial, fuzz (≥ 10k) and invariant suites pass; coverage ≥ 95% on vault + verifier.
- [ ] Slither: no unexplained high/medium; justifications in `docs/slither.md`.
- [ ] No DELEGATECALL/SELFDESTRUCT opcodes in deployed bytecode (opcode-aware check), no proxy pattern.
- [ ] Gas for verify / withdraw / rotate / cancel measured on testnet and fork and recorded in `docs/measurements.json`.
- [ ] Fork tests with real WETH, USDG and ≥ 2 Stock Tokens pass (or the token is excluded with the reason logged).
- [ ] Deployed and verified on testnet 46630; `build-hashes.json` matches.

**Backend**
- [ ] Indexer survives a simulated reorg and a full reindex with identical results.
- [ ] Relay sends only `cancelExit`, only after simulation; rate limits proven by test.
- [ ] Env validation at boot; healthchecks green on Railway.

**Frontend**
- [ ] Every flow in 12.1 passes Playwright on all four device projects.
- [ ] /proof shows 28/28 against the testnet deployment from the browser; /offline file shows 28/28 with network blocked.
- [ ] Intro plays, skips, replays, respects reduced motion; Enter starts audio; mute persists; no audio node leaks.
- [ ] Sidebar collapses/expands/persists with `[`; mobile tab bar + sheet work; no horizontal scroll at 320 px.
- [ ] Lighthouse and axe targets in section 18 met; security headers present.
- [ ] Every number on screen traces to a chain read, a sourced config entry or `measurements.json` (reviewed list in `docs/numbers.md`).
- [ ] "Unaudited" badge visible on vault screens; banned-words grep clean; brand-name grep clean; no `TODO/FIXME/mock/dummy/lorem` in production sources; e2e wallet absent from the production bundle.

**Docs**
- [ ] Every docs page ends with "What this does not protect against"; every contract citation resolves to the right line at the current commit.
- [ ] `docs/verification-log.md` has an entry for each of V1–V12 (verified, changed, or explicitly deferred with reason).

## 21. Deploy
1. **Testnet:** `forge script script/Deploy.s.sol --rpc-url $RH_RPC_TESTNET --broadcast --verify` (verification per V4) → `deployments/46630.json` → build hashes → Railway staging (api, indexer, relay, Postgres) → Vercel preview with testnet env → full e2e + /proof against it.
2. **Mainnet (4663):** owner and router admin = multisig (V11). Deploy with a hardware wallet/keystore, never a plaintext key. Write `deployments/4663.json`, generate `build-hashes.json` at a recorded block, publish on /contracts, run /proof and /offline against mainnet, set `START_BLOCK` to the deploy block, deploy Railway production, then Vercel production with the custom domain.
3. **After deploy:** fund the relay float (small), confirm /status, run a real smoke test with a small amount (create key → deposit → withdraw → rotate → request exit → cancel). Record tx hashes in `docs/mainnet-smoke.md`.
4. **Audit before promotion:** keep the "Unaudited" badge until a report URL is set in brand.ts. Launch posts are drafted in `docs/launch-drafts.md` for Carynyx to review; nothing is posted automatically.

## 22. Legal and honesty
- Qcloak holds user funds: state unaudited status, no guarantees, uncertain quantum timelines.
- Stock Tokens are tokenised debt securities issued by Robinhood Assets (Jersey) Limited, not offered to US persons and restricted in several jurisdictions per the official docs. Show the issuer's disclaimer (linked, official wording) wherever they appear; do not market them. Get legal review before mainnet.
- $QCLOAK: no promises of profit or yield.
- Privacy: no analytics that see wallet addresses; minimal server logs; the scan cache expires in 60 seconds.

## 23. Appendix — the reference product (research record; do not copy text or assets)
Read on 2026-12-14 from its public site, docs and X account (@quantriumlab):
- A WOTS+ (keccak256, w = 16, 67 chains, 1,024 leaves, 2,500-byte signatures) vault: wallet + one-time signature on the fast path, 14-day wallet-only exit executable for 7 days and cancellable by the one-time key, rotation with old + new root signatures, per-root used-key record, owner limited to sweeping surplus, router with an admin, vault bound to an immutable verifier, no proxy/delegatecall/selfdestruct.
- Pages: landing, /vault (app), /scan, /proof (28 vectors), /contracts, /offline, /docs (threat model, signature, vault, withdrawal, Q-Day, verify), /guides, /answers, /status. Six contracts per chain (vault, WOTS verifier, router, ECDSA verifier, keys, entropy). Live on Elysium (chain 99901) and Robinhood Chain (4663). Says it is unaudited. Its Q-Day registry/pool exists only on a local chain.
- Not verified: its source code, the exact hash/tweak construction it uses (Qcloak's construction in section 5 is its own), the role of its "keys" and "entropy" contracts, any TVL or user numbers. Its landing page's "real qubits / pip install" section is not something Qcloak builds.
