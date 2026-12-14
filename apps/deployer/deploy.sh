#!/usr/bin/env bash
# Qcloak contract deployment job. Required env:
#   RPC_URL, EXPECTED_CHAIN_ID, DEPLOYER_PRIVATE_KEY (gas-only hot key; has no powers after deploy),
#   ROUTER_ADMIN, VAULT_OWNER. Optional: CONFIRM_DEPLOY=yes to broadcast (otherwise simulate only),
#   GIT_COMMIT (Railway sets RAILWAY_GIT_COMMIT_SHA), VERIFIER_URL (Blockscout API, e.g. https://robinhoodchain.blockscout.com/api/).
set -uo pipefail
cd /repo/packages/contracts
if [ "${JOB:-deploy}" = verify ]; then
  bash /repo/apps/deployer/verify.sh 2>&1 | grep -vi "private"
  echo "[deployer] verify finished; idling so logs stay readable"; exec sleep infinity
fi
if [ "${JOB:-deploy}" = smoke ]; then
  echo "[deployer] JOB=smoke"
  pnpm exec tsx /repo/apps/deployer/smoke.ts 2>&1 | grep -vi "private"
  echo "[deployer] smoke finished; idling so logs stay readable"; exec sleep infinity
fi
say() { echo "[deployer] $*"; }
hold() { say "done; idling so logs stay readable"; exec sleep infinity; }
for v in RPC_URL EXPECTED_CHAIN_ID DEPLOYER_PRIVATE_KEY ROUTER_ADMIN VAULT_OWNER; do
  if [ "$v" = ROUTER_ADMIN ] || [ "$v" = VAULT_OWNER ]; then continue; fi
  if [ -z "${!v:-}" ]; then say "missing env $v"; hold; fi
done
export GIT_COMMIT="${GIT_COMMIT:-${RAILWAY_GIT_COMMIT_SHA:-}}"
export DEPLOYMENTS_DIR=/repo/deployments
cid=$(cast chain-id --rpc-url "$RPC_URL") || { say "RPC unreachable"; hold; }
say "chain id $cid (expected $EXPECTED_CHAIN_ID)"
[ "$cid" = "$EXPECTED_CHAIN_ID" ] || { say "chain id mismatch; aborting"; hold; }
from=$(cast wallet address --private-key "$DEPLOYER_PRIVATE_KEY")
# ROUTER_ADMIN / VAULT_OWNER: an address, or "deployer" (or unset) to use the deployer address
[ -z "${ROUTER_ADMIN:-}" ] || [ "$ROUTER_ADMIN" = deployer ] && ROUTER_ADMIN=$from
[ -z "${VAULT_OWNER:-}" ] || [ "$VAULT_OWNER" = deployer ] && VAULT_OWNER=$from
export ROUTER_ADMIN VAULT_OWNER
bal=$(cast balance "$from" --rpc-url "$RPC_URL" --ether)
say "deployer $from balance $bal ETH"
say "router admin $ROUTER_ADMIN | vault owner $VAULT_OWNER"
for a in "$ROUTER_ADMIN" "$VAULT_OWNER"; do
  code=$(cast code "$a" --rpc-url "$RPC_URL"); say "  $a code bytes: $(( (${#code}-2)/2 ))"
done
if [ "${CONFIRM_DEPLOY:-}" != "yes" ]; then
  say "DRY RUN (set CONFIRM_DEPLOY=yes to broadcast)"
  forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --private-key "$DEPLOYER_PRIVATE_KEY" -vv 2>&1 | grep -vi "private" | tail -40
  hold
fi
if [ -f /repo/deployments/.done ]; then hold; fi
say "BROADCASTING"
forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --private-key "$DEPLOYER_PRIVATE_KEY" --broadcast --slow -vv 2>&1 | grep -vi "private" | tail -60
[ -f "/repo/deployments/$cid.json" ] || { say "deploy failed (no deployments file)"; hold; }
node script/finalize-deployment.mjs "$cid" /repo/deployments || say "finalize failed"
say "DEPLOYMENTS_JSON_BEGIN"; cat "/repo/deployments/$cid.json"; echo; say "DEPLOYMENTS_JSON_END"
pnpm exec tsx script/BuildHashes.ts --chain-id "$cid" --deployments /repo/deployments --out /repo/docs/build-hashes.json && {
  say "BUILD_HASHES_BEGIN"; cat /repo/docs/build-hashes.json; echo; say "BUILD_HASHES_END"; } || say "build hashes failed"
if [ -n "${VERIFIER_URL:-}" ]; then
  for name in WotsVerifier EcdsaVerifier QcloakVerifierRouter QcloakVault QcloakKeys; do
    addr=$(jq -r ".addresses.$name" "/repo/deployments/$cid.json")
    say "verifying $name at $addr"
    forge verify-contract "$addr" "src/$name.sol:$name" --verifier blockscout --verifier-url "$VERIFIER_URL" \
      --rpc-url "$RPC_URL" --guess-constructor-args --watch 2>&1 | tail -5 || say "verify $name failed"
  done
fi
touch /repo/deployments/.done
hold
