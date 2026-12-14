# Qcloak threat model

Status: **unaudited**. This document describes the intended security properties of the Qcloak contracts and app. The deployed bytecode is authoritative; compare it with the published build using `/proof`, `/contracts` and the offline file.

Contract references below are to symbols in `packages/contracts/src/`. The web docs resolve the same symbols to file:line at build time.

---

## 1. What is being protected

Token balances recorded in `QcloakVault` (`balanceOf[account][token]`), for native ETH and ERC-20 tokens, including Robinhood Stock Tokens.

The core property: **no single secret moves funds quickly.** A fast withdrawal needs both the account's wallet key (as `msg.sender`) and a one-time WOTS+ signature that commits to the exact token, recipient and amount. The only wallet-only path is a whole-account exit that waits 14 days, is publicly visible, and can be cancelled by anyone holding a one-time key.

## 2. Secrets and roles

| Secret / role | What it is | Where it lives |
|---|---|---|
| Wallet key | secp256k1 key of the account address | The user's wallet |
| Master secret (24 words) | 256-bit entropy that derives every WOTS+ key for every chain, vault and epoch | Paper; encrypted on device (scrypt + AES-256-GCM); encrypted backup file |
| Device password | Unlocks the encrypted master secret on a device | The user's memory |
| Vault owner | Immutable address set at deployment | Multisig or hardware wallet (deployment choice) |
| Router admin | Admin of `QcloakVerifierRouter` | Multisig or hardware wallet (deployment choice) |
| Relay key | Hot ECDSA key that pays gas for relayed `cancelExit` | Relay service environment |

## 3. Capabilities by secret held

| Attacker holds | Fast withdraw | Rotate | Request exit | Execute exit | Cancel exit |
|---|---|---|---|---|---|
| Wallet key only | No | No | Yes | Yes, if not cancelled for 14 days, within the following 7 | No |
| Master secret / key file only | No (`msg.sender` must be the account) | No | No | No | Yes |
| Both | Yes | Yes | Yes | Yes | Yes |
| Neither | No | No | No | No | No (needs a valid one-time signature) |

Notes:

- `withdraw` → `_consume(root, leaf, withdrawDigest, sig, 1)`. The digest binds chain id, vault address, account, current root, token, recipient, amount and leaf.
- `rotateRoot` needs two signatures over the same rotation digest, one from the old tree and one from the new tree, plus the wallet.
- `cancelExit` can be sent by anyone. The signature binds account, root and exit nonce, so the sender cannot alter its effect.
- A key-file-only attacker can burn unused leaves by signing cancels with arbitrary nonces. This reduces the key budget but moves no funds. The response is the same as for a leaked key file: withdraw and start over with new words.

## 4. Adversaries

### 4.1 Classical wallet thief (phishing, malware, leaked seed)

Gets the wallet key today. Outcome: one exit request. The app shows a full-width alarm on any device holding the key. The user cancels (own wallet, relay, or raw calldata from any wallet) and fast-withdraws to a fresh address under a new recovery phrase.

### 4.2 Quantum adversary

Derives the wallet private key from a public key exposed by any past transaction (Shor's algorithm on a large fault-tolerant machine). Outcome: identical to 4.1. The one-time signatures use only Keccak-256; the best known quantum attack on preimages (Grover) gives at most a square-root speedup, which a 256-bit output is sized to absorb.

The quantum adversary can also break the relay's ECDSA key and take its gas float. It cannot use the relay to move user funds: the relay only ever submits `cancelExit`.

### 4.3 Mempool observer / front-runner

Sees a withdrawal's 2,500-byte signature before inclusion. Replaying it reproduces the same withdrawal to the same recipient. A single WOTS+ signature does not allow forging any other digest (raising a message digit lowers the checksum, which would need an unrevealed earlier chain step).

Risk arises only if **two different digests** are signed under one leaf. The client prevents that:

- a local ledger records `(root, leaf) → digest` **before** a signature is returned, and refuses a different digest for a recorded leaf;
- a signed-but-unconfirmed transaction can only be resent byte-for-byte;
- after a restore on a device without a ledger, every leaf up to `highestUsedOnChain + 16` is retired and the user is prompted to rotate.

### 4.4 Key-file thief

Steals the backup file (and guesses the password) or the paper words. Cannot withdraw without the wallet. Response: withdraw everything to a fresh address and create new words. Rotation alone is insufficient because the app derives the next epoch's tree from the same words.

### 4.5 Vault owner

Can call only `sweepSurplus(token, to)`, which transfers `actualBalance − totalHeld[token]`. Invariant tests assert that no sequence of owner calls lowers any user balance and that `Σ balances == totalHeld ≤ actual holdings` for every token.

### 4.6 Router admin

Can repoint `QcloakVerifierRouter` schemes (1 = ECDSA, 2 = WOTS+). The vault never reads the router; its verifier is an immutable address. Third-party integrations that use the router inherit the admin's trust.

### 4.7 Relay operator

Can delay or refuse to relay cancels. Cannot redirect, because the signature is the authorization. Users can always submit a cancel themselves from any funded wallet.

### 4.8 Malicious or compromised front-end

This is the weakest point and is stated plainly. Keys are generated and used in the browser. A tampered app could:

- exfiltrate the 24 words at creation or restore time;
- show one recipient while signing another;
- skip the ledger and sign two digests under one leaf.

Mitigations are partial: the review screen shows the digest, the vault exposes `withdrawDigest` as a public view so it can be recomputed independently, the offline verifier file has a published SHA-256, and contract bytecode is checked against published build hashes. None of these authenticate the JavaScript served on a given visit.

### 4.9 Griefing via junk tokens

Deposits are self-only (no `depositFor`), so nobody can fill an account's 32 token slots with tokens designed to fail on transfer. Exit payouts tolerate failing tokens: each token transfer is attempted, a failure leaves that balance in place with `ExitTransfer(ok=false)`, and the closed account can retry later with `claimClosed`.

### 4.10 Exit spam

A wallet-only attacker can call `requestExit` repeatedly. Each request restarts the 14-day clock; each cancel spends one leaf. The guidance is to cancel once and then fast-withdraw everything to a fresh address, not to cancel indefinitely.

## 5. Design decisions that follow from the model

- **Executed exits close the account.** If an exit moved part of the funds and the wallet could then set a fresh root, a wallet-only attacker who got one exit through could register their own tree and drain the rest instantly. Closing the account and retiring its root removes that path.
- **A root has one owner, ever** (`rootOwner`), and retired roots are never re-registered. Prevents replaying signatures under a root moved to another account.
- **Rotation clears a pending exit.** The rotator has just proved possession of keys from two trees.
- **Deposits require a root.** Funds never sit in an account that has only wallet protection.
- **No pause, freeze, cap or lockdown switch.** Any such switch is an admin power over user funds, or a lever an attacker with the wallet key could pull against the user. See `/guides/lockdown`.
- **No on-chain entropy contract.** Key material comes only from the device CSPRNG. On-chain randomness is public or manipulable and adds nothing to a secret.
- **No fee and no token reference in the vault.** Keeps the owner's power limited to surplus.

## 6. Assumptions

1. Keccak-256 is preimage- and second-preimage-resistant (classically and against known quantum algorithms at the 256-bit output size).
2. The WOTS+ construction in `docs/SPEC.md` §5 is implemented identically in Solidity, TypeScript and Python. Cross-language known-answer tests in `kat/` enforce this.
3. Robinhood Chain includes transactions within the 14-day exit delay. Prolonged censorship of a specific account's cancels would break the exit model.
4. The user, or someone they trust, checks the account at least once per 14 days while funds are held.
5. The device and browser were not compromised when the key was created or used.

## 7. Out of scope / not protected

- An attacker holding both the wallet key and the master secret.
- Compromised devices, malicious browser extensions, tampered front-end code.
- Failure, halt, reorganisation or censorship of Robinhood Chain, its sequencer, bridge or the L1 it posts to. Those systems use their own ECDSA keys.
- Token-level controls: pauses, blocklists, transfer restrictions or issuer actions on any token, including Stock Tokens.
- Rebasing tokens (unsupported).
- Contract bugs. The contracts are unaudited.
- Funds outside the vault.
- Any recipient address after it spends and exposes its own public key.
- A future cryptanalytic break of Keccak-256.

## 8. Residual risks to track

- Audit: none yet. The "Unaudited" badge stays until `brand.audit.reportUrl` is set.
- Front-end integrity on each visit (see 4.8).
- Relay availability; float and health are shown on `/status`.
- Stock Token transfer behaviour inside exits and withdrawals (see SPEC V7 and `docs/verification-log.md`).
