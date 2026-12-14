import type { Page } from "./types";

/**
 * Step-by-step guides. Every on-chain step names the function it calls in
 * `calls`, using the Solidity signature.
 */

const openAVault: Page = {
  slug: "open-a-vault",
  title: "Open a vault",
  description:
    "Create your one-time keys, register their root, and make a first deposit.",
  blocks: [
    {
      type: "p",
      text: "Opening a vault takes three transactions at most: register your root, approve a token if needed, and deposit. Plan ten minutes, a pen and paper, and somewhere private.",
    },
    {
      type: "callout",
      tone: "warn",
      text: "The contracts are **unaudited**. Start with an amount you can afford to lose.",
    },
    {
      type: "steps",
      items: [
        {
          title: "Connect your wallet",
          body: "Open [/vault](/vault) and connect. If your wallet is on another network, the app offers a one-tap switch to Robinhood Chain.",
        },
        {
          title: "Set a device password",
          body: "This password encrypts your words on this device (scrypt, then AES-256-GCM). It is not sent anywhere and cannot be recovered.",
        },
        {
          title: "Build your key tree",
          body: "Your browser builds 1,024 one-time keys in a background worker. The progress bar counts real hash steps. Keep the tab open until it finishes.",
        },
        {
          title: "Write down 24 words",
          body: "They are shown once. Write them on paper, in order. Then confirm three of them when asked. Anyone with these words and your wallet controls the account.",
        },
        {
          title: "Download the backup file",
          body: "The file holds your words encrypted with your password. Store it apart from the paper copy.",
        },
        {
          title: "Register your root",
          body: "Your wallet sends the 32-byte root to the vault. A root can belong to one account only, once.",
          calls: "setRoot(bytes32)",
        },
        {
          title: "Approve a token (ERC-20 only)",
          body: "For WETH, USDG or a Stock Token, approve the exact amount you are about to deposit. The app never asks for an unlimited approval.",
          calls: "approve(address,uint256)",
        },
        {
          title: "Deposit",
          body: "ERC-20 tokens use `deposit`. Native ETH uses `depositNative`. The vault credits what actually arrived.",
          calls: "deposit(address,uint256)",
        },
        {
          title: "Or deposit ETH",
          body: "Send ETH with the call. The account must already have a root.",
          calls: "depositNative()",
        },
        {
          title: "Check the key meter",
          body: "The Keys tab shows 1,024 cells. None are used yet. Each fast withdrawal, rotation or cancel burns one.",
        },
      ],
    },
    { type: "h2", text: "Good habits from day one" },
    {
      type: "list",
      items: [
        "Keep the words and the wallet's own recovery phrase in different places.",
        "Look at your vault at least every two weeks. A pending exit is only dangerous if nobody notices it.",
        "Use one device and one app to sign for an account. A second signer has no shared ledger.",
      ],
    },
  ],
  notProtected: [
    "A device that is compromised while you create the key. Use a device you trust and a browser without unknown extensions.",
    "Losing both the paper words and the backup file. You would then need the 14-day exit, which closes the account.",
    "Tokens with their own transfer restrictions. Check the per-token warning before depositing.",
  ],
};

const scan: Page = {
  slug: "scan",
  title: "Scan an address",
  description:
    "Check whether an EVM or Bitcoin address has already revealed its public key, and what to do about it.",
  blocks: [
    {
      type: "p",
      text: "A quantum attack on ECDSA needs your public key. Most addresses hide it until they spend. The scanner tells you whether an address has already shown it.",
    },
    {
      type: "steps",
      items: [
        {
          title: "Paste an address",
          body: "Open [/scan](/scan). EVM addresses (`0x…`) and Bitcoin addresses (`1…`, `3…`, `bc1q…`, `bc1p…`) are detected automatically. A raw public key in hex is treated as pay-to-public-key.",
        },
        {
          title: "Read the verdict",
          body: "**Exposed**, **Hidden until spent**, or **Not applicable** (for example, a contract account has no ECDSA key of its own).",
        },
        {
          title: "Read the reasons",
          body: "Each verdict lists the facts behind it: has it sent a transaction, has it received again after spending, is it Taproot, and since when has the key been visible.",
        },
        {
          title: "Follow the fix list",
          body: "For an EVM address with funds: move them into a [Qcloak vault](/guides/open-a-vault). For Bitcoin: move to a fresh address that has never spent, and follow post-quantum proposals for Bitcoin as they develop.",
        },
      ],
    },
    { type: "h2", text: "How the facts are found" },
    {
      type: "list",
      items: [
        "EVM: a transaction count above zero means the public key is recoverable from a past signature. Balances are read on Robinhood Chain and Ethereum.",
        "Bitcoin: any spend reveals the key. Taproot addresses carry a tweaked public key in the address itself. Pay-to-public-key outputs are exposed by definition.",
        "There is no score. The page shows facts and leaves the judgement to you.",
      ],
    },
    {
      type: "p",
      text: "Bitcoin lookups go through the Qcloak API, which caches each answer for 60 seconds and stores nothing else. EVM lookups go directly from your browser to the RPC.",
    },
  ],
  notProtected: [
    "Keys exposed off chain: a signed message, a hardware wallet export, or a public key shared with a service. The scanner only sees the chain.",
    "Other addresses from the same seed. Scanning one address says nothing about its siblings.",
    "Privacy from the RPC or data provider you query. They can see the address you look up.",
  ],
};

const withdrawFresh: Page = {
  slug: "withdraw-fresh",
  title: "Withdraw to a fresh address",
  description:
    "Move funds out with a fast withdrawal to an address whose public key has never been revealed.",
  blocks: [
    {
      type: "p",
      text: "An address that has never sent a transaction keeps its public key hidden. Withdrawing there keeps funds out of reach of a key-recovery attack until that address spends. It is also the right move when you suspect your wallet key is compromised.",
    },
    {
      type: "steps",
      items: [
        {
          title: "Create a fresh address",
          body: "Make a new address in a wallet you trust. If you think your current wallet is compromised, use a new recovery phrase, not just a new account in the same wallet.",
        },
        {
          title: "Check it",
          body: "Paste it into [/scan](/scan) or the withdraw form. The form tells you if the address has never sent a transaction and warns if it matches a known exposed one.",
        },
        {
          title: "Fill in the withdrawal",
          body: "Choose the asset and amount. The recipient is shown in groups of four characters. Compare every group with your other wallet.",
        },
        {
          title: "Review and sign",
          body: "The review screen shows the digest you are about to sign. Signing burns one key for this exact token, recipient and amount.",
        },
        {
          title: "Send",
          body: "Your connected wallet sends the transaction. The stepper moves through Signed, Sent, Included and Key burned.",
          calls: "withdraw(address,address,uint256,uint32,bytes)",
        },
        {
          title: "Repeat per token",
          body: "Each token is a separate withdrawal and uses one key.",
        },
      ],
    },
    { type: "h2", text: "If the transaction does not land" },
    {
      type: "p",
      text: "A signed withdrawal that never confirmed appears in the **Signed, not confirmed** tray. The only option there is to send the exact same transaction again. That is deliberate: signing a different withdrawal with the same key would weaken it. See [WOTS+ and single-use keys](/docs/signature).",
    },
    { type: "h2", text: "After you move out" },
    {
      type: "list",
      items: [
        "Do not send from the fresh address until you need to. Its first transaction reveals its public key.",
        "If your old wallet key was compromised, open a new vault from a new wallet and stop using the old account.",
      ],
    },
  ],
  notProtected: [
    "A recipient address you do not control. The vault sends exactly where you signed.",
    "The fresh address after it spends. Its key is then exposed like any other.",
    "A compromised device that changes the recipient before you sign. Check the address on the review screen, ideally against a second device.",
  ],
};

const lockdown: Page = {
  slug: "lockdown",
  title: "Lockdown",
  description:
    "There is no lockdown switch in Qcloak. Here is why, and what to do instead when something goes wrong.",
  blocks: [
    {
      type: "p",
      text: "Qcloak has no pause, freeze or lockdown button, for you or for anyone else. This page explains why, then lists what to do in each situation where you might want one.",
    },
    { type: "h2", text: "Why there is no switch" },
    {
      type: "list",
      items: [
        "A global pause is an admin power over everyone's funds. Whoever holds it can trap them, and that key becomes the most valuable target in the system.",
        "A per-account lock would need its own authorization. If your wallet could lock the account, so could an attacker with your wallet, and they could lock you out of your own recovery path.",
        "If the one-time key could lock it, you would already have something better: the same key can fast-withdraw everything to safety.",
      ],
    },
    {
      type: "p",
      text: "So the vault relies on two facts instead: fast withdrawals need both secrets, and the wallet-only exit takes 14 days and can be cancelled. Your fastest safe action is almost always to move out.",
    },
    { type: "h2", text: "If your wallet key may be compromised" },
    {
      type: "steps",
      items: [
        {
          title: "Cancel any pending exit",
          body: "If the vault shows an exit alarm, cancel now. Use your wallet, the relay (no gas needed), or copy the calldata and send it from any funded wallet.",
          calls: "cancelExit(address,uint64,uint32,bytes)",
        },
        {
          title: "Withdraw everything to a fresh address",
          body: "One fast withdrawal per token, to an address from a new recovery phrase. See [Withdraw to a fresh address](/guides/withdraw-fresh).",
          calls: "withdraw(address,address,uint256,uint32,bytes)",
        },
        {
          title: "Open a new vault",
          body: "Use the new wallet and new words. Leave the old account empty.",
          calls: "setRoot(bytes32)",
        },
      ],
    },
    { type: "h2", text: "If your words or backup file may be exposed" },
    {
      type: "steps",
      items: [
        {
          title: "Withdraw everything",
          body: "An attacker with only the words cannot withdraw; they also need your wallet. Move funds out to a fresh address while that is still true.",
          calls: "withdraw(address,address,uint256,uint32,bytes)",
        },
        {
          title: "Start over with new words",
          body: "Rotating builds the next tree from the same words, which does not help if the words leaked. Create a new key with new words instead.",
          calls: "setRoot(bytes32)",
        },
      ],
    },
    { type: "h2", text: "If you lost your device but still have the words" },
    {
      type: "steps",
      items: [
        {
          title: "Restore",
          body: "Enter your words or upload the backup file on a new device. The app finds your current root and retires keys near the highest one used, because the old device's ledger is gone.",
        },
        {
          title: "Rotate",
          body: "Move to a fresh tree. One transaction with signatures from the old and the new tree.",
          calls: "rotateRoot(bytes32,uint32,bytes,uint32,bytes)",
        },
      ],
    },
    { type: "h2", text: "If you lost both the words and the backup file" },
    {
      type: "steps",
      items: [
        {
          title: "Request an exit",
          body: "Your wallet names a destination. The exit unlocks in 14 days.",
          calls: "requestExit(address)",
        },
        {
          title: "Execute it in the window",
          body: "Between day 14 and day 21, execute. Every token moves to the destination and the account closes for good.",
          calls: "executeExit()",
        },
        {
          title: "Claim anything that failed",
          body: "If a token refused the transfer, claim it later from the closed account.",
          calls: "claimClosed(address,address)",
        },
      ],
    },
    { type: "h2", text: "If someone keeps requesting exits" },
    {
      type: "p",
      text: "Each cancel costs one key and each request restarts the clock. Do not cancel forever. Cancel once, then withdraw everything and abandon the account.",
    },
  ],
  notProtected: [
    "An attacker who holds both your wallet and your words. There is nothing to race; move out before that happens, or treat the account as lost.",
    "Inaction. Every option above needs you, or someone you trust, to act within 14 days of an exit request.",
    "Problems outside the vault, such as a token issuer freezing a token or the chain halting.",
  ],
};

const verifyBuild: Page = {
  slug: "verify-build",
  title: "Verify the build",
  description:
    "Check that the deployed contracts are the published code and that the live verifier behaves as specified.",
  blocks: [
    {
      type: "p",
      text: "This guide takes you from the quickest check to the most independent one. Background is on [Verify it yourself](/docs/verify).",
    },
    {
      type: "steps",
      items: [
        {
          title: "Compare addresses",
          body: "Open [/contracts](/contracts). Each address links to the block explorer. Confirm the source is verified there and the addresses match `deployments/<chainId>.json` in the repository.",
        },
        {
          title: "Read the live settings",
          body: "[/proof](/proof) reads the router's admin and scheme addresses and the vault's fixed verifier at the current block.",
          calls: "verifier()",
        },
        {
          title: "Run the 28 vectors",
          body: "The page sends each vector to the verifier with `eth_call`. Expect 14 accepted and 14 rejected. Anything shown as unavailable is not a pass; run again or use another RPC.",
          calls: "verify(bytes32,bytes32,uint32,bytes)",
        },
        {
          title: "Check the code hashes",
          body: "The page hashes each contract's bytecode and compares it with the published build hashes. Every row should say match.",
        },
        {
          title: "Use the offline file",
          body: "Download the file from [/offline](/offline). Run `sha256sum` (or `shasum -a 256`) on it and compare with the hash on the page. Open it from disk, paste an RPC URL you trust, and run the same checks.",
        },
        {
          title: "Build from source",
          body: "Check out the commit recorded in the deployment file, run `forge build` and `forge test` in `packages/contracts`, and compare the compiled bytecode with the chain. The [docs page](/docs/verify) lists the commands.",
        },
      ],
    },
  ],
  notProtected: [
    "Bugs that compile to the right bytecode. A matching hash proves sameness, not correctness.",
    "An RPC that lies. Compare results from two independent endpoints if it matters to you.",
    "The website's JavaScript. These checks cover the contracts; the offline file covers the checks themselves.",
  ],
};

export const guides: Page[] = [openAVault, scan, withdrawFresh, lockdown, verifyBuild];
