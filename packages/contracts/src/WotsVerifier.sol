// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IWotsVerifier} from "./interfaces/IWotsVerifier.sol";
import {IKeyedVerifier} from "./interfaces/IKeyedVerifier.sol";

/// @title WotsVerifier
/// @notice Stateless WOTS+ verifier (spec section 5.7). n = 32, w = 16, len = 67, Merkle height 10.
/// @dev Signature layout: u32 leaf (4) | pubSeed (32) | sigma_0..sigma_66 (67 x 32) | auth_0..auth_9 (10 x 32).
///      ADRS word = (type << 224) | (leaf << 192) | (chain << 160) | (step << 128) | (height << 96) | (index << 64).
///      Never reverts on malformed input: wrong length, out-of-range leaf or a header mismatch return false.
contract WotsVerifier is IWotsVerifier, IKeyedVerifier {
    uint256 internal constant _SIG_BYTES = 2500;
    uint256 internal constant _LEAVES = 1024;

    /// @inheritdoc IWotsVerifier
    function SIG_BYTES() external pure returns (uint256) {
        return _SIG_BYTES;
    }

    /// @inheritdoc IWotsVerifier
    function LEAVES() external pure returns (uint256) {
        return _LEAVES;
    }

    /// @inheritdoc IWotsVerifier
    function verify(bytes32 digest, bytes32 root, uint32 leaf, bytes calldata sig) external pure returns (bool) {
        return _verify(digest, root, leaf, sig);
    }

    /// @notice IKeyedVerifier entry point. key = abi.encode(bytes32 root, uint32 leaf) (64 bytes).
    function verify(bytes32 digest, bytes calldata key, bytes calldata sig) external pure returns (bool) {
        if (key.length != 64) return false;
        bytes32 root;
        uint256 leafWord;
        assembly ("memory-safe") {
            root := calldataload(key.offset)
            leafWord := calldataload(add(key.offset, 0x20))
        }
        if (leafWord >= _LEAVES) return false;
        return _verify(digest, root, leafWord, sig);
    }

    function _verify(bytes32 digest, bytes32 root, uint256 leaf, bytes calldata sig) internal pure returns (bool) {
        if (sig.length != _SIG_BYTES || leaf >= _LEAVES) return false;
        uint256 offset;
        uint256 header;
        assembly ("memory-safe") {
            offset := sig.offset
            header := shr(224, calldataload(offset))
        }
        if (header != leaf) return false;
        return _computeRoot(digest, leaf, offset) == root;
    }

    /// @dev Recomputes the account root from a 2,500-byte signature at calldata offset `off`.
    ///      Caller must have checked the length and that leaf < 1024.
    function _computeRoot(bytes32 digest, uint256 leaf, uint256 off) internal pure returns (bytes32 r) {
        assembly ("memory-safe") {
            // p: 128-byte scratch [pubSeed | ADRS | a | b], reused for every chain step and tree node.
            // q: 2,208-byte leaf compression buffer [pubSeed | ADRS(1, leaf) | e_0 .. e_66].
            // Both live past the free memory pointer and are never allocated.
            // Chain step ADRS(type 0, leaf, chain c, step s): the step field is bits 128..159, so step + 1 = +2^128.
            let p := mload(0x40)
            let adrsPtr := add(p, 0x20)
            let xPtr := add(p, 0x40)
            mstore(p, calldataload(add(off, 4)))
            mstore(add(p, 0x80), mload(p))
            mstore(add(p, 0xa0), or(shl(224, 1), shl(192, leaf)))

            // Chains 0..66. Message digit c < 64 = nibble c of the digest (high nibble first); checksum
            // C = 960 - sum(d) gives digits (C>>8)&15, (C>>4)&15, C&15 for chains 64, 65, 66.
            let sum := 0
            for { let c := 0 } lt(c, 67) { c := add(c, 1) } {
                let adrs := or(shl(192, leaf), shl(160, c))
                let end := or(adrs, shl(128, 15))
                switch lt(c, 64)
                case 1 {
                    let d := and(shr(sub(4, shl(2, and(c, 1))), byte(shr(1, c), digest)), 0xf)
                    sum := add(sum, d)
                    adrs := or(adrs, shl(128, d))
                }
                default { adrs := or(adrs, shl(128, and(shr(shl(2, sub(66, c)), sub(960, sum)), 0xf))) }
                mstore(xPtr, calldataload(add(add(off, 36), shl(5, c))))
                for {} lt(adrs, end) { adrs := add(adrs, 0x100000000000000000000000000000000) } {
                    mstore(adrsPtr, adrs)
                    mstore(xPtr, keccak256(p, 0x60))
                }
                // e_c -> q[64 + 32c], q = p + 128
                mstore(add(add(p, 0xc0), shl(5, c)), mload(xPtr))
            }

            // Leaf public key over q = p + 128, then the Merkle path over heights 1..10 (auth_h at off + 2180 + 32h).
            r := keccak256(add(p, 0x80), 2208)
            let idx := leaf
            for { let h := 0 } lt(h, 10) { h := add(h, 1) } {
                mstore(adrsPtr, or(shl(224, 2), or(shl(96, add(h, 1)), shl(64, shr(1, idx)))))
                switch and(idx, 1)
                case 0 {
                    mstore(xPtr, r)
                    mstore(add(p, 0x60), calldataload(add(add(off, 2180), shl(5, h))))
                }
                default {
                    mstore(xPtr, calldataload(add(add(off, 2180), shl(5, h))))
                    mstore(add(p, 0x60), r)
                }
                r := keccak256(p, 0x80)
                idx := shr(1, idx)
            }

            // Account root = H(pubSeed | ADRS(3) | merkleRoot).
            mstore(adrsPtr, shl(224, 3))
            mstore(xPtr, r)
            r := keccak256(p, 0x60)
        }
    }
}
