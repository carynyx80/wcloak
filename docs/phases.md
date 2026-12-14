
## crypto

### Phase 2 — Python reference + KAT generator (2026-12-14)
- `packages/wots-ref/wots_ref.py` written from SPEC §4–§6 only (Keccak-256 via pycryptodome, `eth_abi.encode` digests).
- `python3 -m pytest -q packages/wots-ref` → **19 passed** (§5.5 sanity vectors ×3, keccak256("") vs SHA3-256 trap, ADRS layout, seeds, sign/verify round trips, one-bit-flip rejection, malformed input, checked-in KAT files re-verified).
- `python3 packages/wots-ref/gen_kat.py` → `kat/wots.json` (1,789,069 B; 12 configs × 6 leaves × 4 digests = 288 signatures, full set), `kat/proof-vectors.json` (147,863 B; 28 rows, 14 valid + 14 corrupted per §10.3), `kat/digests.json` (13,837 B; 16 withdraw, 4 rotate, 12 cancel). `gen_kat.py --check` reproduces byte-identical output.
- `packages/wots-ref/sign_cli.py` (Foundry `vm.ffi` signer; default output `abi.encode(bytes32 root, bytes sig)`), documented in `packages/wots-ref/README.md`.

### Phase 3 — TypeScript library `@qcloak/wots` (2026-12-14)
- `pnpm --filter @qcloak/wots test` → **97 passed / 8 files**: every `kat/wots.json` seed/root/pkLeaf/auth path/signature/digit array byte-identical to Python; 28/28 proof vectors; all digests (viem); sanity vectors; ledger rules (Memory + IndexedDB via fake-indexeddb); epoch discovery (real builds, maxEpoch 2 and 0); scrypt+AES-GCM round trip (N=2^10 test-only + one real N=2^17); mnemonic round trip; worker entry; `bin/sign.mjs` output identical to `sign_cli.py` in all formats.
- `pnpm --filter @qcloak/wots typecheck` → clean.
- Tree build (1,024 leaves) in Node 22 on the build container: ~2.0 s (unrolled Keccak-f checked against noble's `keccakP` at load time and in tests; noble's `keccak_256` used for long inputs).
