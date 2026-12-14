// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title QcloakKeys
/// @notice Public, informational directory of post-quantum roots. The vault never reads it.
contract QcloakKeys {
    mapping(address => bytes32) public latestAnnounced;

    event RootAnnounced(address indexed account, bytes32 indexed root);

    function announce(bytes32 root) external {
        latestAnnounced[msg.sender] = root;
        emit RootAnnounced(msg.sender, root);
    }
}
