// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IKeyedVerifier} from "./interfaces/IKeyedVerifier.sol";

/// @title EcdsaVerifier
/// @notice secp256k1 verifier for the router (scheme 1). key = abi.encode(address signer); sig = r | s | v (65 bytes).
///         Rejects high-s, v not in {27, 28}, a zero signer and malformed lengths. Never reverts.
contract EcdsaVerifier is IKeyedVerifier {
    /// @dev secp256k1n / 2
    uint256 internal constant _HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    function verify(bytes32 digest, bytes calldata key, bytes calldata sig) external view returns (bool) {
        if (key.length != 32 || sig.length != 65) return false;
        uint256 keyWord;
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly ("memory-safe") {
            keyWord := calldataload(key.offset)
            r := calldataload(sig.offset)
            s := calldataload(add(sig.offset, 0x20))
            v := byte(0, calldataload(add(sig.offset, 0x40)))
        }
        if (keyWord >> 160 != 0 || keyWord == 0) return false;
        if (v != 27 && v != 28) return false;
        if (uint256(s) > _HALF_N) return false;
        address recovered = ecrecover(digest, v, r, s);
        return recovered != address(0) && recovered == address(uint160(keyWord));
    }
}
