# Slither report — Qcloak contracts

- Tool: `slither-analyzer` 0.11.6 (102 detectors), installed with `pip install slither-analyzer` in the build container.
- Command (from `packages/contracts`, uses `slither.config.json`: `filter_paths = lib/|test/|script/`, `exclude_dependencies = true`):
  `slither .`
- Scope: `src/QcloakVault.sol`, `src/WotsVerifier.sol`, `src/QcloakVerifierRouter.sol`, `src/EcdsaVerifier.sol`,
  `src/QcloakKeys.sol`, `src/interfaces/*`. OpenZeppelin v5.1.0 (`lib/`) excluded as a dependency.
- Date: 2026-12-14. Result: 19 results; **2 high, 2 medium, 3 low, 12 informational. None is an unexplained issue; every
  high/medium is a false positive or intended behaviour, explained below.** No source change was needed.
- Line numbers refer to the contracts as of this report; re-run Slither after any change.

## High

### H-1 `arbitrary-send-eth` — `QcloakVault._sendOrRevert` (src/QcloakVault.sol:397-404)
Native ETH is sent to a caller-chosen `to`. Intended: every path that reaches it is authorized and moves only funds the
caller is entitled to:
- `withdraw` — `msg.sender` must be the account **and** a one-time WOTS+ signature over
  `withdrawDigest(account, token, to, amount, leaf)` must verify, so `to` is signed; the amount is debited first.
- `claimClosed` — only the closed account itself, only its own recorded balance.
- `sweepSurplus` — only the immutable `owner`, only `actual balance − totalHeld[token]` (never user balances;
  invariant I3 and `test_SweepSurplus_*` / `test_ForcedEth_IsSurplusNotUserBalance`).
All three are `nonReentrant` and follow checks-effects-interactions. Justified; no change.

### H-2 `uninitialized-state` — `QcloakVault._tokensOf` (src/QcloakVault.sol:60)
False positive. `_tokensOf` is a `mapping(address => address[])`; it is written in `_credit` via
`list.push(token)` on a storage pointer and shrunk in `_removeToken`, which Slither does not track as initialization.
Covered by `test_Deposit`, `test_Withdraw_TokenFullRemovesFromSet`, `test_Deposit_RevertTooManyTokens`,
`invariant_TokenSetConsistent`.

## Medium

### M-1 `incorrect-equality` — `deposit`: `credited == 0` (src/QcloakVault.sol:163)
Intended. `credited = balanceAfter − balanceBefore` measured around the pull; the spec requires
`credited > 0 else NothingReceived`. An attacker cannot make this check pass with zero credit; a token that delivers
nothing (100% fee) is rejected (`test_FeeOnTransfer_NothingReceived`).

### M-2 `incorrect-equality` — `exitState`: `e.unlockAt == 0` (src/QcloakVault.sol:344)
Intended. `unlockAt == 0` is the spec's definition of "no pending exit" (`Exit` is pending iff `unlockAt != 0`).
`unlockAt` is either 0 or `block.timestamp + 14 days`, never another small value.

## Low

### L-1 `missing-zero-check` — `QcloakVerifierRouter.transferAdmin(to)` (src/QcloakVerifierRouter.sol:49)
Intended: `transferAdmin(address(0))` cancels a pending transfer. `acceptAdmin` rejects a zero pending admin
(`NotPendingAdmin`), so the admin can never become `address(0)` (`test_TransferAdmin_CancelWithZero`).

### L-2 / L-3 `timestamp` — `executeExit`, `exitState` (src/QcloakVault.sol:242-243, 344-346)
Intended: the exit delay (14 days) and window (7 days) are time-based by design. Sequencer timestamp drift is seconds,
negligible against day-scale windows. Boundaries are tested at exactly `unlockAt − 1`, `unlockAt`, `expiresAt − 1`,
`expiresAt` (`test/ExitStateMachine.t.sol`).

## Informational

- `assembly` (6): `WotsVerifier._computeRoot` (the Yul WOTS+ verification required by spec 7.1), `WotsVerifier.verify`
  / `_verify` (calldata offset reads), `EcdsaVerifier.verify` (r, s, v reads), `QcloakVault._trySend` (ERC-20 transfer
  that tolerates no-return tokens and copies at most 32 bytes of return data; native call without return-data copy),
  `QcloakVerifierRouter.verify` (bounded `staticcall`, false on revert/short return). All blocks are `memory-safe`;
  verification logic is locked by the 288 KAT signatures, 28 proof vectors and 10,000-run fuzzing.
- `low-level-calls` (1): native transfer in `_sendOrRevert` — required to send ETH; result checked.
- `naming-convention` (4): `SIG_BYTES()` / `LEAVES()` are names fixed by the spec interface.
- `too-many-digits` (1): `0x100000000000000000000000000000000` = 2^128, the step increment of the ADRS word
  (step field at bits 128..159), documented inline.

## Not run / not applicable
- Halmos (optional in spec) was not run.
- `solhint` was not run in this pass; `forge fmt --check` passes.

# token

$QCLOAK utility contracts (`docs/token/spec.md`): `src/token/QcloakToken.sol`, `src/token/QcloakCredits.sol`,
`src/token/QcloakTipJar.sol`, `src/token/adapters/UniswapV3Adapter.sol` and the interfaces `IBurnableToken`,
`ISwapAdapter`, `adapters/ISwapRouter02`, `adapters/IWETH9`. None of them is referenced by the vault.

- Tool: `slither-analyzer` 0.11.6 (102 detectors). Command (from `packages/contracts`), the five core contracts
  filtered out so only the new files are reported:
  `slither . --filter-paths "lib/|test/|script/|src/QcloakVault.sol|src/WotsVerifier.sol|src/EcdsaVerifier.sol|src/QcloakVerifierRouter.sol|src/QcloakKeys.sol" --exclude-dependencies`
- Date: 2026-12-14. Result on the token files: 8 results (1 medium `reentrancy-balance`, 1 medium `incorrect-equality`,
  1 medium `unused-return`, 1 low `missing-zero-check`, 2 low `reentrancy-benign` / `reentrancy-events`, 2 low
  `timestamp`), plus the 2 known `naming-convention` results on `IWotsVerifier` (see Informational above).
  **None is an unexplained issue; all are intended behaviour, explained below.** No source change was needed.
  `QcloakToken` (OpenZeppelin ERC20 + ERC20Burnable, constructor only) and `UniswapV3Adapter` have no findings.

### T-1 `reentrancy-balance` — `QcloakTipJar.buybackAndBurn`: balance read before `adapter.swapExactETHForToken` (src/token/QcloakTipJar.sol:99-102)
Intended: the jar reads its token balance before the swap and again after it, and burns exactly the delta. That delta is
the point: the jar does not trust the adapter's return value, only tokens that actually arrived. Reentrancy cannot
inflate it: `buybackAndBurn` is keeper only (the adapter is not the keeper, so a reentrant call reverts `NotKeeper`,
`test_Buyback_ReentryFromRouterRejected`), `lastBuybackAt` is written before the external call (so even the keeper
cannot re-enter while `minInterval > 0`), and the only other entry points (`tip`, `receive`) do not touch tokens.
Tokens pushed into the jar during the swap would only be burned (they can never leave any other way).

### T-2 `incorrect-equality` — `out < minOut || out == 0` (src/token/QcloakTipJar.sol:102)
Intended: a buyback that returns zero tokens (even with `minOut = 0`) is refused (`InsufficientOutput(0, 0)`,
`test_Buyback_RevertZeroOutput`). `out` is a balance delta, not a value an attacker can pin to exactly zero to block
anything except a bad swap, which should revert.

### T-3 `unused-return` — return value of `adapter.swapExactETHForToken` ignored (src/token/QcloakTipJar.sol:100)
Intended, see T-1: the jar measures the tokens received instead of trusting the adapter's report; an adapter that
reports a large `out` but pays elsewhere is caught (`test_Buyback_RevertRouterPaysElsewhere`).

### T-4 `missing-zero-check` — `QcloakCredits.transferOwnership(to)` (src/token/QcloakCredits.sol:121)
Intended, same as L-1 for the router: `transferOwnership(address(0))` cancels a pending transfer. `acceptOwnership`
rejects a zero pending owner (`NotPendingOwner`), so the owner can never become `address(0)`
(`test_Ownership_CancelWithZero`, `test_Ownership_RevertAcceptWithoutPending`).

### T-5 / T-6 `reentrancy-benign`, `reentrancy-events` — `totalBurned += out` and `BuybackBurned` after the swap (src/token/QcloakTipJar.sol:103-104)
Both depend on `out`, which only exists after the swap. Reentrancy is excluded as in T-1. The burn itself (a call to the
immutable token) happens after the event; ordering does not change any balance.

### T-7 / T-8 `timestamp` — `QcloakCredits.buy` (`current > block.timestamp`, :102) and `QcloakTipJar.buybackAndBurn` (`block.timestamp < last + minInterval`, :96)
Intended: entitlements are time based (30 day units; active iff `block.timestamp < paidUntil`) and buybacks are rate
limited by time. Sequencer drift of seconds is negligible against 30 day units and day scale intervals. Boundaries are
tested exactly (`test_Buy_ExactlyAtExpiry`, `test_Buyback_IntervalBoundary`, `testFuzz_Interval`, `testFuzz_Extension`).

### Design notes checked by hand
- `QcloakCredits.buy` follows checks, effects, interactions: entitlement, `totalBurned` and `CreditsPurchased` are
  written before `safeTransferFrom` and the burn; the token is immutable. Overflow of `price * units` or of `paidUntil`
  (uint64) reverts with a panic and takes nothing (`test_Buy_RevertPriceTimesUnitsOverflow`,
  `test_Buy_RevertPaidUntilOverflow`).
- Burn mode 1 (dead address) is used for tokens without `burn()` (the Pons path). burnMode 0 against such a token
  reverts the whole purchase (`test_BurnModeAgainstNoBurnToken_Reverts`); `script/DeployToken.s.sol` auto detects.
- Neither contract has a withdraw, rescue, refund, pause or upgrade path. The tip jar sends ETH only as `msg.value`
  of the adapter swap (`invariant_TipJarEthAccounting`). No DELEGATECALL / SELFDESTRUCT / CALLCODE in any of the new
  deployed bytecodes (`node script/check-opcodes.mjs`).
