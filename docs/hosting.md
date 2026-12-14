# Hosting (staging, pre-contract)

| Piece | Where | URL / id |
|---|---|---|
| Web (Next.js, `apps/web`) | Vercel project `qcloak` (team Carynyx) | https://www.qcloak.xyz (apex redirects) · https://qcloak-one.vercel.app |
| API (`apps/api`) | Railway project `qday`, service `qcloak-api` | https://qcloak-api-production.up.railway.app |
| Indexer (`apps/indexer`) | Railway `qcloak-indexer` | private (healthz only) |
| Relay (`apps/relay`) | Railway `qcloak-relay` | private (healthz only) |
| Postgres | Railway `qcloak-postgres` | `${{qcloak-postgres.DATABASE_URL}}` |

Railway services live in the existing `qday` project because the account hit its project limit.
All services build from branch `claude/bold-pascal-szfiyo` via `Dockerfile.<app>` at the repo root.

## Contracts (Robinhood Chain mainnet, 4663)
See `deployments/4663.json` and `docs/build-hashes.json`.

| Contract | Address |
|---|---|
| QcloakVault | 0x50a9B0dbd75C5b0c680710dd75A8EB408E59D059 |
| WotsVerifier | 0x7b01198C83Bc5790510489413Fa134B3Abfe40dB |
| QcloakVerifierRouter | 0xe442D649352D11BBf8C0487FeE670C85A48012DC |
| EcdsaVerifier | 0x09170D6364644b6ac024747a999a5932d8e4e60b |
| QcloakKeys | 0x5E1Fa075Bf399BBAaAEB6D1743acd2B43Ce27e5D |

Deployed by the one-off Railway service `qcloak-deployer` (`Dockerfile.deployer`, `apps/deployer/deploy.sh`).
`CONFIRM_DEPLOY` is now `no`; the job only dry-runs. Relay stays idle until `RELAY_PRIVATE_KEY` is set.

## Railway shut down (2026-12-14)

At the owner's request, every service and volume in the Railway project "qday" was deleted: qcloak-api, qcloak-indexer, qcloak-relay, qcloak-watcher, qcloak-deployer, qcloak-postgres, plus the older worker, api, Redis and Postgres, and the redis-volume, postgres-volume and postgres-volume-oWVZ volumes. The indexed database is gone. https://qcloak-api-production.up.railway.app no longer serves. The empty project shell must be deleted in the Railway dashboard (project Settings, Danger). The contracts on Robinhood Chain are unaffected, and the web app still reads the chain directly; API-backed features (status, account history, relay, scan API, alerts, token figures) are offline.

## Vercel deleted (2026-12-14)

The Vercel project "qcloak" was paused, then deleted by the owner (the Vercel API now returns 404 for it). www.qcloak.xyz no longer serves the app. The domain registration itself is separate and unaffected.
