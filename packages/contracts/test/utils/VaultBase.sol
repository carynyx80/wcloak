// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Fixtures} from "./Fixtures.sol";
import {WotsSigner} from "./WotsSigner.sol";
import {WotsVerifier} from "../../src/WotsVerifier.sol";
import {QcloakVault} from "../../src/QcloakVault.sol";
import {IWotsVerifier} from "../../src/interfaces/IWotsVerifier.sol";
import {MockERC20} from "./Tokens.sol";

abstract contract VaultBase is Fixtures {
    using WotsSigner for WotsSigner.Tree;

    WotsVerifier internal verifier;
    QcloakVault internal vault;
    MockERC20 internal usd;

    address internal owner = makeAddr("owner");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal relayer = makeAddr("relayer");
    address internal dest = makeAddr("dest");

    WotsSigner.Tree internal tA; // alice's first tree
    WotsSigner.Tree internal tB; // bob's tree
    WotsSigner.Tree internal tA2; // alice's rotation target

    // mirror of vault events for vm.expectEmit
    event RootSet(address indexed account, bytes32 indexed root);
    event RootRotated(address indexed account, bytes32 indexed oldRoot, bytes32 indexed newRoot);
    event RootRetired(address indexed account, bytes32 indexed root);
    event KeyUsed(bytes32 indexed root, uint32 leaf, uint8 action);
    event Deposited(address indexed account, address indexed token, uint256 amount);
    event Withdrawn(address indexed account, address indexed token, address to, uint256 amount, uint32 leaf);
    event ExitRequested(address indexed account, uint64 indexed nonce, address to, uint64 unlockAt, uint64 expiresAt);
    event ExitCancelled(address indexed account, uint64 indexed nonce, uint32 leaf, bool wasPending);
    event ExitExecuted(address indexed account, uint64 indexed nonce, address to);
    event ExitTransfer(address indexed account, address indexed token, address to, uint256 amount, bool ok);
    event ClosedClaim(address indexed account, address indexed token, address to, uint256 amount);
    event SurplusSwept(address indexed token, address to, uint256 amount);

    function setUp() public virtual {
        verifier = new WotsVerifier();
        vault = new QcloakVault(IWotsVerifier(address(verifier)), owner);
        usd = new MockERC20("USD");
        tA = loadTree(0);
        tB = loadTree(1);
        tA2 = loadTree(2);
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
    }

    // ------------------------------------------------------------------ helpers

    function _setRoot(address who, WotsSigner.Tree memory t) internal {
        vm.prank(who);
        vault.setRoot(t.root);
    }

    function _depositNative(address who, uint256 amount) internal {
        vm.prank(who);
        vault.depositNative{value: amount}();
    }

    function _depositToken(address who, MockERC20 token, uint256 amount) internal {
        token.mint(who, amount);
        vm.startPrank(who);
        token.approve(address(vault), amount);
        vault.deposit(address(token), amount);
        vm.stopPrank();
    }

    function _withdrawSig(
        WotsSigner.Tree memory t,
        address account,
        address token,
        address to,
        uint256 amount,
        uint32 leaf
    ) internal view returns (bytes memory) {
        return t.sign(leaf, vault.withdrawDigest(account, token, to, amount, leaf));
    }

    function _withdraw(
        WotsSigner.Tree memory t,
        address account,
        address token,
        address to,
        uint256 amount,
        uint32 leaf
    ) internal {
        bytes memory sig = _withdrawSig(t, account, token, to, amount, leaf);
        vm.prank(account);
        vault.withdraw(token, to, amount, leaf, sig);
    }

    function _cancelSig(WotsSigner.Tree memory t, address account, uint64 nonce, uint32 leaf)
        internal
        view
        returns (bytes memory)
    {
        return t.sign(leaf, vault.cancelDigest(account, nonce));
    }

    function _rotate(
        address account,
        WotsSigner.Tree memory oldT,
        uint32 oldLeaf,
        WotsSigner.Tree memory newT,
        uint32 newLeaf
    ) internal {
        bytes32 d = vault.rotateDigest(account, oldT.root, newT.root);
        bytes memory oldSig = oldT.sign(oldLeaf, d);
        bytes memory newSig = newT.sign(newLeaf, d);
        vm.prank(account);
        vault.rotateRoot(newT.root, oldLeaf, oldSig, newLeaf, newSig);
    }

    function _requestExit(address account, address to) internal returns (uint64 unlockAt, uint64 expiresAt) {
        vm.prank(account);
        vault.requestExit(to);
        (, , unlockAt, expiresAt) = vault.pendingExit(account);
    }

    function _state(address account) internal view returns (uint8 s) {
        (s,) = vault.exitState(account);
    }
}
