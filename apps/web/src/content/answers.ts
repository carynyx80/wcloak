import type { Faq } from "./types";

export const answers: Faq[] = [
  {
    q: "How is a vault different from my wallet?",
    a: "Your wallet alone can move its coins instantly with one ECDSA key. A Qcloak vault needs that wallet plus a one-time hash-based signature made on your device. With only the wallet key, the sole option is a 14-day exit that you can cancel.",
    href: "/docs/threat-model",
  },
  {
    q: "Why WOTS+ and not a lattice signature?",
    a: "WOTS+ relies on one assumption: that Keccak-256 cannot be run backwards. That is the same hash the EVM already uses, so the verifier needs no new precompiles and very little new math. Lattice schemes are promising but rest on newer assumptions and are far heavier to verify on chain today. The trade-off is that each key signs once, so you get 1,024 per root and rotate.",
    href: "/docs/signature",
  },
  {
    q: "How much gas does a withdrawal cost?",
    a: "A WOTS+ check costs more than an ordinary transfer because the contract hashes the signature back to your root. We do not quote figures in prose. The [proof page](/proof#gas) shows a live estimate at the current block, and measured numbers from the test suite are in `docs/measurements.json`.",
    href: "/proof#gas",
  },
  {
    q: "When is Q-Day?",
    a: "Nobody knows. The meter shows the gap between published qubit estimates for breaking one secp256k1 key and the largest machines reported today, each with its source and date. It is a distance, not a date.",
    href: "/docs/qday",
  },
  {
    q: "What if my 24 words leak?",
    a: "Someone with only your words still needs your wallet to withdraw, so you have time to act. Withdraw everything to a fresh address and start a new vault with new words. Rotating is not enough, because the next tree comes from the same words.",
    href: "/guides/lockdown",
  },
  {
    q: "What if my wallet key leaks?",
    a: "It cannot withdraw on its own. It can request an exit, which waits 14 days and can be cancelled with one of your one-time keys, from any wallet or through the relay. Cancel, then move everything to a fresh address.",
    href: "/docs/withdrawal",
  },
  {
    q: "Is Qcloak non-custodial? What can the team do?",
    a: "Yes. The vault has no proxy, no pause and no upgrade path. The owner can only sweep tokens sitting in the contract above the sum of all user balances. The router admin can change the router, which the vault never reads.",
    href: "/docs/vault",
  },
  {
    q: "Has it been audited?",
    a: "No. There is no audit report yet, and the app shows an Unaudited badge until one is published. The code is tested against shared known-answer vectors in three languages, and you can check the live verifier yourself.",
    href: "/docs/verify",
  },
  {
    q: "What happens if Qcloak disappears?",
    a: "The contracts keep working without any Qcloak server. You need your wallet, your words and any RPC. Withdrawals, rotations and exits are ordinary contract calls you can send from any tool. The offline file runs the verifier checks with no Qcloak server involved.",
    href: "/offline",
  },
  {
    q: "Can I keep Stock Tokens in the vault?",
    a: "Yes, Robinhood Stock Tokens from the official token list are supported. The vault holds raw balances, and the app applies the token's display multiplier. Stock Tokens are issued by Robinhood Assets (Jersey) Limited, are not offered to US persons and are restricted in several jurisdictions; their own transfer rules still apply inside the vault.",
    href: "/legal",
  },
  {
    q: "Why does an exit close my account?",
    a: "If an exit left the account open, an attacker with only your wallet could finish one exit, register their own key tree and drain the rest instantly. Closing the account removes that path. If you exited honestly, open a new vault from a new address.",
    href: "/docs/withdrawal",
  },
  {
    q: "Why can anyone send a cancel?",
    a: "The one-time signature is the authorization, and it names the account and the exit nonce. Whoever pays the gas cannot change anything. That lets a relay or a friend cancel for you when your own wallet is the problem.",
    href: "/docs/withdrawal",
  },
];
