# Hosting (staging, pre-contract)

| Piece | Where | URL / id |
|---|---|---|
| Web (Next.js, `apps/web`) | Vercel project `qcloak` (team Carynyx) | https://qcloak-one.vercel.app · https://qcloak-carynyx1.vercel.app |
| API (`apps/api`) | Railway project `qday`, service `qcloak-api` | https://qcloak-api-production.up.railway.app |
| Indexer (`apps/indexer`) | Railway `qcloak-indexer` | private (healthz only) |
| Relay (`apps/relay`) | Railway `qcloak-relay` | private (healthz only) |
| Postgres | Railway `qcloak-postgres` | `${{qcloak-postgres.DATABASE_URL}}` |

Railway services live in the existing `qday` project because the account hit its project limit.
All services build from branch `claude/bold-pascal-szfiyo` via `Dockerfile.<app>` at the repo root.

## Not yet live
Contracts are not deployed on chain 4663/46630 (no funded deployer, RPC unreachable from the build
container). Once deployed, set `NEXT_PUBLIC_*_ADDRESS` on Vercel and `VAULT_ADDRESS`, `ROUTER_ADDRESS`,
`KEYS_ADDRESS`, `START_BLOCK` on Railway; set `RELAY_PRIVATE_KEY` (Railway secret) to enable the relay.
