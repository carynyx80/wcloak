"""Qcloak WOTS+ reference implementation (Python).

Written from docs/SPEC.md sections 4, 5 and 6 only. This file is the
independent cross-language reference: it implements keygen, signing,
verification, digit/checksum computation, ADRS encoding, seed derivation and
the vault message digests. Everything here is public-data / test tooling; it
is NOT meant to hold real user secrets.

Conventions (spec section 4):
  * integers inside hashed strings are big-endian fixed width (u32 = 4 bytes,
    u256 = 32 bytes); addresses inside packed strings are the raw 20 bytes;
  * H = Keccak-256 (original Keccak padding, NOT FIPS SHA3-256).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Optional, Sequence

from Crypto.Hash import keccak as _keccak

# --------------------------------------------------------------------------
# 5.1 Parameters
# --------------------------------------------------------------------------
N = 32
W = 16
LEN1 = 64
LEN2 = 3
LEN = 67
STEPS = 15
H_TREE = 10
LEAVES = 1024
SIG_BYTES = 4 + 32 + LEN * 32 + H_TREE * 32  # 2500
assert SIG_BYTES == 2500

# ADRS types (5.2)
T_CHAIN = 0
T_LEAF_PK = 1
T_TREE_NODE = 2
T_ROOT = 3
T_SECRET = 4

# Signature layout offsets (5.6)
OFF_LEAF = 0
OFF_PUBSEED = 4
OFF_CHAINS = 36
OFF_AUTH = OFF_CHAINS + LEN * 32  # 2180


def H(data: bytes) -> bytes:
    """Keccak-256 (Ethereum keccak256)."""
    return _keccak.new(data=data, digest_bits=256).digest()


keccak256 = H


def u32(x: int) -> bytes:
    if not 0 <= x < 1 << 32:
        raise ValueError("u32 out of range")
    return x.to_bytes(4, "big")


def u256(x: int) -> bytes:
    if not 0 <= x < 1 << 256:
        raise ValueError("u256 out of range")
    return x.to_bytes(32, "big")


def to_hex(b: bytes) -> str:
    return "0x" + b.hex()


def from_hex(s: str) -> bytes:
    s = s[2:] if s.startswith(("0x", "0X")) else s
    return bytes.fromhex(s)


# --------------------------------------------------------------------------
# 5.2 ADRS
# --------------------------------------------------------------------------
def adrs_int(type: int = 0, leaf: int = 0, chain: int = 0, step: int = 0,
             height: int = 0, index: int = 0) -> int:
    for v in (type, leaf, chain, step, height, index):
        if not 0 <= v < 1 << 32:
            raise ValueError("ADRS field out of u32 range")
    return ((type << 224) | (leaf << 192) | (chain << 160) | (step << 128)
            | (height << 96) | (index << 64))


def adrs(type: int = 0, leaf: int = 0, chain: int = 0, step: int = 0,
         height: int = 0, index: int = 0) -> bytes:
    """32-byte ADRS: type|leaf|chain|step|height|index (u32 BE each) | 8 zero bytes."""
    return u256(adrs_int(type, leaf, chain, step, height, index))


# --------------------------------------------------------------------------
# 5.3 Seeds
# --------------------------------------------------------------------------
SK_SEED_TAG = b"qcloak/v1/sk-seed"
PUB_SEED_TAG = b"qcloak/v1/pub-seed"


def ctx_bytes(chain_id: int, vault: bytes, epoch: int) -> bytes:
    if len(vault) != 20:
        raise ValueError("vault must be 20 bytes")
    c = u256(chain_id) + vault + u32(epoch)
    assert len(c) == 56
    return c


def derive_seeds(M: bytes, chain_id: int, vault: bytes, epoch: int) -> tuple[bytes, bytes]:
    """Returns (skSeed, pubSeed)."""
    if len(M) != 32:
        raise ValueError("master secret must be 32 bytes")
    ctx = ctx_bytes(chain_id, vault, epoch)
    return H(SK_SEED_TAG + M + ctx), H(PUB_SEED_TAG + M + ctx)


# --------------------------------------------------------------------------
# 5.5 Digits and checksum
# --------------------------------------------------------------------------
def digits(m: bytes) -> list[int]:
    if len(m) != 32:
        raise ValueError("digest must be 32 bytes")
    d = []
    for b in m:
        d.append(b >> 4)
        d.append(b & 0x0F)
    C = sum(15 - x for x in d)
    d.append((C >> 8) & 0xF)
    d.append((C >> 4) & 0xF)
    d.append(C & 0xF)
    return d


def checksum(m: bytes) -> int:
    return sum(15 - x for x in digits(m)[:LEN1])


# --------------------------------------------------------------------------
# 5.4 Hash functions
# --------------------------------------------------------------------------
_Z4 = b"\x00\x00\x00\x00"
_Z8 = b"\x00" * 8
_Z16 = b"\x00" * 16
_STEP_BYTES = [u32(s) + _Z16 for s in range(16)]  # step u32 + height,index,zero


def _chain_prefix(pub_seed: bytes, leaf: int, c: int) -> bytes:
    # pubSeed ‖ ADRS bytes 0..12 (type=0, leaf, chain)
    return pub_seed + _Z4 + u32(leaf) + u32(c)


def sk(sk_seed: bytes, leaf: int, c: int) -> bytes:
    return H(sk_seed + adrs(T_SECRET, leaf=leaf, chain=c))


def F(pub_seed: bytes, leaf: int, c: int, s: int, x: bytes) -> bytes:
    return H(pub_seed + adrs(T_CHAIN, leaf=leaf, chain=c, step=s) + x)


def chain(pub_seed: bytes, x: bytes, leaf: int, c: int, start: int, count: int) -> bytes:
    """chain(x, leaf, c, from, count): x = F(leaf, c, s, x) for s = from..from+count-1."""
    if start < 0 or count < 0 or start + count > STEPS:
        raise ValueError("chain range out of bounds")
    pre = _chain_prefix(pub_seed, leaf, c)
    kn = _keccak.new
    for s in range(start, start + count):
        x = kn(data=pre + _STEP_BYTES[s] + x, digest_bits=256).digest()
    return x


def chain_end(sk_seed: bytes, pub_seed: bytes, leaf: int, c: int) -> bytes:
    return chain(pub_seed, sk(sk_seed, leaf, c), leaf, c, 0, STEPS)


def pk_leaf_from_ends(pub_seed: bytes, leaf: int, ends: Sequence[bytes]) -> bytes:
    assert len(ends) == LEN
    return H(pub_seed + adrs(T_LEAF_PK, leaf=leaf) + b"".join(ends))


def pk_leaf(sk_seed: bytes, pub_seed: bytes, leaf: int) -> bytes:
    return pk_leaf_from_ends(pub_seed, leaf,
                             [chain_end(sk_seed, pub_seed, leaf, c) for c in range(LEN)])


def tree_node_hash(pub_seed: bytes, h: int, i: int, left: bytes, right: bytes) -> bytes:
    return H(pub_seed + adrs(T_TREE_NODE, height=h, index=i) + left + right)


def account_root(pub_seed: bytes, merkle_root: bytes) -> bytes:
    return H(pub_seed + adrs(T_ROOT) + merkle_root)


# --------------------------------------------------------------------------
# Tree
# --------------------------------------------------------------------------
@dataclass
class Tree:
    sk_seed: bytes
    pub_seed: bytes
    levels: list[list[bytes]]  # levels[h][i] = node(h, i); levels[0] = pkLeaf

    @property
    def merkle_root(self) -> bytes:
        return self.levels[H_TREE][0]

    @property
    def root(self) -> bytes:
        return account_root(self.pub_seed, self.merkle_root)

    def node(self, h: int, i: int) -> bytes:
        return self.levels[h][i]

    def pk_leaf(self, leaf: int) -> bytes:
        return self.levels[0][leaf]

    def auth_path(self, leaf: int) -> list[bytes]:
        return [self.levels[h][(leaf >> h) ^ 1] for h in range(H_TREE)]

    def nodes_flat(self) -> list[bytes]:
        """All 2047 nodes: level 0 (1024 leaves), level 1 (512), ..., level 10 (1)."""
        return [n for lvl in self.levels for n in lvl]


def _pk_leaf_fast(sk_seed: bytes, pub_seed: bytes, leaf: int) -> bytes:
    kn = _keccak.new
    lb = u32(leaf)
    sec_pre = sk_seed + b"\x00\x00\x00\x04" + lb  # ADRS type=4, leaf
    ends = []
    steps = _STEP_BYTES
    for c in range(LEN):
        cb = u32(c)
        x = kn(data=sec_pre + cb + _Z16 + _Z4, digest_bits=256).digest()
        pre = pub_seed + _Z4 + lb + cb
        for s in range(STEPS):
            x = kn(data=pre + steps[s] + x, digest_bits=256).digest()
        ends.append(x)
    return H(pub_seed + adrs(T_LEAF_PK, leaf=leaf) + b"".join(ends))


def build_levels_from_leaves(pub_seed: bytes, leaves: list[bytes]) -> list[list[bytes]]:
    levels = [list(leaves)]
    for h in range(1, H_TREE + 1):
        prev = levels[-1]
        levels.append([tree_node_hash(pub_seed, h, i, prev[2 * i], prev[2 * i + 1])
                       for i in range(len(prev) // 2)])
    return levels


def build_tree(sk_seed: bytes, pub_seed: bytes,
               on_progress: Optional[Callable[[int, int], None]] = None) -> Tree:
    leaves = []
    for leaf in range(LEAVES):
        leaves.append(_pk_leaf_fast(sk_seed, pub_seed, leaf))
        if on_progress and (leaf + 1) % 64 == 0:
            on_progress(leaf + 1, LEAVES)
    return Tree(sk_seed, pub_seed, build_levels_from_leaves(pub_seed, leaves))


def tree_from_nodes(sk_seed: bytes, pub_seed: bytes, flat: Sequence[bytes]) -> Tree:
    assert len(flat) == 2 * LEAVES - 1
    levels, off, width = [], 0, LEAVES
    for _ in range(H_TREE + 1):
        levels.append(list(flat[off:off + width]))
        off += width
        width //= 2
    return Tree(sk_seed, pub_seed, levels)


# --------------------------------------------------------------------------
# 5.6 Signing
# --------------------------------------------------------------------------
def sign(tree: Tree, leaf: int, m: bytes) -> bytes:
    if not 0 <= leaf < LEAVES:
        raise ValueError("leaf out of range")
    d = digits(m)
    sigma = [chain(tree.pub_seed, sk(tree.sk_seed, leaf, c), leaf, c, 0, d[c]) for c in range(LEN)]
    out = u32(leaf) + tree.pub_seed + b"".join(sigma) + b"".join(tree.auth_path(leaf))
    assert len(out) == SIG_BYTES
    return out


# --------------------------------------------------------------------------
# 5.7 Verification
# --------------------------------------------------------------------------
def verify(m: bytes, root: bytes, leaf: int, sig: bytes) -> bool:
    try:
        if len(sig) != SIG_BYTES or len(m) != 32 or len(root) != 32:
            return False
        if not 0 <= leaf < LEAVES:
            return False
        if int.from_bytes(sig[0:4], "big") != leaf:
            return False
        pub_seed = sig[OFF_PUBSEED:OFF_PUBSEED + 32]
        d = digits(m)
        ends = []
        for c in range(LEN):
            s = sig[OFF_CHAINS + 32 * c:OFF_CHAINS + 32 * c + 32]
            ends.append(chain(pub_seed, s, leaf, c, d[c], STEPS - d[c]))
        x = pk_leaf_from_ends(pub_seed, leaf, ends)
        idx = leaf
        for h in range(H_TREE):
            a = sig[OFF_AUTH + 32 * h:OFF_AUTH + 32 * h + 32]
            ad = adrs(T_TREE_NODE, height=h + 1, index=idx >> 1)
            if idx & 1 == 0:
                x = H(pub_seed + ad + x + a)
            else:
                x = H(pub_seed + ad + a + x)
            idx >>= 1
        return account_root(pub_seed, x) == root
    except Exception:  # never raise on malformed input
        return False


# --------------------------------------------------------------------------
# 6. Message digests
# --------------------------------------------------------------------------
WITHDRAW_TAG = H(b"qcloak/v1/withdraw")
ROTATE_TAG = H(b"qcloak/v1/rotate")
CANCEL_TAG = H(b"qcloak/v1/cancel")


def _addr(a) -> str:
    if isinstance(a, bytes):
        assert len(a) == 20
        return to_hex(a)
    return a


def withdraw_digest(chain_id: int, vault, account, root: bytes, token, to,
                    amount: int, leaf: int) -> bytes:
    from eth_abi import encode
    return H(encode(
        ["bytes32", "uint256", "address", "address", "bytes32", "address", "address", "uint256", "uint256"],
        [WITHDRAW_TAG, chain_id, _addr(vault), _addr(account), root, _addr(token), _addr(to), amount, leaf]))


def rotate_digest(chain_id: int, vault, account, old_root: bytes, new_root: bytes) -> bytes:
    from eth_abi import encode
    return H(encode(
        ["bytes32", "uint256", "address", "address", "bytes32", "bytes32"],
        [ROTATE_TAG, chain_id, _addr(vault), _addr(account), old_root, new_root]))


def cancel_digest(chain_id: int, vault, account, root: bytes, exit_nonce: int) -> bytes:
    from eth_abi import encode
    return H(encode(
        ["bytes32", "uint256", "address", "address", "bytes32", "uint256"],
        [CANCEL_TAG, chain_id, _addr(vault), _addr(account), root, exit_nonce]))
