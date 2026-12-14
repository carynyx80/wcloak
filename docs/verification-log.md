## contracts

| # | Status | Evidence / reason |
|---|---|---|
| V3 | **Deferred** — RPC not reachable from build container | No probe deploy on 46630 possible. Contracts compile and are tested with `evm_version = shanghai` (spec default); local measurement used `anvil --hardfork shanghai`. To do: deploy a shanghai probe and a cancun `MCOPY` probe on 46630 (`forge create --rpc-url $RH_RPC_TESTNET ...`) and record results here. |
| V4 | **Deferred** — RPC/explorer not reachable from build container | Planned command: `forge script script/Deploy.s.sol --rpc-url $RH_RPC_TESTNET --broadcast --verify --verifier blockscout --verifier-url https://explorer.testnet.chain.robinhood.com/api/`. Not run. |
| V7 | **Deferred** — RPC not reachable from build container | Fork suite `packages/contracts/test/fork/RobinhoodFork.t.sol` written (WETH, USDG round trips; ≥2 Stock Tokens from `RH_STOCK_TOKENS` deposit → withdraw → exit, logs any `ExitTransfer ok=false`). Skipped locally: `forge test --match-path test/fork/RobinhoodFork.t.sol` → 0 passed, 4 skipped (2026-12-14). Vault behaviour for a reverting/false-returning token is covered by local adversarial tests (exit closes, `ok=false`, balance claimable later). |
| V11 | **Not verified here** (no access to Safe deployment data for 4663 from the build container) | Contracts do not depend on it: `VAULT_OWNER` and `ROUTER_ADMIN` are plain addresses passed to `Deploy.s.sol`; the router admin transfer is two-step (`transferAdmin` → `acceptAdmin`), so a multisig can be installed later. Choose Safe vs. other multisig at deployment time and record it here. |
| V12 | **Partially measured (local only); on-chain deferred** — RPC not reachable | `docs/measurements.json` (2026-12-14, `script/measure-gas.ts`, anvil --hardfork shanghai, commit recorded in file): verify all-0 204,597 / all-f 91,507 tx gas; withdraw 224,399; rotateRoot 366,663; cancelExit 163,917. Explicitly excludes Arbitrum's L1 data component. Testnet/fork `eth_estimateGas` still to do. Observation: on anvil's default (Prague) rules the all-f verify tx cost 124,630 because of the EIP-7623 calldata floor. |

Other build facts (contracts, 2026-12-14):
- `binaries.soliditylang.org` is blocked by the proxy; solc 0.8.26 was taken from the official GitHub release asset `ethereum/solidity` `v0.8.26/solc-static-linux` (sha256 `d5f23436f443edb85d8e76906d12f0a86ce0490e7663a9e608efeb7a93f149ef`, `solc --version` → `0.8.26+commit.8a97fa7a.Linux.g++`) into `~/.svm/0.8.26/`. Compare that sha256 with the official `list.json` entry before a production deploy.
- OpenZeppelin Contracts cloned at tag `v5.1.0` (package.json version 5.1.0), forge-std at v1.18.0.

## coordinator — Robinhood Chain mainnet deployment (2026-12-14)

| # | Status | Evidence |
|---|---|---|
| V1 | **Verified (mainnet)** | Railway deployer job: `cast chain-id --rpc-url https://rpc.mainnet.chain.robinhood.com` → `4663`. |
| V3 | **Verified (shanghai, mainnet)** | All 5 contracts compiled with `evm_version = shanghai` (PUSH0) deployed and run on 4663; `eth_getCode` code hashes match artifacts (`docs/build-hashes.json`, 5/5 match). Cancun probe not run. |
| V4 | **Failed — Blockscout API behind a Cloudflare challenge** | `forge verify-contract --verifier blockscout --verifier-url https://robinhoodchain.blockscout.com/api/` returned a Cloudflare challenge page for all 5 contracts. Fallback: manual verification in the Blockscout UI (standard JSON input from `packages/contracts/out`). |
| V11 | **Not used** | Owner (`VAULT_OWNER`) and router admin (`ROUTER_ADMIN`) are the deployer EOA `0x54d6A3C2cED47946CD7659C9adc28E6239370d16`, by the owner's choice. Spec recommends a multisig; router admin can be moved with `transferAdmin`/`acceptAdmin`; vault owner is immutable. |

Deployment record: `deployments/4663.json` (deploy block 137850427, git commit fd861e2). Deployer job: `apps/deployer/deploy.sh` on Railway service `qcloak-deployer` (dry run 5,087,527 gas est., ~0.00021 ETH).
