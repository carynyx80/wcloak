"""Deterministic KAT generator (spec section 10).

    python packages/wots-ref/gen_kat.py            # writes kat/*.json
    python packages/wots-ref/gen_kat.py --check    # regenerate and compare, exit 1 on diff

All seeds here are PUBLIC and guard nothing. Output is byte-for-byte
deterministic (sorted, fixed formatting).
"""

from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import wots_ref as W
import tree_cache

ROOT = Path(__file__).resolve().parents[2]
KAT_DIR = ROOT / "kat"

KAT_VAULT = bytes.fromhex("00000000000000000000000000000000000000c1")
CHAIN_IDS = [4663, 46630]
EPOCHS = [0, 1]
MASTERS = 3
LEAVES = [0, 1, 511, 512, 1022, 1023]
PATTERN = bytes([0x01, 0x23, 0x45, 0x67, 0x89, 0xAB, 0xCD, 0xEF]) * 4


def master(i: int) -> bytes:
    return W.H(b"qcloak kat master " + W.u32(i))


def kat_digest(k: int) -> bytes:
    return W.H(b"qcloak kat digest " + W.u32(k))


def digest_set(leaf: int) -> list[tuple[str, bytes]]:
    return [
        ("zero", b"\x00" * 32),
        ("ff", b"\xff" * 32),
        ("pattern", PATTERN),
        (f"kat-digest-{leaf}", kat_digest(leaf)),
    ]


h = W.to_hex


def configs():
    out = []
    for i in range(MASTERS):
        for cid in CHAIN_IDS:
            for ep in EPOCHS:
                out.append((i, cid, ep))
    return out


def build_case(cfg):
    i, cid, ep = cfg
    M = master(i)
    sk_seed, pub_seed = W.derive_seeds(M, cid, KAT_VAULT, ep)
    tree = tree_cache.load_or_build(sk_seed, pub_seed)
    leaves = []
    for leaf in LEAVES:
        sigs = []
        for label, m in digest_set(leaf):
            sig = W.sign(tree, leaf, m)
            assert W.verify(m, tree.root, leaf, sig)
            sigs.append({"label": label, "digest": h(m), "digits": W.digits(m), "sig": h(sig)})
        leaves.append({
            "leaf": leaf,
            "pkLeaf": h(tree.pk_leaf(leaf)),
            "authPath": [h(a) for a in tree.auth_path(leaf)],
            "sigs": sigs,
        })
    return {
        "masterIndex": i,
        "M": h(M),
        "chainId": cid,
        "vault": h(KAT_VAULT),
        "epoch": ep,
        "ctx": h(W.ctx_bytes(cid, KAT_VAULT, ep)),
        "skSeed": h(sk_seed),
        "pubSeed": h(pub_seed),
        "merkleRoot": h(tree.merkle_root),
        "root": h(tree.root),
        "leaves": leaves,
    }


def gen_wots(cases):
    sanity = []
    for label, m in [("zero", b"\x00" * 32), ("ff", b"\xff" * 32), ("pattern", PATTERN)]:
        sanity.append({"label": label, "digest": h(m), "digits": W.digits(m), "checksum": W.checksum(m)})
    return {
        "version": "qcloak/v1",
        "notice": "Public test vectors. Every seed here is public and guards nothing.",
        "params": {"n": W.N, "w": W.W, "len1": W.LEN1, "len2": W.LEN2, "len": W.LEN, "steps": W.STEPS,
                   "hTree": W.H_TREE, "leaves": W.LEAVES, "sigBytes": W.SIG_BYTES},
        "seedRule": {
            "M_i": "keccak256(\"qcloak kat master \" ‖ u32(i)), i = 0..2",
            "kat-digest-k": "keccak256(\"qcloak kat digest \" ‖ u32(k)), k = the leaf index being signed",
            "chainIds": CHAIN_IDS, "epochs": EPOCHS, "vault": h(KAT_VAULT), "leaves": LEAVES,
        },
        "keccakEmpty": h(W.H(b"")),
        "sanity": sanity,
        "cases": cases,
    }


CORRUPTIONS = [
    # (description, kind, offset-or-None) ; flip lowest bit
    ("leaf header byte 3", "sig", 3),
    ("pubSeed byte 0", "sig", W.OFF_PUBSEED + 0),
    ("pubSeed byte 31", "sig", W.OFF_PUBSEED + 31),
    ("chain 0 byte 0", "sig", W.OFF_CHAINS + 32 * 0 + 0),
    ("chain 10 byte 17", "sig", W.OFF_CHAINS + 32 * 10 + 17),
    ("chain 33 byte 5", "sig", W.OFF_CHAINS + 32 * 33 + 5),
    ("chain 63 byte 31", "sig", W.OFF_CHAINS + 32 * 63 + 31),
    ("checksum chain 64 byte 0", "sig", W.OFF_CHAINS + 32 * 64 + 0),
    ("checksum chain 66 byte 31", "sig", W.OFF_CHAINS + 32 * 66 + 31),
    ("auth level 0 byte 0", "sig", W.OFF_AUTH + 32 * 0 + 0),
    ("auth level 4 byte 9", "sig", W.OFF_AUTH + 32 * 4 + 9),
    ("auth level 9 byte 31", "sig", W.OFF_AUTH + 32 * 9 + 31),
    ("digest byte 0", "digest", 0),
    ("expected root byte 31", "root", 31),
]
assert len(CORRUPTIONS) == 14


def flip(b: bytes, i: int) -> bytes:
    x = bytearray(b)
    x[i] ^= 0x01
    return bytes(x)


def gen_proof(cases):
    valid = []
    for r in range(14):
        case = cases[(r * 5) % len(cases)]
        lv = case["leaves"][r % len(LEAVES)]
        s = lv["sigs"][r % 4]
        valid.append({"digest": s["digest"], "root": case["root"], "leaf": lv["leaf"], "sig": s["sig"]})
    rows = []
    for r, v in enumerate(valid):
        rows.append({"no": r + 1, "corruption": "none", "expected": True, **v})
    for r, (desc, kind, off) in enumerate(CORRUPTIONS):
        v = dict(valid[r])
        v[kind] = h(flip(W.from_hex(v[kind]), off))
        rows.append({"no": 15 + r, "corruption": desc, "expected": False, **v})
    for row in rows:
        got = W.verify(W.from_hex(row["digest"]), W.from_hex(row["root"]), row["leaf"], W.from_hex(row["sig"]))
        assert got == row["expected"], row["no"]
    # key order fixed by schema
    rows = [{k: row[k] for k in ("no", "corruption", "expected", "digest", "root", "leaf", "sig")} for row in rows]
    return {
        "version": "qcloak/v1",
        "notice": "Public test vectors for /proof. Seeds are public and guard nothing. "
                  "Rows 1-14 are valid; row 14+k is row k with the lowest bit of one byte flipped.",
        "source": "rows 1-14: kat/wots.json case (r*5 mod 12), leaf index r mod 6, digest index r mod 4 (r = no-1)",
        "vectors": rows,
    }


def gen_digests(cases):
    vaults = [h(KAT_VAULT), "0x5fbdb2315678afecb367f032d93f642f64180aa3"]
    account = "0x1111111111111111111111111111111111111111"
    to = "0x2222222222222222222222222222222222222222"
    weth = "0x0bd7d308f8e1639fab988df18a8011f41eacad73"
    root_a = cases[0]["root"]
    root_b = cases[1]["root"]
    withdraw, rotate, cancel = [], [], []
    for cid in CHAIN_IDS:
        for vault in vaults:
            for token, amount, leaf in [
                ("0x0000000000000000000000000000000000000000", 1, 0),
                ("0x0000000000000000000000000000000000000000", 10**18, 1023),
                (weth, 123456789, 511),
                (weth, 2**256 - 1, 7),
            ]:
                d = W.withdraw_digest(cid, vault, account, W.from_hex(root_a), token, to, amount, leaf)
                withdraw.append({"chainId": cid, "vault": vault, "account": account, "root": root_a,
                                 "token": token, "to": to, "amount": str(amount), "leaf": leaf, "digest": h(d)})
            d = W.rotate_digest(cid, vault, account, W.from_hex(root_a), W.from_hex(root_b))
            rotate.append({"chainId": cid, "vault": vault, "account": account, "oldRoot": root_a,
                           "newRoot": root_b, "digest": h(d)})
            for nonce in (1, 2, 2**64 - 1):
                d = W.cancel_digest(cid, vault, account, W.from_hex(root_a), nonce)
                cancel.append({"chainId": cid, "vault": vault, "account": account, "root": root_a,
                               "exitNonce": str(nonce), "digest": h(d)})
    return {
        "version": "qcloak/v1",
        "notice": "Digests computed with eth_abi.encode + keccak256 (spec section 6). "
                  "Amounts and nonces are decimal strings.",
        "tags": {"WITHDRAW_TAG": h(W.WITHDRAW_TAG), "ROTATE_TAG": h(W.ROTATE_TAG), "CANCEL_TAG": h(W.CANCEL_TAG)},
        "withdraw": withdraw,
        "rotate": rotate,
        "cancel": cancel,
    }


def dump(obj) -> str:
    return json.dumps(obj, indent=1, ensure_ascii=False) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="compare with files on disk instead of writing")
    ap.add_argument("--jobs", type=int, default=None)
    args = ap.parse_args()
    with ProcessPoolExecutor(max_workers=args.jobs) as ex:
        cases = list(ex.map(build_case, configs()))
    outputs = {
        "wots.json": dump(gen_wots(cases)),
        "proof-vectors.json": dump(gen_proof(cases)),
        "digests.json": dump(gen_digests(cases)),
    }
    KAT_DIR.mkdir(exist_ok=True)
    bad = False
    for name, text in outputs.items():
        p = KAT_DIR / name
        if args.check:
            if not p.exists() or p.read_text() != text:
                print(f"DIFF: kat/{name}", file=sys.stderr)
                bad = True
        else:
            p.write_text(text)
            print(f"wrote kat/{name} ({len(text.encode())} bytes)")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
