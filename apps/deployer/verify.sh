#!/usr/bin/env bash
# Verify the deployed contracts on Blockscout (JOB=verify). Read-only: sends no transactions and needs no key.
# Tries, per contract: Blockscout v2 standard-input upload, then forge --verifier blockscout, then Sourcify.
# Env: RPC_URL, EXPLORER_URL (default https://robinhoodchain.blockscout.com), DEPLOYMENTS_FILE (default /repo/deployments/4663.json)
set -uo pipefail
cd /repo/packages/contracts
EXPLORER="${EXPLORER_URL:-https://robinhoodchain.blockscout.com}"
DEP="${DEPLOYMENTS_FILE:-/repo/deployments/4663.json}"
UA="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
COMPILER="v$(jq -r '.metadata.compiler.version' out/QcloakVault.sol/QcloakVault.json)"
say() { echo "[verify] $*"; }
addr() { jq -r ".addresses.$1" "$DEP"; }

VAULT=$(addr QcloakVault); WOTS=$(addr WotsVerifier); ROUTER=$(addr QcloakVerifierRouter)
ECDSA=$(addr EcdsaVerifier); KEYS=$(addr QcloakKeys)
OWNER=$(jq -r '.vaultOwner // .owner // empty' "$DEP"); ADMIN=$(jq -r '.routerAdmin // .admin // empty' "$DEP")
[ -n "$OWNER" ] || OWNER=$(cast call "$VAULT" "owner()(address)" --rpc-url "$RPC_URL")
[ -n "$ADMIN" ] || ADMIN=$(jq -r '.deployer' "$DEP")
say "compiler $COMPILER explorer $EXPLORER"
say "vault $VAULT owner $OWNER | router $ROUTER admin $ADMIN"

args_for() {
  case "$1" in
    QcloakVault) cast abi-encode "f(address,address)" "$WOTS" "$OWNER" ;;
    QcloakVerifierRouter) cast abi-encode "f(address,uint8[],address[])" "$ADMIN" "[1,2]" "[$ECDSA,$WOTS]" ;;
    *) echo "" ;;
  esac
}

status() {
  curl -sS -A "$UA" "$EXPLORER/api/v2/smart-contracts/$1" | jq -r '"\(.is_verified // false) \(.name // "-")"' 2>/dev/null || echo "unknown -"
}

summary=()
for name in WotsVerifier EcdsaVerifier QcloakVerifierRouter QcloakVault QcloakKeys; do
  a=$(addr "$name")
  st=$(status "$a")
  say "== $name $a (before: $st)"
  if [ "${st%% *}" = true ]; then summary+=("$name $a already verified"); continue; fi

  # sanity: the compiled runtime code must match the chain (immutables masked by BuildHashes earlier)
  input="/tmp/$name.input.json"
  forge verify-contract "$a" "src/$name.sol:$name" --show-standard-json-input > "$input" 2>/tmp/$name.err || true
  if [ ! -s "$input" ]; then say "could not build standard input: $(tail -3 /tmp/$name.err)"; fi
  ca=$(args_for "$name"); ca="${ca#0x}"

  # 1. Blockscout v2 standard-input upload
  if [ -s "$input" ]; then
    resp=$(curl -sS -A "$UA" -X POST "$EXPLORER/api/v2/smart-contracts/$a/verification/via/standard-input" \
      -F "compiler_version=$COMPILER" -F "contract_name=$name" -F "license_type=mit" \
      -F "autodetect_constructor_args=$([ -z "$ca" ] && echo true || echo false)" \
      ${ca:+-F "constructor_args=$ca"} -F "files[0]=@$input;type=application/json" -w " HTTP%{http_code}" 2>&1)
    say "v2 upload: $(echo "$resp" | tr -d '\n' | head -c 300)"
    for i in $(seq 1 12); do sleep 10; st=$(status "$a"); [ "${st%% *}" = true ] && break; done
    say "after v2: $st"
  fi

  # 2. forge blockscout verifier (etherscan-compatible /api)
  if [ "${st%% *}" != true ]; then
    forge verify-contract "$a" "src/$name.sol:$name" --verifier blockscout --verifier-url "$EXPLORER/api/" \
      ${ca:+--constructor-args "0x$ca"} --watch 2>&1 | tail -6 | sed 's/^/[verify]   forge: /'
    st=$(status "$a"); say "after forge: $st"
  fi

  # 3. Sourcify (Blockscout can import Sourcify matches)
  if [ "${st%% *}" != true ]; then
    forge verify-contract "$a" "src/$name.sol:$name" --verifier sourcify --chain-id 4663 \
      ${ca:+--constructor-args "0x$ca"} --watch 2>&1 | tail -4 | sed 's/^/[verify]   sourcify: /'
    sleep 15; st=$(status "$a"); say "after sourcify: $st"
  fi
  summary+=("$name $a verified=${st%% *}")
done
say "VERIFY_SUMMARY_BEGIN"; for s in "${summary[@]}"; do say "  $s"; done; say "VERIFY_SUMMARY_END"
