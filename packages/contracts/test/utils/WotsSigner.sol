// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title WotsSigner (TEST ONLY)
/// @notice In-EVM WOTS+ signer for test fixtures, written from spec section 5.4-5.6 in plain Solidity (no shared code
///         with the verifier's Yul). Needs the precomputed tree nodes (2047 x 32 bytes, level 0 first) for auth paths.
///         Cross-checked against the Python reference signer (ffi) and kat/wots.json in WotsVerifier.t.sol.
library WotsSigner {
    struct Tree {
        bytes32 skSeed;
        bytes32 pubSeed;
        bytes32 merkleRoot;
        bytes32 root;
        bytes nodes;
    }

    function adrs(uint256 t, uint256 leaf, uint256 chain_, uint256 step, uint256 height, uint256 index)
        internal
        pure
        returns (bytes32)
    {
        return bytes32((t << 224) | (leaf << 192) | (chain_ << 160) | (step << 128) | (height << 96) | (index << 64));
    }

    function digits(bytes32 m) internal pure returns (uint8[67] memory d) {
        uint256 csum = 0;
        for (uint256 j = 0; j < 32; ++j) {
            uint8 b = uint8(m[j]);
            d[2 * j] = b >> 4;
            d[2 * j + 1] = b & 0x0f;
            csum += (15 - (b >> 4)) + (15 - (b & 0x0f));
        }
        d[64] = uint8((csum >> 8) & 0xf);
        d[65] = uint8((csum >> 4) & 0xf);
        d[66] = uint8(csum & 0xf);
    }

    function node(Tree memory t, uint256 h, uint256 i) internal pure returns (bytes32 v) {
        uint256 off = (2048 - (2048 >> h)) + i;
        bytes memory nodes = t.nodes;
        require(nodes.length == 2047 * 32, "WotsSigner: bad nodes");
        assembly {
            v := mload(add(add(nodes, 0x20), mul(off, 0x20)))
        }
    }

    function authPath(Tree memory t, uint32 leaf) internal pure returns (bytes32[10] memory auth) {
        for (uint256 h = 0; h < 10; ++h) {
            auth[h] = node(t, h, (uint256(leaf) >> h) ^ 1);
        }
    }

    function sign(Tree memory t, uint32 leaf, bytes32 m) internal pure returns (bytes memory) {
        return signWithAuth(t.skSeed, t.pubSeed, authPath(t, leaf), leaf, m);
    }

    function signWithAuth(bytes32 skSeed, bytes32 pubSeed, bytes32[10] memory auth, uint32 leaf, bytes32 m)
        internal
        pure
        returns (bytes memory sig)
    {
        require(leaf < 1024, "WotsSigner: leaf");
        uint8[67] memory d = digits(m);
        bytes32[67] memory sigma;
        for (uint256 c = 0; c < 67; ++c) {
            bytes32 x = keccak256(abi.encodePacked(skSeed, adrs(4, leaf, c, 0, 0, 0)));
            for (uint256 s = 0; s < d[c]; ++s) {
                x = keccak256(abi.encodePacked(pubSeed, adrs(0, leaf, c, s, 0, 0), x));
            }
            sigma[c] = x;
        }
        sig = abi.encodePacked(leaf, pubSeed, sigma, auth);
        require(sig.length == 2500, "WotsSigner: len");
    }
}
