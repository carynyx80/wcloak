"""Checks the checked-in kat/*.json against the reference (fast; no tree builds).
Full regeneration check: python3 packages/wots-ref/gen_kat.py --check"""
import json
from pathlib import Path

import wots_ref as W

KAT = Path(__file__).resolve().parents[2] / "kat"
fx = W.from_hex


def load(name):
    return json.loads((KAT / name).read_text())


def test_proof_vectors():
    p = load("proof-vectors.json")["vectors"]
    assert len(p) == 28
    assert [r["no"] for r in p] == list(range(1, 29))
    assert sum(r["expected"] for r in p) == 14
    for r in p:
        assert list(r.keys()) == ["no", "corruption", "expected", "digest", "root", "leaf", "sig"]
        assert W.verify(fx(r["digest"]), fx(r["root"]), r["leaf"], fx(r["sig"])) is r["expected"], r["no"]


def test_wots_signatures_and_seeds():
    k = load("wots.json")
    assert len(k["cases"]) == 12
    for c in k["cases"]:
        sk, pub = W.derive_seeds(fx(c["M"]), c["chainId"], fx(c["vault"]), c["epoch"])
        assert W.to_hex(sk) == c["skSeed"] and W.to_hex(pub) == c["pubSeed"]
        assert W.to_hex(W.account_root(pub, fx(c["merkleRoot"]))) == c["root"]
        for lv in c["leaves"]:
            if lv["leaf"] in (0, 1023) and c["masterIndex"] == 0:
                assert W.to_hex(W.pk_leaf(sk, pub, lv["leaf"])) == lv["pkLeaf"]
            for s in lv["sigs"]:
                assert W.digits(fx(s["digest"])) == s["digits"]
                assert W.verify(fx(s["digest"]), fx(c["root"]), lv["leaf"], fx(s["sig"]))


def test_digests():
    d = load("digests.json")
    for r in d["withdraw"]:
        got = W.withdraw_digest(r["chainId"], r["vault"], r["account"], fx(r["root"]), r["token"], r["to"],
                                int(r["amount"]), r["leaf"])
        assert W.to_hex(got) == r["digest"]
    for r in d["rotate"]:
        assert W.to_hex(W.rotate_digest(r["chainId"], r["vault"], r["account"], fx(r["oldRoot"]), fx(r["newRoot"]))) == r["digest"]
    for r in d["cancel"]:
        assert W.to_hex(W.cancel_digest(r["chainId"], r["vault"], r["account"], fx(r["root"]), int(r["exitNonce"]))) == r["digest"]
