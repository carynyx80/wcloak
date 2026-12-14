import type { Page } from "./types";

/**
 * Long-form documentation. Each page cites contract symbols; the build script
 * resolves `symbol` to a file:line in packages/contracts/src so citations
 * never drift. Gas figures are never written here: they live on /proof#gas
 * and in docs/measurements.json. Quantum figures live in the sourced config
 * shown by the Q-Day meter.
 */

export const docsIntro: Page = {
  slug: "",
  title: "Docs",
  description:
    "How Qcloak works, what it defends against, and how to check every claim yourself.",
  blocks: [
    {
      type: "p",
      text: "Qcloak is a non-custodial vault on Robinhood Chain. Moving coins out quickly needs two things at once: your normal wallet and a one-time hash-based signature made on your device. Either one alone moves nothing.",
    },
    {
      type: "p",
      text: "These pages explain the design in plain terms. Every claim points at the contract line that enforces it, or at a check you can run in your own browser.",
    },
    {
      type: "callout",
      tone: "warn",
      text: "The contracts are **unaudited**. Read the [risk notice](/legal) before you deposit anything you cannot afford to lose.",
    },
    { type: "h2", text: "Pages" },
    {
      type: "list",
      items: [
        "[Threat model](/docs/threat-model): who can do what, with which key, and how fast.",
        "[WOTS+ and single-use keys](/docs/signature): how the one-time signature works and why each key signs once.",
        "[The vault contract](/docs/vault): storage, rules, and the limits of the owner.",
        "[Withdrawals and exits](/docs/withdrawal): the fast path, the 14-day exit, and the exit state machine.",
        "[Q-Day](/docs/qday): what a large quantum computer changes, and what it does not.",
        "[Verify it yourself](/docs/verify): the proof page, the offline file, and build hashes.",
      ],
    },
    { type: "h2", text: "Where to start" },
    {
      type: "p",
      text: "If you want to use the vault, start with the [Open a vault](/guides/open-a-vault) guide. If you want to decide whether to trust it, start with the [threat model](/docs/threat-model) and then [verify the build](/guides/verify-build).",
    },
  ],
  notProtected: [
    "Documentation describes intent. The deployed bytecode is what runs. Use [/proof](/proof) and [/contracts](/contracts) to compare the two.",
    "No page here is legal, tax or investment advice.",
  ],
};

const threatModel: Page = {
  slug: "threat-model",
  title: "Threat model",
  description:
    "Who can move funds in a Qcloak vault, with which secrets, and on what timeline.",
  blocks: [
    {
      type: "p",
      text: "A Qcloak account has two secrets. The **wallet key** is your ordinary secp256k1 key; it sends transactions. The **key file** is a 24-word recovery phrase (stored encrypted on your device) that derives 1,024 one-time WOTS+ keys. The vault stores only a 32-byte root that commits to all 1,024 public keys.",
    },
    {
      type: "p",
      text: "The design goal is narrow and testable: someone who holds only your wallet key, whether stolen today or derived by a quantum computer later, gets one slow, public, cancellable move and nothing else.",
    },
    { type: "h2", text: "What each secret can do" },
    {
      type: "list",
      items: [
        "**Wallet key only.** Cannot withdraw: `withdraw` checks a one-time signature over the exact token, recipient and amount. Cannot rotate: `rotateRoot` needs signatures from both the old and the new tree. Can call `requestExit`, which starts a 14-day lock. Anyone holding the key file can cancel it during that time.",
        "**Key file only.** Cannot withdraw, rotate or exit: those calls credit and debit `msg.sender`, which must be your wallet. Can cancel exits, because a cancel is authorized by the one-time signature alone. Can also burn unused keys by signing cancels, which is a nuisance, not a loss of funds.",
        "**Both.** Full control, exactly like a wallet today. Keep the words and the wallet apart.",
        "**Neither.** Nothing. No admin, relay or Qcloak server can move a user balance.",
      ],
    },
    { type: "h2", text: "Who else has any power" },
    {
      type: "list",
      items: [
        "**Vault owner.** Can only call `sweepSurplus`, which moves tokens held by the vault above the sum of all user balances (things sent there by mistake). It cannot touch any recorded balance.",
        "**Router admin.** Can repoint the verifier router's schemes. The vault never reads the router; it calls a verifier address fixed at deployment.",
        "**Relay operator.** Submits `cancelExit` only. It can refuse to relay, or be slow, but it cannot change where funds go. If its own wallet key is broken, the attacker gets the relay's gas money, never user coins.",
        "**The web app.** Generates your key in the browser. A tampered app could leak your words at creation time. See what this does not protect against, below.",
      ],
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function withdraw(",
      note: "Fast withdrawal: wallet as `msg.sender` plus a one-time signature over token, recipient and amount.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function _consume(",
      note: "Every one-time key is checked, marked used, then verified. A used key is refused forever, for every action.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "address public immutable owner",
      note: "The owner is fixed at deployment and is only checked inside `sweepSurplus`.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "IWotsVerifier public immutable verifier",
      note: "The vault's verifier cannot be changed after deployment.",
    },
    { type: "h2", text: "A wallet-only attacker, step by step" },
    {
      type: "steps",
      items: [
        {
          title: "They call requestExit",
          body: "The exit is recorded on chain with an `ExitRequested` event. It unlocks after 14 days.",
          calls: "requestExit(address)",
        },
        {
          title: "You see it",
          body: "The vault screen shows a full-width alarm when an exit is pending and this device holds the key.",
        },
        {
          title: "You cancel it",
          body: "Sign a cancel with one unused key. Send it from your wallet, through the relay, or from any funded wallet as raw calldata.",
          calls: "cancelExit(address,uint64,uint32,bytes)",
        },
        {
          title: "You move out",
          body: "Your wallet key is compromised, so withdraw everything to a fresh address and open a new account. See [Withdraw to a fresh address](/guides/withdraw-fresh).",
          calls: "withdraw(address,address,uint256,uint32,bytes)",
        },
      ],
    },
    {
      type: "p",
      text: "If you do nothing for 14 days, the attacker can execute the exit in the following 7 days. That pays every token to the address they chose and closes the account. The exit is a recovery path for people who lost their key file, so it cannot be turned off; it can only be watched and cancelled.",
    },
    { type: "h2", text: "Signatures in the mempool" },
    {
      type: "p",
      text: "A withdrawal broadcasts its one-time signature before it is included. Anyone can copy it. The copy is useless for anything else: the signed digest fixes the token, recipient, amount, account, root, leaf, vault and chain. Replaying it can only send the same funds to the same recipient.",
    },
    {
      type: "p",
      text: "A single revealed signature does not let anyone sign a different message with that key. Two different signatures from the same key would. That is why the app keeps a signing ledger and will only ever resend the exact same transaction for a key that has left the device. Details are on [WOTS+ and single-use keys](/docs/signature).",
    },
    { type: "h2", text: "Assumptions" },
    {
      type: "list",
      items: [
        "Keccak-256 behaves like a one-way function. The one-time signature relies on nothing else.",
        "Robinhood Chain orders and includes transactions honestly, including during the 14-day exit window.",
        "Your device was not compromised when the key was created, and the browser's random number generator is sound.",
        "You check your vault, or the chain, at least once every 14 days while you hold funds.",
      ],
    },
  ],
  notProtected: [
    "Someone who has both your wallet key and your 24 words (or your backup file and its password). They control the account fully.",
    "A compromised device or a tampered web app at the moment you create or use the key. Malware that reads your words or signs a different recipient defeats any wallet design.",
    "Not noticing a pending exit for 14 days. The exit is public and cancellable, but only if someone cancels it.",
    "Failures of Robinhood Chain itself: sequencer downtime, censorship, or a break in the chain's own infrastructure keys.",
    "Bugs in the contracts. They are unaudited.",
    "Assets outside the vault, including funds in your ordinary wallet, and the tokens' own issuers or contracts (a token can block or pause its own transfers).",
  ],
};

const signature: Page = {
  slug: "signature",
  title: "WOTS+ and single-use keys",
  description:
    "How Qcloak's hash-based one-time signature works, and why every key may sign exactly one message.",
  blocks: [
    {
      type: "p",
      text: "Qcloak signs vault actions with WOTS+, a Winternitz one-time signature built only from a hash function, here Keccak-256. There is no curve and no number theory to attack. Its security rests on one assumption: you cannot run the hash backwards.",
    },
    { type: "h2", text: "A chain of hashes" },
    {
      type: "p",
      text: "Take a random 32-byte secret and hash it 15 times in a row. You get a chain of 16 values. The last value is public. Anyone can walk forward along the chain by hashing. Nobody can walk backward.",
    },
    {
      type: "p",
      text: "To sign one hex digit `d` (0 to 15), reveal the value after `d` steps. A verifier hashes it `15 − d` more times and checks that it lands on the public end. Revealing an early step proves you knew the secret without giving it away.",
    },
    { type: "h2", text: "From one digit to a whole message" },
    {
      type: "list",
      items: [
        "The message is a 32-byte digest, read as 64 hex digits. Each digit gets its own chain.",
        "Three more chains carry a **checksum**: the sum of `15 − d` over all 64 digits. If any message digit goes up, the checksum goes down.",
        "That makes 67 chains per key. A signature reveals one value from each: 67 × 32 bytes.",
      ],
    },
    { type: "h2", text: "Why one signature is safe" },
    {
      type: "p",
      text: "After one signature, an observer can compute any later step of any chain. To forge a different message they would need to raise some message digit, which they can, but raising a digit lowers the checksum, and lowering a checksum digit needs an earlier step of a checksum chain. That step was never revealed, and the hash cannot be reversed. So a single signature gives a forger nothing to work with.",
    },
    { type: "h2", text: "Why a second signature is dangerous" },
    {
      type: "p",
      text: "Sign two different digests with the same key and each chain is now exposed from the lower of the two digits onward. The checksum chains are exposed lower too. An attacker can then search for a new digest whose every digit, checksum included, sits at or above what was revealed. In a vault withdrawal they choose the recipient, so they can try recipients until one fits.",
    },
    {
      type: "callout",
      tone: "warn",
      text: "**A key must never sign two different digests, on chain or off.** Signing the same digest twice is harmless; it produces the identical signature.",
    },
    { type: "h2", text: "1,024 keys behind one root" },
    {
      type: "p",
      text: "Your device derives 1,024 one-time keys from your 24 words and arranges their public keys as the leaves of a Merkle tree of height 10. The vault stores only the 32-byte root. A signature carries its leaf number and the 10 sibling hashes needed to rebuild the path to the root, so the full signature is 2,500 bytes: 4 for the leaf, 32 for the public seed, 2,144 for the chain values and 320 for the path.",
    },
    {
      type: "p",
      text: "Every hash call mixes in a 32-byte address field that says which leaf, chain, step, tree height or index it belongs to, plus a public seed. No two hash calls anywhere share an input domain. The public seed is committed into the stored root, which is why it can travel inside the signature safely.",
    },
    {
      type: "p",
      text: "Keys are bound to a context: chain id, vault address and an epoch number that rises with each rotation. The same 24 words give unrelated trees on another chain, another vault, or after a rotation.",
    },
    {
      type: "cite",
      file: "WotsVerifier.sol",
      symbol: "function verify(bytes32 digest, bytes32 root",
      note: "Rebuilds the 67 chain ends, the leaf, the path and the root. Malformed input returns false; it never reverts.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function _consume(",
      note: "The vault marks a (root, leaf) pair used before calling the verifier, and refuses it forever after.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "event KeyUsed(",
      note: "Every accepted key is logged with the action it authorized.",
    },
    { type: "h2", text: "How the app keeps you to one signature per key" },
    {
      type: "list",
      items: [
        "**Ledger.** Before a signature leaves the worker, the app writes the leaf and digest to a local ledger. A request to sign a different digest with a recorded leaf is refused.",
        "**Leaf picking.** The next key is the lowest leaf that is unused on chain and absent from the ledger.",
        "**Signed, not confirmed.** If a signed transaction never lands, it stays in a tray. The only action allowed is to send the exact same transaction again.",
        "**Restore.** On a new device there is no ledger. The app retires every leaf up to the highest used on chain plus 16, then asks you to rotate to a fresh tree.",
      ],
    },
    {
      type: "p",
      text: "The tree takes about a million hash steps to build, so it runs in a Web Worker with a real progress count. Your words are encrypted at rest with a password-derived key (scrypt, then AES-256-GCM).",
    },
  ],
  notProtected: [
    "Signing outside the app. A second tool that signs with the same words and no shared ledger can sign two digests under one leaf. Use one signer per account.",
    "Restoring on a new device without the retire-and-rotate step. The +16 margin covers keys that were signed but never landed; it cannot know about signatures made elsewhere.",
    "A weak device password on an exposed backup file. scrypt slows guessing; it does not stop it.",
    "A future break of Keccak-256 itself. Grover's algorithm gives at most a square-root speedup on hash preimages, which 256-bit outputs are sized to absorb, but no one can rule out new cryptanalysis.",
  ],
};

const vault: Page = {
  slug: "vault",
  title: "The vault contract",
  description:
    "What QcloakVault stores, what each function checks, and what nobody, including the deployer, can change.",
  blocks: [
    {
      type: "p",
      text: "QcloakVault is a single immutable contract. It has no proxy, no `delegatecall`, no `selfdestruct`, no pause and no upgrade path. The code at its address is the code that will always run there.",
    },
    { type: "h2", text: "What it stores" },
    {
      type: "list",
      items: [
        "`rootOf`: each account's current root. Zero means no root.",
        "`rootOwner`: the one account that ever registered a given root. A root can belong to one account, once.",
        "`rootRetired`: roots replaced by rotation or closed by an exit. They can never be registered again.",
        "A 1,024-bit used-key bitmap per root.",
        "`balanceOf`: per account, per token. `totalHeld`: the sum of all balances per token.",
        "`pendingExit` and `exitNonce` per account, and `closed` for accounts that executed an exit.",
      ],
    },
    { type: "h2", text: "Opening and funding an account" },
    {
      type: "p",
      text: "`setRoot` registers your first root. It refuses a zero root, a closed account, an account that already has a root, and any root that was ever registered or retired.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function setRoot(",
    },
    {
      type: "p",
      text: "Deposits are only into your own account, and only once it has a root, so funds never sit unprotected. For ERC-20 tokens the vault credits what actually arrived (the balance after minus the balance before), so fee-on-transfer tokens are credited correctly. An account can hold at most 32 different tokens.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function deposit(",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function depositNative(",
    },
    {
      type: "p",
      text: "There is no deposit-for-someone-else. Otherwise anyone could fill an account's 32 token slots with junk tokens built to fail on transfer and make exits harder.",
    },
    { type: "h2", text: "Rotation" },
    {
      type: "p",
      text: "`rotateRoot` replaces your root in one transaction: your wallet, a signature from the old tree and a signature from the new tree, both over the same rotation digest. The old root is retired. Any pending exit is cleared, since you just proved you hold the keys twice. Rotate when your key meter runs low, or after restoring on a new device.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function rotateRoot(",
    },
    { type: "h2", text: "The owner's only power" },
    {
      type: "p",
      text: "The owner address is set at deployment. It can call one function, `sweepSurplus`, which sends out the part of the vault's token balance above `totalHeld`: tokens sent to the contract directly by mistake, or ETH forced in. It cannot lower any user balance. A test invariant checks that no sequence of owner calls ever does.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function sweepSurplus(",
    },
    { type: "h2", text: "The verifier and the router" },
    {
      type: "p",
      text: "The vault calls a WOTS+ verifier whose address is fixed at deployment. Separately, a verifier router maps scheme numbers (1 for ECDSA, 2 for WOTS+) to verifier contracts for other apps to use. The router has an admin who can change those mappings. The vault never reads the router, so the router admin has no power over vault funds. [/contracts](/contracts) shows both side by side.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "IWotsVerifier public immutable verifier",
    },
    {
      type: "cite",
      file: "QcloakVerifierRouter.sol",
      symbol: "function setVerifier(",
      note: "Admin-only. Affects the router's lookups, not the vault.",
    },
    {
      type: "p",
      text: "A third contract, QcloakKeys, is a public directory where an account can announce its current root so other apps can find it. It is informational. The vault never reads it.",
    },
    {
      type: "cite",
      file: "QcloakKeys.sol",
      symbol: "function announce(",
    },
    { type: "h2", text: "Tokens" },
    {
      type: "list",
      items: [
        "Native ETH, WETH and USDG are supported first-class.",
        "Robinhood Stock Tokens keep a fixed raw balance; corporate actions change a display multiplier (`uiMultiplier()`). The vault accounts in raw units, so its books stay exact. The app multiplies for display only.",
        "Rebasing tokens, whose balances change on their own, are not supported. The app warns about them.",
        "The vault charges no fee and does not reference the $QCLOAK token.",
      ],
    },
  ],
  notProtected: [
    "Token-level controls. A token contract can pause, block or restrict its own transfers, and Stock Tokens may carry transfer restrictions. The vault cannot override them; a payout of such a token can revert or fail.",
    "Rebasing tokens. Balances that change without a transfer will not match the vault's records.",
    "Contract bugs. The vault is tested extensively but not audited.",
    "Mistaken deposits sent directly to the contract address without calling a deposit function. Those count as surplus, which the owner can sweep.",
  ],
};

const withdrawal: Page = {
  slug: "withdrawal",
  title: "Withdrawals and exits",
  description:
    "The fast path (wallet plus one-time key), the 14-day wallet-only exit, and how the two interact.",
  blocks: [
    {
      type: "p",
      text: "There are two ways out of a Qcloak vault. The **fast withdrawal** needs your wallet and one unused one-time key, and settles in one transaction. The **exit** needs only your wallet, takes 14 days, and closes the account.",
    },
    { type: "h2", text: "Fast withdrawal" },
    {
      type: "p",
      text: "Your device builds a digest from the chain id, the vault address, your account, your current root, the token, the recipient, the amount and the leaf number. It signs that digest with the chosen leaf. Your wallet sends `withdraw` with the signature attached.",
    },
    {
      type: "steps",
      items: [
        {
          title: "Signed",
          body: "The signature is made in a worker and recorded in the local ledger first.",
        },
        {
          title: "Sent",
          body: "Your wallet broadcasts the transaction. `msg.sender` must be the account.",
          calls: "withdraw(address,address,uint256,uint32,bytes)",
        },
        {
          title: "Included",
          body: "The vault checks the balance, marks the leaf used, verifies the signature and transfers the funds.",
        },
        {
          title: "Key burned",
          body: "A `KeyUsed` event confirms the leaf can never be used again.",
        },
      ],
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function withdraw(",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function withdrawDigest(",
      note: "A public view, so you can recompute the digest the vault expects.",
    },
    { type: "h2", text: "Exit with only your wallet" },
    {
      type: "p",
      text: "If you lose your key file and words, your wallet alone can call `requestExit(to)`. The exit unlocks after 14 days and can be executed for 7 days after that. Executing it sends every token balance to `to`, retires the root and closes the account.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "uint64 public constant EXIT_DELAY",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "uint64 public constant EXIT_WINDOW",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function requestExit(",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function executeExit(",
    },
    { type: "h2", text: "The exit state machine" },
    {
      type: "code",
      lang: "text",
      code: [
        "NONE    --requestExit-->              LOCKED  (unlocks at t+14d, expires at t+21d)",
        "LOCKED  --requestExit-->              LOCKED  (new nonce, clock restarts)",
        "LOCKED  --cancelExit (nonce matches)--> NONE",
        "LOCKED  --rotateRoot-->               NONE",
        "LOCKED  --time reaches unlock-->      OPEN",
        "OPEN    --executeExit-->              CLOSED  (account closed, root retired)",
        "OPEN    --cancelExit / rotateRoot-->  NONE",
        "OPEN    --requestExit-->              LOCKED  (new nonce, clock restarts)",
        "OPEN    --time reaches expiry-->      EXPIRED (acts as NONE; a new request is allowed)",
        "any     --cancelExit (stale nonce)--> unchanged, the leaf is still burned",
        "CLOSED: only claimClosed is allowed",
      ].join("\n"),
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function exitState(",
      note: "Returns 0 NONE, 1 LOCKED, 2 OPEN or 3 EXPIRED with the pending exit.",
    },
    { type: "h2", text: "Why an executed exit closes the account" },
    {
      type: "p",
      text: "Suppose an exit moved only part of the funds and then let the wallet set a new root. An attacker with only your wallet key who got one exit through could then register a tree of their own and drain the rest at once with fast withdrawals. Closing the account after any executed exit removes that path. A closed account can never set a root or deposit again.",
    },
    {
      type: "p",
      text: "If you lost your key file and used the exit honestly, open a new vault from a new wallet address. That is the intended way back in.",
    },
    {
      type: "p",
      text: "Exit payouts are attempted token by token. If one token refuses the transfer, its balance stays in the vault and an `ExitTransfer` event records the failure; the other tokens still move. The closed account can retry with `claimClosed` later.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function claimClosed(",
    },
    { type: "h2", text: "Why anyone may call cancelExit" },
    {
      type: "p",
      text: "A cancel is authorized by a one-time signature over the account, its root and the exit nonce. The signature is the permission; the sender adds nothing. So a cancel can be sent by your own wallet, by the Qcloak relay, or by any friend's funded wallet using calldata you copy. This matters most when your wallet key is the thing that was compromised, or when you hold no ETH for gas.",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function cancelExit(",
    },
    {
      type: "p",
      text: "A cancel always burns its leaf, even if the nonce is stale and nothing was pending. That keeps the rule simple: a key is used once, whatever happens.",
    },
    { type: "h2", text: "What the relay can and cannot do" },
    {
      type: "list",
      items: [
        "It submits `cancelExit` and nothing else. The signature fixes the account and nonce, so the relay cannot redirect anything.",
        "It never relays `withdraw` or `rotateRoot`. Those require your wallet as the sender.",
        "It simulates each cancel before sending, caps its fee, and applies per-account and global rate limits.",
        "It runs on a small ETH float. Its own transactions are signed with an ordinary ECDSA key. A quantum attacker could take that float, never user coins.",
        "Its float and health are shown on [/status](/status). If it is down, cancel from any wallet instead.",
      ],
    },
    { type: "h2", text: "Repeated exit requests" },
    {
      type: "p",
      text: "Each new request restarts the 14-day clock, and each cancel costs one key. An attacker holding your wallet key could keep requesting. Do not answer that by cancelling forever: cancel once, then fast-withdraw everything to an address the attacker does not control. See [Withdraw to a fresh address](/guides/withdraw-fresh).",
    },
  ],
  notProtected: [
    "An exit nobody cancels. After 14 days, whoever requested it can execute it within the next 7 days.",
    "A relay that is offline, out of funds or rate-limited. You can always cancel from any funded wallet instead.",
    "Tokens whose own contracts refuse a transfer. Their balance stays claimable, but the vault cannot force the token to move.",
    "Withdrawing to the wrong address. The vault sends exactly where you signed. Check the recipient on the review screen.",
  ],
};

const qday: Page = {
  slug: "qday",
  title: "Q-Day",
  description:
    "What a large quantum computer would break, what it would not, and how to read the distance meter.",
  blocks: [
    {
      type: "p",
      text: "Q-Day is shorthand for the day a quantum computer can derive a secp256k1 private key from its public key. Nobody knows when that will be. Qcloak is built so that you do not have to guess.",
    },
    { type: "h2", text: "Why wallet keys are exposed" },
    {
      type: "p",
      text: "Every EVM wallet signs with ECDSA over secp256k1. Your address is a hash of your public key, so the public key stays hidden until you send your first transaction. After that, anyone can recover it from the signature. Shor's algorithm, run on a large enough fault-tolerant quantum computer, turns that public key into the private key.",
    },
    {
      type: "p",
      text: "So an address that has never sent a transaction is in a better position than one that has. [/scan](/scan) shows which group an address is in.",
    },
    { type: "h2", text: "Why hash-based keys hold" },
    {
      type: "p",
      text: "Shor's algorithm attacks the structure inside elliptic curves and factoring. A hash function has no such structure. The best known quantum attack on a hash preimage is Grover's search, which gives at most a square-root speedup. A 256-bit hash is sized to absorb that.",
    },
    {
      type: "p",
      text: "Qcloak's one-time signatures use only Keccak-256. A quantum computer that breaks your wallet key still cannot produce the second signature the vault requires.",
    },
    { type: "h2", text: "A distance, not a date" },
    {
      type: "p",
      text: "The [Q-Day meter](/#when) compares published estimates of the physical qubits needed to break one secp256k1 key with the largest machines reported today. It shows that gap on a log scale. Each figure links to its primary source and shows the date it was read. We do not convert the gap into a year, because progress is not smooth and estimates keep changing.",
    },
    {
      type: "callout",
      tone: "info",
      text: "Figures on the meter come from the sourced list in the site config. If a figure has no primary source, it is not shown.",
    },
    { type: "h2", text: "What Qcloak does about it" },
    {
      type: "list",
      items: [
        "Fast withdrawals need a one-time hash-based signature, so a broken wallet key alone moves nothing quickly.",
        "The only wallet-only path is a 14-day exit that anyone holding your key can cancel.",
        "Withdrawing to a never-used address keeps the recipient's public key hidden until it spends.",
      ],
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function withdraw(",
    },
    {
      type: "cite",
      file: "QcloakVault.sol",
      symbol: "function cancelExit(",
    },
  ],
  notProtected: [
    "Funds outside the vault. Your ordinary wallet balance is as exposed as it was before.",
    "The chain itself. Robinhood Chain, its bridge and its sequencer use ECDSA keys of their own. If those are broken, the vault's rules may not be enforced as written.",
    "Token issuers and their contracts, including any admin keys they hold.",
    "Your recipient after the funds arrive. Once a fresh address spends, its public key is exposed too.",
    "Timing. Nobody can say when Q-Day comes, and estimates in either direction may be wrong.",
  ],
};

const verify: Page = {
  slug: "verify",
  title: "Verify it yourself",
  description:
    "Check the live verifier, the deployed bytecode and the offline file without trusting Qcloak's servers.",
  blocks: [
    {
      type: "p",
      text: "You should not have to take this site's word for anything. Three tools let you check the important claims from your own browser, or with no Qcloak server involved at all.",
    },
    { type: "h2", text: "The proof page" },
    {
      type: "p",
      text: "[/proof](/proof) reads the current block, the router's admin and scheme addresses, and the vault's fixed verifier at that block. It then runs 28 known-answer vectors through the live verifier with `eth_call`: 14 valid signatures and 14 copies with a single bit flipped in a different place each time. Every valid one must pass and every altered one must fail.",
    },
    {
      type: "list",
      items: [
        "A row the RPC refuses shows as **unavailable**, never as a pass.",
        "The [gas estimate](/proof#gas) is a live `eth_estimateGas` for one verify call, shown with its block. Measured figures from the test suite are in `docs/measurements.json`.",
        "Code hashes: the page fetches each contract's bytecode, hashes it, and compares it with the published build hashes.",
        "Run again uses a fresh block. Results are never stored. You can paste your own RPC URL.",
      ],
    },
    {
      type: "cite",
      file: "WotsVerifier.sol",
      symbol: "function verify(bytes32 digest, bytes32 root",
    },
    {
      type: "cite",
      file: "QcloakVerifierRouter.sol",
      symbol: "function verify(",
      note: "The router's lookup. The vault does not use it.",
    },
    {
      type: "callout",
      tone: "info",
      text: "What the proof is worth: it shows the deployed verifier accepts and rejects these 28 inputs, and that the bytecode matches a published build. It does not prove the code is free of bugs. The router admin can repoint the router at any time; the vault's verifier cannot change.",
    },
    { type: "h2", text: "The offline file" },
    {
      type: "p",
      text: "[/offline](/offline) links a single HTML file that contains the same 28 vectors, the build hashes, the addresses and a small Keccak implementation. It makes no network request except to the RPC URL you type. Check its SHA-256 against the value on the page, open it from disk, and run the same checks.",
    },
    { type: "h2", text: "Build hashes" },
    {
      type: "p",
      text: "For each contract, the published hash is the Keccak-256 of the runtime bytecode read at a recorded block. Contracts with `immutable` values (the vault stores its verifier and owner this way) have those bytes masked before hashing, using the positions the compiler reports. That lets an independent build match without knowing the deployment arguments.",
    },
    { type: "h2", text: "Reproduce it from source" },
    {
      type: "code",
      lang: "sh",
      code: [
        "# check out the commit recorded in deployments/<chainId>.json",
        "git checkout <commit>",
        "cd packages/contracts",
        "forge build",
        "forge test",
        "",
        "# raw bytecode hash (matches directly for contracts without immutables)",
        "cast code <address> --rpc-url <your-rpc> | cast keccak",
      ].join("\n"),
    },
    {
      type: "p",
      text: "The signature scheme is implemented three times, in Solidity, TypeScript and Python, from one written spec. All three must agree on the same known-answer files in `kat/`, and CI fails if regenerating them changes a byte. You can run any of the three suites yourself.",
    },
    {
      type: "p",
      text: "The step-by-step version is in the [Verify the build](/guides/verify-build) guide.",
    },
  ],
  notProtected: [
    "Bugs that the vectors do not exercise. Passing 28 vectors is evidence, not a proof of correctness.",
    "A dishonest RPC. If the endpoint lies about bytecode or call results, the checks are only as good as it is. Use an RPC you trust, or compare two.",
    "The web app you are using to read this. Hash checks cover the contracts, not the JavaScript served to your browser. The offline file narrows that gap but you still have to obtain it once.",
    "Anything about the router's future state. It reflects the admin's choices at the block you checked.",
  ],
};

export const docsPages: Page[] = [threatModel, signature, vault, withdrawal, qday, verify];
