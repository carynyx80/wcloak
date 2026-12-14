import type { Page } from "./types";

export const legal: Page = {
  slug: "legal",
  title: "Terms, risks and notices",
  description:
    "Terms of use, risk notice, audit status, Stock Token issuer notice, token notice and privacy.",
  blocks: [
    {
      type: "callout",
      tone: "warn",
      text: "Qcloak's contracts are **unaudited**. Using them can result in the loss of everything you deposit.",
    },
    { type: "h2", text: "Terms of use" },
    {
      type: "p",
      text: "Qcloak is software: a set of smart contracts on Robinhood Chain and a web app that helps you call them. It is provided as is, without warranties of any kind. By using it you accept that you alone are responsible for your keys, your transactions and your compliance with the laws that apply to you.",
    },
    {
      type: "p",
      text: "Nobody operating this site holds your funds, can move them, or can reverse a transaction. We cannot recover lost words, lost backup files or forgotten passwords.",
    },
    { type: "h2", text: "Risk notice" },
    {
      type: "list",
      items: [
        "**Smart contract risk.** The contracts may contain bugs that lead to loss or lock-up of funds. They cannot be upgraded or paused to fix a bug.",
        "**Key risk.** Losing your words and backup file leaves only the 14-day exit, which closes the account. Leaking both your words and your wallet key gives someone full control.",
        "**Attention risk.** A wallet-only exit that nobody cancels within 14 days can be executed.",
        "**Chain risk.** Robinhood Chain may halt, reorganize, censor or change. The vault depends on it.",
        "**Token risk.** Tokens can be paused, restricted, depegged or changed by their issuers. The vault cannot override a token's own rules.",
        "**Software risk.** Your browser, device, wallet or the web app itself may be compromised or faulty.",
      ],
    },
    { type: "h2", text: "Nothing is promised" },
    {
      type: "p",
      text: "Nothing on this site is a promise that your funds are safe. Tests, known-answer vectors and the proof page are evidence about how the code behaves. They are not a warranty. Nothing here is legal, tax, financial or investment advice.",
    },
    { type: "h2", text: "Audit status" },
    {
      type: "p",
      text: "No independent security audit has been published. The Unaudited badge stays on every vault screen until a report is linked from this site.",
    },
    { type: "h2", text: "Quantum timelines" },
    {
      type: "p",
      text: "No one knows when, or whether, a quantum computer will break secp256k1 keys. Estimates change and may be wrong in either direction. The [Q-Day page](/docs/qday) shows sourced figures with their dates; it does not predict a date. Hash-based signatures rest on the assumption that Keccak-256 stays one-way, which could also be wrong.",
    },
    { type: "h2", text: "Robinhood Stock Tokens" },
    {
      type: "p",
      text: "Stock Tokens are issued by Robinhood Assets (Jersey) Limited, not by Qcloak. They are not offered to US persons and are restricted in several other jurisdictions. Qcloak does not offer, sell, recommend or market them; the vault only holds what you deposit.",
    },
    {
      type: "p",
      text: "Read the issuer's own disclaimer and eligibility terms in the official documentation at [docs.robinhood.com/chain](https://docs.robinhood.com/chain) before acquiring or depositing any Stock Token. Only tokens listed on the official token contracts page are treated as Robinhood Stock Tokens.",
    },
    { type: "h2", text: "The $QCLOAK token" },
    {
      type: "p",
      text: "$QCLOAK, if and when it exists, is separate from the vault. The vault does not reference it and charges no fee. Holding $QCLOAK gives no claim on vault funds, no share of anything, and no promise of any financial outcome. Do not acquire it as an investment.",
    },
    { type: "h2", text: "Privacy" },
    {
      type: "list",
      items: [
        "No analytics on this site can see wallet addresses.",
        "Security reads (your root, used keys, exit state) go from your browser directly to the chain's RPC.",
        "Bitcoin address lookups on [/scan](/scan) pass through the Qcloak API, which caches each answer for 60 seconds and keeps nothing after that.",
        "Server logs are kept to the minimum needed to run the service and do not record wallet addresses as identities.",
        "Your words and key tree stay on your device, encrypted. They are never sent to any server.",
        "Relayed cancels are, by nature, public transactions on chain.",
      ],
    },
    {
      type: "p",
      text: "RPC providers, wallet software and block explorers you use have their own privacy practices, which we do not control.",
    },
  ],
  notProtected: [
    "These terms do not change what the contracts do. The contracts are the final word on how funds move.",
    "Legal restrictions that apply to you personally. You are responsible for checking them.",
  ],
};
