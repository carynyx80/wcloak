# Launch drafts for owner review

> **Nothing in this file has been posted, scheduled or sent.** These are drafts for the owner to edit and approve. They post from the project account, [@qcloakx](https://x.com/qcloakx). Replace `<SITE>` with the production URL and `<CONTRACTS>` with the `/contracts` link once mainnet addresses exist.
>
> Before posting anything:
> - Keep the "unaudited" line in every post until an audit report is linked from `brand.audit.reportUrl`.
> - No figures (gas, users, deposits, qubit counts) in posts. Link to `/proof#gas` and the Q-Day page instead; their numbers are measured or sourced.
> - Do not market Robinhood Stock Tokens. If mentioned, link the issuer's official docs.
> - $QCLOAK posts: no price talk, no talk of financial returns, no "early" framing.
> - Check every post against the banned-word list in SPEC §0 rule 5.

---

## 1. Announcement thread (X, from @qcloakx)

**1/**
Qcloak is live on Robinhood Chain.

A non-custodial vault where your wallet key alone can't move your coins quickly. Not today, and not if a quantum computer breaks that key later.

Unaudited. Start small.
<SITE>

**2/**
How it works: a fast withdrawal needs two things.

Your wallet sends the transaction.
Inside it is a one-time hash-based signature made on your device, over the exact token, recipient and amount.

Either one alone moves nothing.

**3/**
Your browser builds 1,024 one-time keys. The chain stores one 32-byte root.

Each key signs once. The vault records every key it accepts and refuses it forever after.

<SITE>/docs/signature

**4/**
Lost your key file? Your wallet alone can request an exit.

It unlocks after 14 days and closes the account. During those 14 days, anyone holding a one-time key can cancel it, from any wallet or through a relay.

A stolen wallet key gets one slow, public, cancellable move.

**5/**
No admin over your funds. No proxy, no pause, no upgrade.

The deployer can only sweep tokens sent to the contract by mistake, above the sum of all balances.

<CONTRACTS>

**6/**
Don't take our word for it.

/proof runs 28 test vectors against the live verifier from your browser and checks the deployed code hashes.
/offline is one HTML file that does the same with no Qcloak server involved.

<SITE>/proof

**7/**
Is your address exposed right now? Paste it in.

<SITE>/scan

---

## 2. Single post (short)

Qcloak: a vault on Robinhood Chain where moving coins needs your wallet and a one-time hash-based key. A wallet key alone gets a 14-day exit you can cancel.

Unaudited. Verify it yourself: <SITE>/proof

---

## 3. Single post (Q-Day angle)

Once an address sends a transaction, its public key is on chain. A large enough quantum computer could turn that into the private key.

Nobody knows when. Qcloak is built so you don't have to guess.

How far away it looks today, with sources: <SITE>/docs/qday
Check an address: <SITE>/scan

---

## 4. Single post (verification angle)

Every claim on Qcloak's docs links to the contract line that enforces it.

The proof page checks the live verifier with 28 known-answer vectors and compares deployed bytecode with published build hashes. A row the RPC refuses shows "unavailable", never "pass".

<SITE>/docs/verify

---

## 5. Reply templates

**"Is it audited?"**
Not yet. The app shows an Unaudited badge on every vault screen until a report is published. Meanwhile you can check the live verifier and the code hashes yourself: <SITE>/proof

**"What does it cost in gas?"**
More than a plain transfer, because the contract checks a 2,500-byte hash-based signature. Live estimate and measured numbers here: <SITE>/proof#gas

**"What if you disappear?"**
The contracts don't depend on us. With your wallet, your 24 words and any RPC you can withdraw, rotate or exit. <SITE>/answers

**"Why does an exit close the account?"**
So a stolen wallet key can't finish one exit, register its own keys and drain the rest. Details: <SITE>/docs/withdrawal

**"Wen token?" / price questions**
The vault doesn't use the token and charges no fee. We don't discuss price. Token facts read from chain will be on <SITE>/token if and when it exists.

---

## 6. $QCLOAK announcement (only after the token exists and tokenomics.md is filled and signed off)

$QCLOAK is a fixed-supply ERC-20 on Robinhood Chain. No mint authority, no transfer tax, no blacklist.

It is separate from the vault. The vault doesn't reference it, charges no fee, and holding the token gives no claim on vault funds. Nothing here is a promise of any financial outcome.

Address and on-chain supply: <SITE>/token

---

## 7. Review checklist

- [ ] URLs replaced and opened
- [ ] Posted from @qcloakx, and the handle matches `brand.links.x`
- [ ] Unaudited line present where funds are mentioned
- [ ] No figures without a link to their source page
- [ ] No mention of any other product
- [ ] Legal review done for any post that mentions Stock Tokens or $QCLOAK
- [ ] Owner approved each post individually
