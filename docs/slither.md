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
