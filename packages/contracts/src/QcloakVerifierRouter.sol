// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IKeyedVerifier} from "./interfaces/IKeyedVerifier.sol";

/// @title QcloakVerifierRouter
/// @notice Maps scheme ids to verifier implementations (1 = ECDSA, 2 = WOTS+) for apps that want a scheme-agnostic
///         entry point. The admin can repoint schemes. QcloakVault never reads this router.
contract QcloakVerifierRouter {
    address public admin;
    address public pendingAdmin;
    mapping(uint8 => address) public verifiers;

    event VerifierSet(uint8 indexed scheme, address impl);
    event AdminTransferStarted(address indexed to);
    event AdminTransferred(address indexed from, address indexed to);

    error NotAdmin();
    error NotPendingAdmin();
    error ZeroAddress();
    error LengthMismatch();

    /// @param admin_ initial admin (multisig in production)
    /// @param schemes initial scheme ids to set
    /// @param impls implementation for each scheme id
    constructor(address admin_, uint8[] memory schemes, address[] memory impls) {
        if (admin_ == address(0)) revert ZeroAddress();
        if (schemes.length != impls.length) revert LengthMismatch();
        admin = admin_;
        emit AdminTransferred(address(0), admin_);
        for (uint256 i = 0; i < schemes.length; ++i) {
            verifiers[schemes[i]] = impls[i];
            emit VerifierSet(schemes[i], impls[i]);
        }
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    /// @notice Admin only. impl may be 0 to remove a scheme.
    function setVerifier(uint8 scheme, address impl) external onlyAdmin {
        verifiers[scheme] = impl;
        emit VerifierSet(scheme, impl);
    }

    /// @notice Admin only; step one of two. `to = 0` cancels a pending transfer.
    function transferAdmin(address to) external onlyAdmin {
        pendingAdmin = to;
        emit AdminTransferStarted(to);
    }

    /// @notice Pending admin only; step two of two.
    function acceptAdmin() external {
        address to = pendingAdmin;
        if (msg.sender != to || to == address(0)) revert NotPendingAdmin();
        address from = admin;
        admin = to;
        pendingAdmin = address(0);
        emit AdminTransferred(from, to);
    }

    /// @notice Returns false if the scheme is unset, the implementation has no code, reverts or returns garbage.
    function verify(uint8 scheme, bytes32 digest, bytes calldata key, bytes calldata sig) external view returns (bool) {
        address impl = verifiers[scheme];
        if (impl == address(0) || impl.code.length == 0) return false;
        bytes memory data = abi.encodeCall(IKeyedVerifier.verify, (digest, key, sig));
        bool ok;
        uint256 result;
        assembly ("memory-safe") {
            ok := staticcall(gas(), impl, add(data, 0x20), mload(data), 0, 0x20)
            ok := and(ok, gt(returndatasize(), 0x1f))
            result := mload(0)
        }
        return ok && result == 1;
    }
}
