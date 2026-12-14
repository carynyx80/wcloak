"""WOTS+ signing CLI (test tooling; uses public/test seeds only).

See packages/wots-ref/README.md for the exact interface. Examples:

  python3 packages/wots-ref/sign_cli.py --master 0x<32B> --chain-id 4663 \
      --vault 0x00000000000000000000000000000000000000c1 --epoch 0 --leaf 5 --digest 0x<32B>

  python3 packages/wots-ref/sign_cli.py --sk-seed 0x.. --pub-seed 0x.. --leaf 5 --digest 0x.. --format json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import wots_ref as W  # noqa: E402
import tree_cache  # noqa: E402


def _b(s: str, n: int, name: str) -> bytes:
    try:
        b = W.from_hex(s)
    except ValueError:
        raise SystemExit(f"{name}: not hex")
    if len(b) != n:
        raise SystemExit(f"{name}: expected {n} bytes, got {len(b)}")
    return b


def _int(s: str) -> int:
    return int(s, 0)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Qcloak WOTS+ reference signer")
    ap.add_argument("--master", help="32-byte master secret M (hex)")
    ap.add_argument("--chain-id", type=_int)
    ap.add_argument("--vault", help="20-byte vault address (hex)")
    ap.add_argument("--epoch", type=_int, default=0)
    ap.add_argument("--sk-seed", help="32-byte skSeed (hex); use with --pub-seed instead of --master")
    ap.add_argument("--pub-seed", help="32-byte pubSeed (hex)")
    ap.add_argument("--leaf", type=_int, required=True)
    ap.add_argument("--digest", required=True, help="32-byte digest m (hex)")
    ap.add_argument("--format", choices=["abi", "json", "text", "sig", "root"], default="abi")
    ap.add_argument("--no-cache", action="store_true", help="do not read/write the tree cache")
    a = ap.parse_args(argv)

    if a.master is not None:
        if a.chain_id is None or a.vault is None:
            raise SystemExit("--master requires --chain-id and --vault")
        sk_seed, pub_seed = W.derive_seeds(_b(a.master, 32, "master"), a.chain_id, _b(a.vault, 20, "vault"), a.epoch)
    elif a.sk_seed is not None and a.pub_seed is not None:
        sk_seed, pub_seed = _b(a.sk_seed, 32, "sk-seed"), _b(a.pub_seed, 32, "pub-seed")
    else:
        raise SystemExit("give --master/--chain-id/--vault[/--epoch] or --sk-seed/--pub-seed")
    if not 0 <= a.leaf < W.LEAVES:
        raise SystemExit("leaf out of range 0..1023")
    m = _b(a.digest, 32, "digest")

    tree = tree_cache.load_or_build(sk_seed, pub_seed, None if a.no_cache else tree_cache.DEFAULT_DIR)
    sig = W.sign(tree, a.leaf, m)
    root = tree.root
    if a.format == "abi":
        from eth_abi import encode
        out = W.to_hex(encode(["bytes32", "bytes"], [root, sig]))
    elif a.format == "json":
        out = json.dumps({"root": W.to_hex(root), "merkleRoot": W.to_hex(tree.merkle_root),
                          "pubSeed": W.to_hex(pub_seed), "leaf": a.leaf, "digest": W.to_hex(m),
                          "sig": W.to_hex(sig)})
    elif a.format == "text":
        out = W.to_hex(root) + "\n" + W.to_hex(sig)
    elif a.format == "sig":
        out = W.to_hex(sig)
    else:
        out = W.to_hex(root)
    sys.stdout.write(out)
    sys.stdout.write("\n" if a.format in ("json", "text") else "")
    return 0


if __name__ == "__main__":
    sys.exit(main())
