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

## Mainnet smoke test (2026-12-14, Robinhood Chain 4663)

Job: `apps/deployer/smoke.ts` (Railway `qcloak-deployer`, `JOB=smoke`). Account: deployer EOA 0x54d6A3C2cED47946CD7659C9adc28E6239370d16, 0.0002 ETH per run. One-time key seed derived from the deployer key (`keccak256(key || "qcloak/mainnet-smoke/v1")`), root 0x88a6fcbe93bb953b837803c8f37dc75953e3b12a919c1eb94c8f436d8f63cd89. Two full runs (one triggered by an automatic deploy on push, one manual); both 18/18 PASS.

| Step | Run 1 tx | Run 2 tx |
|---|---|---|
| setRoot | 0xaf3932c6a93c0723a80b4865e1c1e2cca97ca0d765c502fdde349de82577e893 | (already set) |
| depositNative 0.0002 ETH | 0xd59ae083d7660ff1d9cdb93cebd385494fe8db093a07d3ac9addbb910662d90e | 0x1a1f6df93e3f4de8907b025bfc7daef6d78f2988505ae287a5b0ecf97f145566 |
| withdraw (wallet + one-time sig) | 0x9e35c74ed4a92c2ee5e0ea152c35f2c60bf0115aab03d7df67a9d7da52702bbf (leaf 0) | 0x245451444a4acce3514d023e5feece2269a776f700bf0080f35683c6a3af64d8 (leaf 3) |
| replay of used leaf | rejected | rejected |
| requestExit (14 day lock) | 0xc9a38530cccd79bfbcd527514be7f828653191d19e39b47429d1120c0429bbe8 | 0x2bf20c59b5cf001444c49b7633bfa21ced6265bdb8cc7e883bb7316d738c3f52 |
| cancelExit (one-time sig) | 0xc67235f41acbcfe55e7eae4660973fac6cd197b8d759efb7610711a93642fc5a (leaf 1) | 0x4ad5e06ca8830aac4fddb7fe13eeb6b2c61d6ce1cfb0d30c2ab18c7e93e10588 (leaf 4) |
| withdraw rest | 0x9ad7c17ac932d297c08d190f02de7eea13a4ea86b114a24d20f6655926ba8386 (leaf 2) | 0x532ba91f94fbc3291ffd51881498720ba8d5a2d0989e3d6f5ed16ad93fa4fc68 (leaf 5) |

Also verified: on-chain withdraw and cancel digests equal the TypeScript library's; vault balance returned to 0; exit state cleared; API `/v1/status` healthy (indexer lag about 30 blocks); API `/v1/accounts/<addr>` showed RootSet, Deposited, Withdrawn, ExitRequested, ExitCancelled and no pending exit.
Not covered: executeExit (needs 14 days), the relay cancel path (no relay key configured), ERC-20 deposits, and the browser wallet UI.
After the run `CONFIRM_SMOKE=no` was set, so the job is read-only from now on.
