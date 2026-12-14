#!/usr/bin/env python3
"""Writes test/fixtures/tree<i>.json: public TEST-ONLY WOTS+ trees for the Foundry suites.

Each file holds skSeed, pubSeed, merkleRoot, root and all 2047 tree nodes (level 0 .. level 10, concatenated) so the
Solidity test signer (test/utils/WotsSigner.sol) can sign any leaf/digest inside the EVM without rebuilding the tree.
Trees are built by the independent Python reference (packages/wots-ref, read-only import). Seeds are public:
skSeed_i = keccak256("qcloak contracts test sk " || u32(i)), pubSeed_i = keccak256("qcloak contracts test pub " || u32(i)).
Run from anywhere:  python3 packages/contracts/test/fixtures/gen_fixtures.py
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "wots-ref"))
import wots_ref as W  # noqa: E402

N_TREES = 5


def seeds(i: int):
    return (W.H(b"qcloak contracts test sk " + W.u32(i)), W.H(b"qcloak contracts test pub " + W.u32(i)))


def build(i: int):
    sk, pub = seeds(i)
    t = W.build_tree(sk, pub)
    return i, {
        "notice": "Public test-only tree. Seeds are public and guard nothing.",
        "index": i,
        "skSeed": W.to_hex(sk),
        "pubSeed": W.to_hex(pub),
        "merkleRoot": W.to_hex(t.merkle_root),
        "root": W.to_hex(t.root),
        "nodes": W.to_hex(b"".join(t.nodes_flat())),
    }


if __name__ == "__main__":
    with ProcessPoolExecutor() as ex:
        for i, data in ex.map(build, range(N_TREES)):
            (HERE / f"tree{i}.json").write_text(json.dumps(data, indent=1) + "\n")
            print(f"tree{i}: root {data['root']}")
