# Build coordination (multi-agent)

Spec: `docs/SPEC.md` (authoritative). Monorepo: pnpm workspaces (`pnpm install` at root already done).

## Ownership (only edit files you own; read anything)
| Agent | Owns |
|---|---|
| crypto | `packages/wots-ref/**`, `kat/**`, `packages/wots/**` |
| contracts | `packages/contracts/**`, `packages/abi/**`, `deployments/**`, `docs/measurements.json`, `docs/slither.md` |
| web | `apps/web/**` (except `apps/web/src/content/**`), `packages/config/**`, `packages/offline/**` |
| content | `apps/web/src/content/**`, `docs/threat-model.md`, `docs/launch-drafts.md`, `docs/tokenomics.md` |
| backend | `apps/api/**`, `apps/indexer/**`, `apps/relay/**`, `railway*.json`, `Dockerfile.*` |

Shared docs (`docs/verification-log.md`, `docs/phases.md`, `docs/numbers.md`): append only, under a heading with your agent name.

## Cross-package interfaces
- `@qcloak/abi` exports `qcloakVaultAbi`, `wotsVerifierAbi`, `verifierRouterAbi`, `ecdsaVerifierAbi`, `qcloakKeysAbi` (`as const`, generated from forge artifacts by `packages/abi/generate.mjs`).
- `@qcloak/wots` exports per spec §9.
- `@qcloak/config` exports `brand`, `copy`, `chains` (`robinhood`, `robinhoodTestnet` via viem `defineChain`), `tokens`, `sources`, `deployments` (addresses from env; may be empty → UI shows "not deployed yet").
- KATs: `kat/wots.json`, `kat/proof-vectors.json`, `kat/digests.json`.

## Environment limits (this build container)
- Robinhood Chain RPC hosts are NOT reachable from this container (proxy blocks them). Do not try. On-chain [VERIFY] items are logged as "deferred: RPC not reachable from build container".
- No funded deployer key: no on-chain deployment happens in this build. Code must work once addresses are set via env.
- Foundry is installed (`forge`, `anvil`, `cast`). Python 3.13 with pycryptodome + eth-abi. Node 22, pnpm 10.
- Concurrent `pnpm add`: use `pnpm --filter <pkg> add <dep>`; if lockfile contention errors, wait a few seconds and retry.
- Do not git commit/push; the coordinator does that.
