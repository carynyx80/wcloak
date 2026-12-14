# wots-ref — independent Python reference for Qcloak WOTS+

Written from `docs/SPEC.md` §4–§6 only (not from the TS or Solidity code). Keccak-256 via
pycryptodome `keccak.new(digest_bits=256)` (NOT SHA3-256; `test_keccak_not_sha3` guards this),
ABI encoding via `eth_abi.encode`.

| File | Purpose |
|---|---|
| `wots_ref.py` | params, `adrs`, `derive_seeds`, `digits`/`checksum`, `sk`/`F`/`chain`, `pk_leaf`, `build_tree`, `sign`, `verify`, `withdraw_digest`/`rotate_digest`/`cancel_digest` |
| `test_wots_ref.py` | pytest: §5.5 sanity vectors, keccak("") vs SHA3 trap, ADRS layout, seeds, sign/verify round trip, one-bit-flip rejection, malformed input |
| `gen_kat.py` | writes `kat/wots.json`, `kat/proof-vectors.json`, `kat/digests.json` deterministically (`--check` compares instead of writing) |
| `sign_cli.py` | signer CLI for Foundry `vm.ffi` |
| `tree_cache.py` | on-disk cache of built trees (`.cache/`, or `$QCLOAK_TREE_CACHE`); test seeds only |

```sh
cd packages/wots-ref && python3 -m pytest -q
python3 packages/wots-ref/gen_kat.py          # ~15 s on 4 cores (12 trees), instant when cached
python3 packages/wots-ref/gen_kat.py --check  # exit 1 if kat/ differs
```

## `sign_cli.py` — exact interface

```
python3 packages/wots-ref/sign_cli.py
    ( --master <hex32> --chain-id <int> --vault <hex20> [--epoch <int, default 0>]
    | --sk-seed <hex32> --pub-seed <hex32> )
    --leaf <int 0..1023> --digest <hex32>
    [--format abi|json|text|sig|root]   (default: abi)
    [--no-cache]
```

Integers accept decimal or `0x` hex. Hex accepts with or without `0x`. Bad input → non-zero exit + message on stderr.

Output on stdout (lowercase hex, `0x`-prefixed):

| `--format` | stdout |
|---|---|
| `abi` (default) | `abi.encode(bytes32 root, bytes sig)` as one hex string, **no trailing newline**. In Foundry: `(bytes32 root, bytes memory sig) = abi.decode(vm.ffi(cmd), (bytes32, bytes));` |
| `sig` | the 2500-byte signature hex only (no newline) — `vm.ffi` returns the raw 2500 bytes |
| `root` | the 32-byte account root hex only (no newline) |
| `text` | two lines: root, then sig |
| `json` | `{"root","merkleRoot","pubSeed","leaf","digest","sig"}` + newline |

`root` is the account root `H(pubSeed ‖ ADRS(3) ‖ merkleRoot)` the vault stores. The first call for a given seed pair builds
the full tree (~3.5 s in pure Python) and caches its 2047 nodes in `packages/wots-ref/.cache/`; later calls take ~70 ms.

Foundry example:
```solidity
string[] memory cmd = new string[](13);
cmd[0] = "python3"; cmd[1] = "packages/wots-ref/sign_cli.py";
cmd[2] = "--master"; cmd[3] = vm.toString(M);           // bytes32
cmd[4] = "--chain-id"; cmd[5] = vm.toString(block.chainid);
cmd[6] = "--vault"; cmd[7] = vm.toString(address(vault));
cmd[8] = "--leaf"; cmd[9] = vm.toString(uint256(leaf));
cmd[10] = "--digest"; cmd[11] = vm.toString(digest);
cmd[12] = "--epoch=0";
(bytes32 root, bytes memory sig) = abi.decode(vm.ffi(cmd), (bytes32, bytes));
```
(Paths are relative to the Foundry project root; from `packages/contracts` use `../wots-ref/sign_cli.py`.)
The TypeScript mirror `node packages/wots/bin/sign.mjs` takes the identical arguments and prints byte-identical output
(tested in `packages/wots/test/cli.test.ts`); it starts slower (~0.6–1 s per call via tsx, tree cache in `packages/wots/.cache/`),
so prefer the Python CLI for high-run-count fuzzing.
