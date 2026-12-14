import functools
import hashlib

import pytest

import wots_ref as W


def test_keccak_not_sha3():
    assert W.keccak256(b"").hex() == "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"
    # The trap: FIPS SHA3-256 of "" differs.
    sha3 = hashlib.sha3_256(b"").hexdigest()
    assert sha3 == "a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a"
    assert W.keccak256(b"").hex() != sha3


def test_sanity_digits_zero():
    d = W.digits(b"\x00" * 32)
    assert d[:64] == [0] * 64
    assert W.checksum(b"\x00" * 32) == 960
    assert d[64:] == [3, 12, 0]


def test_sanity_digits_ff():
    d = W.digits(b"\xff" * 32)
    assert d[:64] == [15] * 64
    assert W.checksum(b"\xff" * 32) == 0
    assert d[64:] == [0, 0, 0]


def test_sanity_digits_pattern():
    m = bytes([0x01, 0x23, 0x45, 0x67, 0x89, 0xAB, 0xCD, 0xEF]) * 4
    d = W.digits(m)
    assert d[:64] == list(range(16)) * 4
    assert W.checksum(m) == 480
    assert d[64:] == [1, 14, 0]
    assert len(d) == 67


def test_adrs_layout():
    a = W.adrs(type=2, leaf=0x11223344, chain=5, step=6, height=7, index=8)
    assert len(a) == 32
    assert a[0:4] == (2).to_bytes(4, "big")
    assert a[4:8] == bytes.fromhex("11223344")
    assert a[8:12] == (5).to_bytes(4, "big")
    assert a[12:16] == (6).to_bytes(4, "big")
    assert a[16:20] == (7).to_bytes(4, "big")
    assert a[20:24] == (8).to_bytes(4, "big")
    assert a[24:32] == b"\x00" * 8
    assert int.from_bytes(a, "big") == (2 << 224) | (0x11223344 << 192) | (5 << 160) | (6 << 128) | (7 << 96) | (8 << 64)


def test_seeds_lengths_and_separation():
    M = W.H(b"test master")
    vault = bytes.fromhex("00" * 19 + "c1")
    a = W.derive_seeds(M, 4663, vault, 0)
    b = W.derive_seeds(M, 46630, vault, 0)
    c = W.derive_seeds(M, 4663, vault, 1)
    assert a[0] != a[1]
    assert len({a, b, c}) == 3
    ctx = W.ctx_bytes(4663, vault, 0)
    assert len(ctx) == 56
    assert a[0] == W.H(b"qcloak/v1/sk-seed" + M + ctx)
    assert a[1] == W.H(b"qcloak/v1/pub-seed" + M + ctx)


def test_fast_leaf_matches_spec_leaf():
    sk_seed, pub_seed = W.H(b"a"), W.H(b"b")
    assert W._pk_leaf_fast(sk_seed, pub_seed, 7) == W.pk_leaf(sk_seed, pub_seed, 7)


@functools.lru_cache(maxsize=1)
def _tree():
    M = W.H(b"pytest master")
    sk_seed, pub_seed = W.derive_seeds(M, 4663, bytes.fromhex("00" * 19 + "c1"), 0)
    return W.build_tree(sk_seed, pub_seed)


@pytest.mark.parametrize("leaf", [0, 1, 513, 1023])
def test_sign_verify_roundtrip(leaf):
    t = _tree()
    for m in (b"\x00" * 32, b"\xff" * 32, W.H(b"msg" + bytes([leaf & 0xFF]))):
        sig = W.sign(t, leaf, m)
        assert len(sig) == 2500
        assert W.verify(m, t.root, leaf, sig)
        # wrong leaf / root / digest
        assert not W.verify(m, t.root, (leaf + 1) % 1024, sig)
        assert not W.verify(W.H(m), t.root, leaf, sig)
        assert not W.verify(m, W.H(t.root), leaf, sig)


def test_auth_path_reconstructs_merkle_root():
    t = _tree()
    assert t.root == W.account_root(t.pub_seed, t.merkle_root)
    assert len(t.nodes_flat()) == 2047


def test_one_bit_flip_rejected():
    t = _tree()
    m = W.H(b"bitflip")
    sig = W.sign(t, 300, m)
    assert W.verify(m, t.root, 300, sig)
    for pos in [0, 3, 4, 35, 36, 36 + 32 * 10 + 17, 2179, 2180, 2499]:
        for bit in (0, 7):
            bad = bytearray(sig)
            bad[pos] ^= 1 << bit
            assert not W.verify(m, t.root, 300, bytes(bad)), (pos, bit)


def test_malformed_inputs_false():
    t = _tree()
    m = W.H(b"x")
    sig = W.sign(t, 5, m)
    assert not W.verify(m, t.root, 5, sig[:-1])
    assert not W.verify(m, t.root, 5, sig + b"\x00")
    assert not W.verify(m, t.root, 1024, sig)
    assert not W.verify(m, t.root, 5, b"")


def test_digest_tags():
    assert W.WITHDRAW_TAG == W.H(b"qcloak/v1/withdraw")
    assert W.ROTATE_TAG == W.H(b"qcloak/v1/rotate")
    assert W.CANCEL_TAG == W.H(b"qcloak/v1/cancel")


def test_digests_manual_encoding():
    vault = bytes.fromhex("00" * 19 + "c1")
    acct = bytes.fromhex("11" * 20)
    root = W.H(b"root")
    got = W.cancel_digest(4663, vault, acct, root, 7)
    manual = W.H(W.CANCEL_TAG + W.u256(4663) + b"\x00" * 12 + vault + b"\x00" * 12 + acct + root + W.u256(7))
    assert got == manual
