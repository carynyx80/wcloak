# $QCLOAK utility: build spec (interfaces are a contract between agents)

Principle: the vault never references the token and charges no fee. Every use below lives outside the vault.
No yield, no staking rewards, no profit language. Token spent on services is burned.
The token address is not known yet (launch venue is the owner's decision). Everything must work once
`QCLOAK_TOKEN_ADDRESS` / `NEXT_PUBLIC_TOKEN_ADDRESS` and the credits/tipjar addresses are set, and show an honest
"not launched yet" state before that.

## Products (uint8 ids, fixed)
| id | Product | Unit | What the unit buys |
|---|---|---|---|
| 1 | EXIT_WATCH | 30 days | Alerts (webhook, Telegram, email) when `ExitRequested` fires for the beneficiary account. |
| 2 | RELAY_PRIORITY | 30 days | Relay jobs for this account skip the per account hourly limit and go to the front of the queue. Still only `cancelExit`. |
| 3 | SCAN_WATCH_SLOT | 30 days | One watched address (Bitcoin or EVM) re-checked every 10 minutes; alert when its exposure verdict changes. |

Prices are per unit in token wei, set on chain by the credits owner (0 = product disabled). Nothing in the repo
invents a price: the UI reads `priceOf(product)` from chain.

## Contracts (packages/contracts/src/token/)

### QcloakToken (only used if the owner self launches; a launchpad may create the token instead)
Standard ERC-20 (OpenZeppelin v5 ERC20 + ERC20Burnable), name "Qcloak", symbol "QCLOAK", 18 decimals, fixed supply
minted once to a constructor `recipient`, no owner, no mint, no tax, no blacklist, no pause.
`constructor(address recipient, uint256 supply)`.

### IBurnableToken
`function burn(uint256 amount) external; function burnFrom(address account, uint256 amount) external;` plus IERC20.
If the launched token has no `burn`, credits send tokens to `0x000000000000000000000000000000000000dEaD` instead
(constructor flag `burnMode`: 0 = burn(), 1 = dead address). Tracked as burned either way.

### QcloakCredits
```solidity
constructor(address token, address owner, uint8 burnMode);
event PriceSet(uint8 indexed product, uint256 pricePerUnit);
event CreditsPurchased(address indexed buyer, address indexed beneficiary, uint8 indexed product, uint32 units, uint256 amount, uint64 validFrom, uint64 validUntil);
event OwnerTransferStarted(address indexed to); event OwnerTransferred(address indexed from, address indexed to);
error UnknownProduct(uint8 product); error ProductDisabled(uint8 product); error ZeroUnits(); error ZeroAddress(); error NotOwner(); error NotPendingOwner();
uint64 public constant UNIT = 30 days;
function priceOf(uint8 product) external view returns (uint256);
function setPrice(uint8 product, uint256 pricePerUnit) external; // owner only; product in {1,2,3}
function buy(uint8 product, uint32 units, address beneficiary) external returns (uint64 validUntil); // pulls price*units with SafeERC20, burns, extends paidUntil
function paidUntil(address account, uint8 product) external view returns (uint64); // entitlement: active iff block.timestamp < paidUntil
function totalBurned() external view returns (uint256);
function transferOwnership(address to) external; function acceptOwnership() external; // two step
```
Extension rule: `validFrom = max(now, paidUntil)`, `paidUntil = validFrom + units*UNIT`. Anyone can buy for any
beneficiary (gifting). No refunds, no withdraw function (tokens are burned in the same call; the contract never holds a balance).

### QcloakTipJar (relay tips → bounded buyback and burn, venue agnostic)
```solidity
interface ISwapAdapter { function swapExactETHForToken(address token, uint256 minOut, address recipient) external payable returns (uint256 out); }
constructor(address token, address adapter, address keeper, uint256 maxEthPerBuyback, uint64 minInterval, uint8 burnMode);
event Tipped(address indexed from, address indexed forAccount, uint256 amount);
event BuybackBurned(uint256 ethIn, uint256 tokenOut, uint256 minOut);
event KeeperSet(address indexed keeper);
error ZeroAddress(); error ZeroAmount(); error NotKeeper(); error InvalidBurnMode(uint8);
error AmountTooLarge(uint256 ethIn, uint256 maxEthPerBuyback); error InsufficientBalance(uint256 ethIn, uint256 balance);
error TooSoon(uint256 nextAllowedAt); error InsufficientOutput(uint256 tokenOut, uint256 minOut);
function tip(address forAccount) external payable; receive() external payable; // emits Tipped; zero value reverts
function buybackAndBurn(uint256 ethIn, uint256 minOut) external; // keeper only; 0 < ethIn <= maxEthPerBuyback; ethIn <= balance; >= minInterval since the last buyback (first one is free); sends ethIn into adapter.swapExactETHForToken(token, minOut, this); measures the token balance delta; reverts InsufficientOutput if delta < minOut or delta == 0; burns exactly the delta
function setKeeper(address) external; // keeper may hand over to a new non zero keeper; no other admin
// views: token, adapter, keeper, maxEthPerBuyback, minInterval, burnMode, lastBuybackAt, totalBurned, DEAD
```
The bounds (keeper only, max per call, min interval, minOut) live in the jar and are checked against the tokens that
actually arrived, so a faulty adapter can make a buyback revert but cannot make it pass with less than `minOut`.
The adapter is immutable; a new venue means a new adapter and a new jar. No function sends ETH anywhere except into
the adapter's swap; there is no withdraw.

Adapters (packages/contracts/src/token/adapters/):
- `UniswapV3Adapter(address weth, address swapRouter, uint24 poolFee)`: wraps `msg.value` into WETH and calls
  SwapRouter02 `exactInputSingle` (WETH → token, recipient as given, `amountOutMinimum = minOut`, no price limit).
  Stateless, no owner, keeps no balance between calls. Fits Pons V1 launches (Uniswap V3 pool vs WETH from block 1).
- Later, without changing the jar: a Uniswap V4 adapter (Pons V2 after graduation) or a bonding curve adapter.

Launch venue: the owner launches on Pons (ponsfamily.com, Robinhood Chain) **[VERIFY factory, pool and router
addresses]**. The Pons factory deploys its own fixed supply ERC-20, so `QcloakToken` is not deployed on that path, and
the token may lack `burn()`: `script/DeployToken.s.sol` auto detects (`TOKEN_BURN_MODE=auto`, default: burnMode 0 only
if a simulated `burn(0)` succeeds and emits `Transfer(caller, 0x0, 0)`, else 1) or takes `TOKEN_BURN_MODE` explicitly
(an explicit 0 is refused if the probe fails). Until the venue is verified the tip jar is not deployed and tips are
not offered.

Tests: unit + fuzz + a mock router; token-without-burn path (dead address); invariants: credits contract balance is
always 0 after any call; totalBurned equals the sum of CreditsPurchased.amount.

## Indexer additions (apps/indexer, packages/db)
Index `CreditsPurchased`, `PriceSet`, `Tipped`, `BuybackBurned` when `CREDITS_ADDRESS` / `TIPJAR_ADDRESS` are set.
Tables: `credits_purchases(tx_hash, log_index, buyer, beneficiary, product, units, amount, valid_from, valid_until, block)`,
`entitlements(account, product, paid_until)` (derived; recomputed on reorg), `tips(...)`, `buybacks(...)`.

## API additions (apps/api)
- `GET /v1/token` → `{configured, token, credits, tipjar, prices:{1,2,3}, totalBurned, tipsWei, buybacks:[…]}` (chain reads, 30 s cache).
- `GET /v1/entitlements/:address` → `{exitWatch:{active, paidUntil}, relayPriority:{…}, scanSlots:{count, paidUntil[]}}`.
- Subscriptions are authorised by an EIP-191 `personal_sign` message (no login, no cookies):
  `Qcloak alerts\naction: <action>\naccount: <0x…>\nchannel: <kind>:<target>\nnonce: <random>\nissued: <ISO time>` ;
  valid 10 minutes; nonce single use. Store only what is needed (target, account). Never log targets.
  - `POST /v1/watch/subscribe` `{message, signature}` action `subscribe-exit-watch`, channel `webhook:<https url>` | `telegram:<link code>` | `email:<address>`.
  - `POST /v1/watch/unsubscribe` same shape.
  - `GET /v1/watch/:address` → list of the account's channels (targets masked).
  - `POST /v1/watchlist` `{message, signature}` action `add-watch-address`, channel field reused as `address:<btc or evm address>`; limited by active scan slots.
  - `DELETE /v1/watchlist` action `remove-watch-address`.
  - `POST /v1/watch/test` action `send-test-alert` → sends one test message to each channel.
- Telegram linking: `GET /v1/watch/telegram/link?account=0x…` returns a one time code; the user sends `/start <code>` to the bot; the watcher binds the chat id.

## Watcher service (new apps/watcher → Railway `qcloak-watcher`)
- Env: `DATABASE_URL`, `CHAIN_ID`, `RPC_ARCHIVE_URL`, `CREDITS_ADDRESS`, optional `TELEGRAM_BOT_TOKEN`, `RESEND_API_KEY` + `ALERT_FROM_EMAIL`, `BTC_API_BASE`, `PORT` (healthz).
- Exit Watch: on each new `ExitRequested` (from the indexer's `exits` table), if the account has an active EXIT_WATCH entitlement, send to every channel: account, nonce, unlock time (UTC), expiry, the cancel link `https://www.qcloak.xyz/vault`, and the plain instruction "If this was not you, cancel now with your one time key." Dedupe per (account, nonce, channel). Retries with backoff.
- Scan watchlist: every 10 minutes, re-check each watched address with active slots using the same fact extraction as `/v1/scan`; alert when the verdict changes.
- Channels missing their secret (no bot token / no email key) are reported as unavailable on `/healthz` and in `/v1/token`, and the UI hides them. Webhook needs no secret (POST JSON, 5 s timeout, https only, no redirects to private IPs).
- Only messages users who opted in (spec rule).

## Relay change
Jobs for accounts with active RELAY_PRIORITY skip the per account hourly limit and are dequeued first. Global limit still applies.

## Web (apps/web)
- `/token` (now always visible): what $QCLOAK is for (the three products), "the vault never touches the token", live figures once launched (supply, burned via credits + tip jar, prices from chain), contract addresses, who can change what (credits owner can set prices; tip jar keeper can trigger bounded buybacks; nobody can touch vault funds). Before launch: "Not launched yet" with the same explanations, no numbers.
- `/alerts` (app shell, sidebar entry "Alerts"): connect wallet → entitlement status → buy credits (approve exact amount, then `buy`) → manage Exit Watch channels and the scan watchlist via signed messages → send test alert.
- Vault: in the exit alarm and the relay option, show relay priority status; a small "Get exit alerts" card on the Exits tab linking to /alerts.
- Status page: watcher health line.
- Env: `NEXT_PUBLIC_TOKEN_ADDRESS`, `NEXT_PUBLIC_CREDITS_ADDRESS`, `NEXT_PUBLIC_TIPJAR_ADDRESS`.
- Copy: no dashes, calm, no hype, no profit or yield words.
