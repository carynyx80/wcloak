"""Disk cache for built WOTS+ trees (public KAT / test tooling only).

A tree is 2047 nodes x 32 bytes. The cache key is keccak256(skSeed ‖ pubSeed),
so the file name reveals nothing beyond what the seeds already reveal. Do not
point this at real user secrets: the node file is stored unencrypted.
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import wots_ref as W

DEFAULT_DIR = Path(os.environ.get("QCLOAK_TREE_CACHE", Path(__file__).resolve().parent / ".cache"))


def load_or_build(sk_seed: bytes, pub_seed: bytes, cache_dir: Path | None = DEFAULT_DIR) -> W.Tree:
    path = None
    if cache_dir is not None:
        key = W.H(sk_seed + pub_seed).hex()
        path = Path(cache_dir) / f"tree-{key}.bin"
        if path.exists():
            raw = path.read_bytes()
            if len(raw) == 2047 * 32:
                flat = [raw[i * 32:(i + 1) * 32] for i in range(2047)]
                t = W.tree_from_nodes(sk_seed, pub_seed, flat)
                # cheap integrity check: recompute internal levels from the leaves
                levels = W.build_levels_from_leaves(pub_seed, t.levels[0])
                if levels[W.H_TREE][0] == t.merkle_root:
                    return t
    t = W.build_tree(sk_seed, pub_seed)
    if path is not None:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=path.parent)
            with os.fdopen(fd, "wb") as f:
                f.write(b"".join(t.nodes_flat()))
            os.replace(tmp, path)
        except OSError:
            pass
    return t
