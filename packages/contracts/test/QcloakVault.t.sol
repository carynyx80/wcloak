// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {stdStorage, StdStorage} from "forge-std/Test.sol";
import {VaultBase} from "./utils/VaultBase.sol";
import {WotsSigner} from "./utils/WotsSigner.sol";
import {QcloakVault} from "../src/QcloakVault.sol";
import {IWotsVerifier} from "../src/interfaces/IWotsVerifier.sol";
import {MockERC20, RejectingReceiver, ForceSend} from "./utils/Tokens.sol";

contract QcloakVaultTest is VaultBase {
    using WotsSigner for WotsSigner.Tree;
    using stdStorage for StdStorage;

    // ================================================================ constructor & constants

    function test_Constructor() public view {
        assertEq(address(vault.verifier()), address(verifier));
        assertEq(vault.owner(), owner);
        assertEq(vault.NATIVE(), address(0));
        assertEq(vault.EXIT_DELAY(), 14 days);
        assertEq(vault.EXIT_WINDOW(), 7 days);
        assertEq(vault.LEAVES(), 1024);
        assertEq(vault.MAX_TOKENS_PER_ACCOUNT(), 32);
        assertEq(vault.WITHDRAW_TAG(), keccak256("qcloak/v1/withdraw"));
        assertEq(vault.ROTATE_TAG(), keccak256("qcloak/v1/rotate"));
        assertEq(vault.CANCEL_TAG(), keccak256("qcloak/v1/cancel"));
    }

    function test_Constructor_RevertZeroAddress() public {
        vm.expectRevert(QcloakVault.ZeroAddress.selector);
        new QcloakVault(IWotsVerifier(address(0)), owner);
        vm.expectRevert(QcloakVault.ZeroAddress.selector);
        new QcloakVault(IWotsVerifier(address(verifier)), address(0));
    }

    // ================================================================ setRoot

    function test_SetRoot() public {
        vm.expectEmit(true, true, true, true, address(vault));
        emit RootSet(alice, tA.root);
        _setRoot(alice, tA);
        assertEq(vault.rootOf(alice), tA.root);
        assertEq(vault.rootOwner(tA.root), alice);
        assertFalse(vault.rootRetired(tA.root));
    }

    function test_SetRoot_RevertZeroRoot() public {
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroRoot.selector);
        vault.setRoot(bytes32(0));
    }

    function test_SetRoot_RevertAccountClosed() public {
        _closeAccount(alice);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.AccountClosed.selector);
        vault.setRoot(tA2.root);
    }

    function test_SetRoot_RevertRootAlreadySet() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.RootAlreadySet.selector);
        vault.setRoot(tA2.root);
    }

    function test_SetRoot_RevertRootOwnedByOther() public {
        _setRoot(alice, tA);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.RootUnavailable.selector, tA.root));
        vault.setRoot(tA.root);
    }

    function test_SetRoot_RevertRetiredRoot() public {
        _setRoot(alice, tA);
        _rotate(alice, tA, 0, tA2, 0);
        assertTrue(vault.rootRetired(tA.root));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.RootUnavailable.selector, tA.root));
        vault.setRoot(tA.root);
    }

    // ================================================================ rotateRoot

    function test_RotateRoot() public {
        _setRoot(alice, tA);
        bytes32 d = vault.rotateDigest(alice, tA.root, tA2.root);
        bytes memory oldSig = tA.sign(5, d);
        bytes memory newSig = tA2.sign(9, d);

        vm.expectEmit(true, true, true, true, address(vault));
        emit KeyUsed(tA.root, 5, 2);
        vm.expectEmit(true, true, true, true, address(vault));
        emit KeyUsed(tA2.root, 9, 3);
        vm.expectEmit(true, true, true, true, address(vault));
        emit RootRotated(alice, tA.root, tA2.root);
        vm.expectEmit(true, true, true, true, address(vault));
        emit RootRetired(alice, tA.root);
        vm.prank(alice);
        vault.rotateRoot(tA2.root, 5, oldSig, 9, newSig);

        assertEq(vault.rootOf(alice), tA2.root);
        assertEq(vault.rootOwner(tA2.root), alice);
        assertEq(vault.rootOwner(tA.root), alice);
        assertTrue(vault.rootRetired(tA.root));
        assertFalse(vault.rootRetired(tA2.root));
        assertTrue(vault.isUsed(tA.root, 5));
        assertTrue(vault.isUsed(tA2.root, 9));
        assertEq(vault.usedCount(tA2.root), 1);
    }

    function test_RotateRoot_ClearsPendingExit() public {
        _setRoot(alice, tA);
        _requestExit(alice, dest);
        bytes32 d = vault.rotateDigest(alice, tA.root, tA2.root);
        bytes memory oldSig = tA.sign(3, d);
        bytes memory newSig = tA2.sign(0, d);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitCancelled(alice, 1, 3, true);
        vm.expectEmit(true, true, true, true, address(vault));
        emit RootRotated(alice, tA.root, tA2.root);
        vm.prank(alice);
        vault.rotateRoot(tA2.root, 3, oldSig, 0, newSig);
        assertEq(_state(alice), 0);
        (address to,,,) = vault.pendingExit(alice);
        assertEq(to, address(0));
    }

    function test_RotateRoot_KeepsBalances() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        _rotate(alice, tA, 0, tA2, 0);
        assertEq(vault.balanceOf(alice, address(0)), 1 ether);
        // withdraw now needs the new tree
        _withdraw(tA2, alice, address(0), dest, 1 ether, 1);
        assertEq(dest.balance, 1 ether);
    }

    function test_RotateRoot_RevertNoRoot() public {
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.rotateRoot(tA2.root, 0, "", 0, "");
    }

    function test_RotateRoot_RevertZeroRoot() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroRoot.selector);
        vault.rotateRoot(bytes32(0), 0, "", 0, "");
    }

    function test_RotateRoot_RevertRootUnavailable() public {
        _setRoot(alice, tA);
        _setRoot(bob, tB);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.RootUnavailable.selector, tB.root));
        vault.rotateRoot(tB.root, 0, "", 0, "");
        // rotating to the same root: already owned
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.RootUnavailable.selector, tA.root));
        vault.rotateRoot(tA.root, 0, "", 0, "");
        vm.stopPrank();
    }

    function test_RotateRoot_RevertRetiredRoot() public {
        _setRoot(alice, tA);
        _rotate(alice, tA, 0, tA2, 0);
        // rotate back to the retired root
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.RootUnavailable.selector, tA.root));
        vault.rotateRoot(tA.root, 1, "", 1, "");
    }

    function test_RotateRoot_RevertLeafOutOfRange() public {
        _setRoot(alice, tA);
        bytes32 d = vault.rotateDigest(alice, tA.root, tA2.root);
        bytes memory newSig = tA2.sign(0, d);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.LeafOutOfRange.selector, uint32(1024)));
        vault.rotateRoot(tA2.root, 1024, "", 0, newSig);

        bytes memory oldSig = tA.sign(0, d);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.LeafOutOfRange.selector, uint32(5000)));
        vault.rotateRoot(tA2.root, 0, oldSig, 5000, "");
    }

    function test_RotateRoot_RevertKeyAlreadyUsed() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        _withdraw(tA, alice, address(0), dest, 1, 7);
        bytes32 d = vault.rotateDigest(alice, tA.root, tA2.root);
        bytes memory oldSig = tA.sign(7, d);
        bytes memory newSig = tA2.sign(0, d);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.KeyAlreadyUsed.selector, tA.root, uint32(7)));
        vault.rotateRoot(tA2.root, 7, oldSig, 0, newSig);
    }

    function test_RotateRoot_RevertBadOldSignature() public {
        _setRoot(alice, tA);
        bytes32 d = vault.rotateDigest(alice, tA.root, tA2.root);
        bytes memory oldSig = tA.sign(0, keccak256("other"));
        bytes memory newSig = tA2.sign(0, d);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.rotateRoot(tA2.root, 0, oldSig, 0, newSig);
        assertFalse(vault.isUsed(tA.root, 0)); // revert undid the bit
    }

    function test_RotateRoot_RevertBadNewSignature() public {
        _setRoot(alice, tA);
        bytes32 d = vault.rotateDigest(alice, tA.root, tA2.root);
        bytes memory oldSig = tA.sign(0, d);
        // new signature made with a tree whose root is not newRoot
        bytes memory newSig = tB.sign(0, d);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.rotateRoot(tA2.root, 0, oldSig, 0, newSig);
        assertFalse(vault.isUsed(tA.root, 0));
        assertFalse(vault.isUsed(tA2.root, 0));
        assertEq(vault.rootOf(alice), tA.root);
    }

    function test_RotateRoot_SignaturesBoundToAccount() public {
        _setRoot(alice, tA);
        _setRoot(bob, tB);
        // bob's rotate digest does not authorize alice
        bytes32 dBob = vault.rotateDigest(bob, tA.root, tA2.root);
        bytes memory oldSig = tA.sign(0, dBob);
        bytes memory newSig = tA2.sign(0, dBob);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.rotateRoot(tA2.root, 0, oldSig, 0, newSig);
    }

    // ================================================================ deposit (ERC-20)

    function test_Deposit() public {
        _setRoot(alice, tA);
        usd.mint(alice, 500);
        vm.startPrank(alice);
        usd.approve(address(vault), 500);
        vm.expectEmit(true, true, true, true, address(vault));
        emit Deposited(alice, address(usd), 500);
        vault.deposit(address(usd), 500);
        vm.stopPrank();
        assertEq(vault.balanceOf(alice, address(usd)), 500);
        assertEq(vault.totalHeld(address(usd)), 500);
        address[] memory toks = vault.tokensOf(alice);
        assertEq(toks.length, 1);
        assertEq(toks[0], address(usd));
        // second deposit does not duplicate the token entry
        _depositToken(alice, usd, 7);
        assertEq(vault.tokensOf(alice).length, 1);
        assertEq(vault.balanceOf(alice, address(usd)), 507);
    }

    function test_Deposit_RevertZeroToken() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroAddress.selector);
        vault.deposit(address(0), 1);
    }

    function test_Deposit_RevertZeroAmount() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroAmount.selector);
        vault.deposit(address(usd), 0);
    }

    function test_Deposit_RevertNoRoot() public {
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.deposit(address(usd), 1);
    }

    function test_Deposit_RevertClosedAccount() public {
        _closeAccount(alice);
        usd.mint(alice, 1);
        vm.startPrank(alice);
        usd.approve(address(vault), 1);
        // a closed account has no root, so NoRoot fires first (AccountClosed is defence in depth)
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.deposit(address(usd), 1);
        vm.stopPrank();
    }

    function test_Deposit_RevertTooManyTokens() public {
        _setRoot(alice, tA);
        for (uint256 i = 0; i < 32; ++i) {
            _depositToken(alice, new MockERC20("T"), 1);
        }
        assertEq(vault.tokensOf(alice).length, 32);
        MockERC20 extra = new MockERC20("X");
        extra.mint(alice, 1);
        vm.startPrank(alice);
        extra.approve(address(vault), 1);
        vm.expectRevert(QcloakVault.TooManyTokens.selector);
        vault.deposit(address(extra), 1);
        // native counts as a token too
        vm.expectRevert(QcloakVault.TooManyTokens.selector);
        vault.depositNative{value: 1}();
        vm.stopPrank();
    }

    // ================================================================ deposit (native)

    function test_DepositNative() public {
        _setRoot(alice, tA);
        vm.expectEmit(true, true, true, true, address(vault));
        emit Deposited(alice, address(0), 2 ether);
        _depositNative(alice, 2 ether);
        assertEq(vault.balanceOf(alice, address(0)), 2 ether);
        assertEq(vault.totalHeld(address(0)), 2 ether);
        assertEq(address(vault).balance, 2 ether);
    }

    function test_Receive_Deposits() public {
        _setRoot(alice, tA);
        vm.expectEmit(true, true, true, true, address(vault));
        emit Deposited(alice, address(0), 1 ether);
        vm.prank(alice);
        (bool ok,) = address(vault).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(vault.balanceOf(alice, address(0)), 1 ether);
    }

    function test_DepositNative_RevertZeroAmount() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroAmount.selector);
        vault.depositNative{value: 0}();
    }

    function test_DepositNative_RevertNoRoot() public {
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.depositNative{value: 1}();
        vm.prank(alice);
        (bool ok, bytes memory ret) = address(vault).call{value: 1}("");
        assertFalse(ok);
        assertEq(bytes4(ret), QcloakVault.NoRoot.selector);
    }

    // ================================================================ withdraw

    function test_Withdraw_Native() public {
        _setRoot(alice, tA);
        _depositNative(alice, 3 ether);
        bytes memory sig = _withdrawSig(tA, alice, address(0), dest, 1 ether, 4);
        vm.expectEmit(true, true, true, true, address(vault));
        emit KeyUsed(tA.root, 4, 1);
        vm.expectEmit(true, true, true, true, address(vault));
        emit Withdrawn(alice, address(0), dest, 1 ether, 4);
        vm.prank(alice);
        vault.withdraw(address(0), dest, 1 ether, 4, sig);
        assertEq(dest.balance, 1 ether);
        assertEq(vault.balanceOf(alice, address(0)), 2 ether);
        assertEq(vault.totalHeld(address(0)), 2 ether);
        assertTrue(vault.isUsed(tA.root, 4));
        assertEq(vault.tokensOf(alice).length, 1);
    }

    function test_Withdraw_TokenFullRemovesFromSet() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        _depositToken(alice, usd, 100);
        assertEq(vault.tokensOf(alice).length, 2);
        _withdraw(tA, alice, address(usd), dest, 100, 0);
        assertEq(usd.balanceOf(dest), 100);
        assertEq(vault.balanceOf(alice, address(usd)), 0);
        assertEq(vault.totalHeld(address(usd)), 0);
        address[] memory toks = vault.tokensOf(alice);
        assertEq(toks.length, 1);
        assertEq(toks[0], address(0));
        // removing the last entry works too
        _withdraw(tA, alice, address(0), dest, 1 ether, 1);
        assertEq(vault.tokensOf(alice).length, 0);
        // and the token can be re-added
        _depositToken(alice, usd, 5);
        assertEq(vault.tokensOf(alice).length, 1);
    }

    function test_Withdraw_RevertZeroAddress() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroAddress.selector);
        vault.withdraw(address(0), address(0), 1, 0, "");
    }

    function test_Withdraw_RevertZeroAmount() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroAmount.selector);
        vault.withdraw(address(0), dest, 0, 0, "");
    }

    function test_Withdraw_RevertNoRoot() public {
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.withdraw(address(0), dest, 1, 0, "");
    }

    function test_Withdraw_RevertInsufficientBalance() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.InsufficientBalance.selector, 1 ether, 1 ether + 1));
        vault.withdraw(address(0), dest, 1 ether + 1, 0, "");
    }

    function test_Withdraw_RevertLeafOutOfRange() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.LeafOutOfRange.selector, uint32(1024)));
        vault.withdraw(address(0), dest, 1, 1024, "");
    }

    function test_Withdraw_RevertKeyAlreadyUsed() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        _withdraw(tA, alice, address(0), dest, 1, 2);
        // the exact same signed message again
        bytes memory sig = _withdrawSig(tA, alice, address(0), dest, 1, 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.KeyAlreadyUsed.selector, tA.root, uint32(2)));
        vault.withdraw(address(0), dest, 1, 2, sig);
    }

    function test_Withdraw_RevertBadSignature_WrongAmount() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        bytes memory sig = _withdrawSig(tA, alice, address(0), dest, 1, 0);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.withdraw(address(0), dest, 2, 0, sig);
        assertFalse(vault.isUsed(tA.root, 0));
    }

    function test_Withdraw_RevertBadSignature_WrongRecipient() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        bytes memory sig = _withdrawSig(tA, alice, address(0), dest, 1, 0);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.withdraw(address(0), carol, 1, 0, sig);
    }

    function test_Withdraw_RevertBadSignature_WrongLeaf() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        bytes memory sig = _withdrawSig(tA, alice, address(0), dest, 1, 0);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.withdraw(address(0), dest, 1, 1, sig);
    }

    function test_Withdraw_RevertBadSignature_OtherAccount() public {
        // bob cannot replay alice's signature (digest binds account and root)
        _setRoot(alice, tA);
        _setRoot(bob, tB);
        _depositNative(alice, 1 ether);
        _depositNative(bob, 1 ether);
        bytes memory sig = _withdrawSig(tA, alice, address(0), dest, 1, 0);
        vm.prank(bob);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.withdraw(address(0), dest, 1, 0, sig);
    }

    function test_Withdraw_RevertBadSignature_OtherChain() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        bytes memory sig = _withdrawSig(tA, alice, address(0), dest, 1, 0);
        vm.chainId(46630);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.withdraw(address(0), dest, 1, 0, sig);
    }

    function test_Withdraw_RevertBadSignature_Garbage() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.withdraw(address(0), dest, 1, 0, hex"00");
    }

    function test_Withdraw_RevertNativeTransferFailed() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        address rej = address(new RejectingReceiver());
        bytes memory sig = _withdrawSig(tA, alice, address(0), rej, 1, 0);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NativeTransferFailed.selector);
        vault.withdraw(address(0), rej, 1, 0, sig);
        assertFalse(vault.isUsed(tA.root, 0));
        assertEq(vault.balanceOf(alice, address(0)), 1 ether);
    }

    function test_Withdraw_WalletRequired() public {
        // a valid signature submitted by anyone other than the account moves nothing
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        bytes memory sig = _withdrawSig(tA, alice, address(0), dest, 1, 0);
        vm.prank(carol);
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.withdraw(address(0), dest, 1, 0, sig);
    }

    /// Through the public API a closed account never has a root, so NoRoot fires before AccountClosed in deposit,
    /// depositNative/receive and requestExit. The AccountClosed checks are defence in depth; this test forces the
    /// otherwise unreachable storage state (closed with a root) to show they hold.
    function test_DefenceInDepth_ClosedWithRootStillBlocked() public {
        _setRoot(alice, tA);
        stdstore.target(address(vault)).sig(vault.closed.selector).with_key(alice).checked_write(true);
        assertTrue(vault.closed(alice));
        usd.mint(alice, 1);
        vm.startPrank(alice);
        usd.approve(address(vault), 1);
        vm.expectRevert(QcloakVault.AccountClosed.selector);
        vault.deposit(address(usd), 1);
        vm.expectRevert(QcloakVault.AccountClosed.selector);
        vault.depositNative{value: 1}();
        vm.expectRevert(QcloakVault.AccountClosed.selector);
        vault.requestExit(dest);
        vm.stopPrank();
    }

    // ================================================================ requestExit

    function test_RequestExit() public {
        _setRoot(alice, tA);
        uint64 t = uint64(block.timestamp);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitRequested(alice, 1, dest, t + 14 days, t + 21 days);
        vm.prank(alice);
        vault.requestExit(dest);
        (address to, uint64 nonce, uint64 unlockAt, uint64 expiresAt) = vault.pendingExit(alice);
        assertEq(to, dest);
        assertEq(nonce, 1);
        assertEq(unlockAt, t + 14 days);
        assertEq(expiresAt, t + 21 days);
        assertEq(vault.exitNonce(alice), 1);
        (uint8 s, QcloakVault.Exit memory e) = vault.exitState(alice);
        assertEq(s, 1);
        assertEq(e.to, dest);
        assertEq(e.nonce, 1);
    }

    function test_RequestExit_RevertZeroAddress() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroAddress.selector);
        vault.requestExit(address(0));
    }

    function test_RequestExit_RevertNoRoot() public {
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.requestExit(dest);
    }

    // ================================================================ cancelExit

    function test_CancelExit_ByRelayer() public {
        _setRoot(alice, tA);
        _requestExit(alice, dest);
        bytes memory sig = _cancelSig(tA, alice, 1, 11);
        vm.expectEmit(true, true, true, true, address(vault));
        emit KeyUsed(tA.root, 11, 4);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitCancelled(alice, 1, 11, true);
        vm.prank(relayer);
        vault.cancelExit(alice, 1, 11, sig);
        assertEq(_state(alice), 0);
        assertTrue(vault.isUsed(tA.root, 11));
    }

    function test_CancelExit_StaleNonceBurnsLeaf() public {
        _setRoot(alice, tA);
        _requestExit(alice, dest);
        _requestExit(alice, carol); // nonce 2
        bytes memory sig = _cancelSig(tA, alice, 1, 0);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitCancelled(alice, 1, 0, false);
        vault.cancelExit(alice, 1, 0, sig);
        assertTrue(vault.isUsed(tA.root, 0));
        assertEq(_state(alice), 1);
        (address to, uint64 nonce,,) = vault.pendingExit(alice);
        assertEq(to, carol);
        assertEq(nonce, 2);
    }

    function test_CancelExit_NoPendingBurnsLeaf() public {
        _setRoot(alice, tA);
        bytes memory sig = _cancelSig(tA, alice, 0, 0);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitCancelled(alice, 0, 0, false);
        vault.cancelExit(alice, 0, 0, sig);
        assertTrue(vault.isUsed(tA.root, 0));
    }

    function test_CancelExit_RevertNoRoot() public {
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.cancelExit(alice, 1, 0, "");
    }

    function test_CancelExit_RevertLeafOutOfRange() public {
        _setRoot(alice, tA);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.LeafOutOfRange.selector, uint32(1024)));
        vault.cancelExit(alice, 1, 1024, "");
    }

    function test_CancelExit_RevertKeyAlreadyUsed() public {
        _setRoot(alice, tA);
        _requestExit(alice, dest);
        bytes memory sig = _cancelSig(tA, alice, 1, 0);
        vault.cancelExit(alice, 1, 0, sig);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.KeyAlreadyUsed.selector, tA.root, uint32(0)));
        vault.cancelExit(alice, 1, 0, sig);
    }

    function test_CancelExit_RevertBadSignature() public {
        _setRoot(alice, tA);
        _requestExit(alice, dest);
        bytes memory sig = _cancelSig(tA, alice, 2, 0); // signed for another nonce
        vm.expectRevert(QcloakVault.BadSignature.selector);
        vault.cancelExit(alice, 1, 0, sig);
        assertFalse(vault.isUsed(tA.root, 0));
        assertEq(_state(alice), 1);
    }

    function test_CancelExit_LeafUsedForWithdrawCannotCancel() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        _withdraw(tA, alice, address(0), dest, 1, 0);
        _requestExit(alice, dest);
        bytes memory sig = _cancelSig(tA, alice, 1, 0);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.KeyAlreadyUsed.selector, tA.root, uint32(0)));
        vault.cancelExit(alice, 1, 0, sig);
    }

    // ================================================================ executeExit

    function test_ExecuteExit() public {
        _setRoot(alice, tA);
        _depositNative(alice, 2 ether);
        _depositToken(alice, usd, 300);
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);

        vm.expectEmit(true, true, true, true, address(vault));
        emit RootRetired(alice, tA.root);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitTransfer(alice, address(0), dest, 2 ether, true);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitTransfer(alice, address(usd), dest, 300, true);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitExecuted(alice, 1, dest);
        vm.prank(alice);
        vault.executeExit();

        assertTrue(vault.closed(alice));
        assertEq(vault.rootOf(alice), bytes32(0));
        assertTrue(vault.rootRetired(tA.root));
        assertEq(vault.rootOwner(tA.root), alice);
        assertEq(dest.balance, 2 ether);
        assertEq(usd.balanceOf(dest), 300);
        assertEq(vault.balanceOf(alice, address(0)), 0);
        assertEq(vault.totalHeld(address(0)), 0);
        assertEq(vault.totalHeld(address(usd)), 0);
        assertEq(vault.tokensOf(alice).length, 0);
        assertEq(_state(alice), 0);
    }

    function test_ExecuteExit_EmptyAccount() public {
        _setRoot(alice, tA);
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);
        vm.prank(alice);
        vault.executeExit();
        assertTrue(vault.closed(alice));
    }

    function test_ExecuteExit_RevertNoPendingExit() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoPendingExit.selector);
        vault.executeExit();
    }

    function test_ExecuteExit_NativeToRejectingRecipientKeepsBalance() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        _depositToken(alice, usd, 10);
        address rej = address(new RejectingReceiver());
        (uint64 unlockAt,) = _requestExit(alice, rej);
        vm.warp(unlockAt);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitTransfer(alice, address(0), rej, 1 ether, false);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitTransfer(alice, address(usd), rej, 10, true);
        vm.prank(alice);
        vault.executeExit();
        assertTrue(vault.closed(alice));
        assertEq(vault.balanceOf(alice, address(0)), 1 ether);
        assertEq(vault.totalHeld(address(0)), 1 ether);
        address[] memory toks = vault.tokensOf(alice);
        assertEq(toks.length, 1);
        assertEq(toks[0], address(0));
        // claim to a working address
        vm.expectEmit(true, true, true, true, address(vault));
        emit ClosedClaim(alice, address(0), dest, 1 ether);
        vm.prank(alice);
        vault.claimClosed(address(0), dest);
        assertEq(dest.balance, 1 ether);
        assertEq(vault.tokensOf(alice).length, 0);
        assertEq(vault.totalHeld(address(0)), 0);
    }

    // ================================================================ claimClosed

    function test_ClaimClosed_RevertAccountNotClosed() public {
        _setRoot(alice, tA);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.AccountNotClosed.selector);
        vault.claimClosed(address(0), dest);
    }

    function test_ClaimClosed_RevertZeroAmount() public {
        _closeAccount(alice);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroAmount.selector);
        vault.claimClosed(address(usd), dest);
    }

    function test_ClaimClosed_RevertZeroAddress() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        address rej = address(new RejectingReceiver());
        (uint64 unlockAt,) = _requestExit(alice, rej);
        vm.warp(unlockAt);
        vm.prank(alice);
        vault.executeExit();
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroAddress.selector);
        vault.claimClosed(address(0), address(0));
        // native claim to a rejecting address reverts and can be retried
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NativeTransferFailed.selector);
        vault.claimClosed(address(0), rej);
        assertEq(vault.balanceOf(alice, address(0)), 1 ether);
    }

    // ================================================================ sweepSurplus

    function test_SweepSurplus_Token() public {
        _setRoot(alice, tA);
        _depositToken(alice, usd, 100);
        usd.mint(address(vault), 40); // sent by mistake
        vm.expectEmit(true, true, true, true, address(vault));
        emit SurplusSwept(address(usd), carol, 40);
        vm.prank(owner);
        vault.sweepSurplus(address(usd), carol);
        assertEq(usd.balanceOf(carol), 40);
        assertEq(usd.balanceOf(address(vault)), 100);
        vm.prank(owner);
        vm.expectRevert(QcloakVault.NoSurplus.selector);
        vault.sweepSurplus(address(usd), carol);
    }

    function test_SweepSurplus_ForcedNative() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        new ForceSend{value: 0.5 ether}(payable(address(vault)));
        assertEq(address(vault).balance, 1.5 ether);
        assertEq(vault.totalHeld(address(0)), 1 ether);
        vm.prank(owner);
        vault.sweepSurplus(address(0), carol);
        assertEq(carol.balance, 0.5 ether);
        assertEq(address(vault).balance, 1 ether);
        assertEq(vault.balanceOf(alice, address(0)), 1 ether);
    }

    function test_SweepSurplus_RevertNotOwner() public {
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NotOwner.selector);
        vault.sweepSurplus(address(usd), alice);
    }

    function test_SweepSurplus_RevertNoSurplus() public {
        _setRoot(alice, tA);
        _depositNative(alice, 1 ether);
        vm.prank(owner);
        vm.expectRevert(QcloakVault.NoSurplus.selector);
        vault.sweepSurplus(address(0), owner);
        vm.prank(owner);
        vm.expectRevert(QcloakVault.NoSurplus.selector);
        vault.sweepSurplus(address(usd), owner);
    }

    function test_SweepSurplus_RevertZeroAddress() public {
        usd.mint(address(vault), 1);
        vm.prank(owner);
        vm.expectRevert(QcloakVault.ZeroAddress.selector);
        vault.sweepSurplus(address(usd), address(0));
    }

    function test_SweepSurplus_RevertingTokenReverts() public {
        vm.prank(owner);
        vm.expectRevert(); // a non-token address cannot report a balance
        vault.sweepSurplus(address(0xdead), owner);
    }

    // ================================================================ views

    function test_UsedBitmapLayout() public {
        _setRoot(alice, tA);
        _requestExit(alice, dest);
        uint32[5] memory leaves = [uint32(0), 255, 256, 700, 1023];
        for (uint256 i = 0; i < leaves.length; ++i) {
            vault.cancelExit(alice, 99, leaves[i], _cancelSig(tA, alice, 99, leaves[i]));
        }
        assertEq(vault.usedBitmap(tA.root, 0), (uint256(1) << 0) | (uint256(1) << 255));
        assertEq(vault.usedBitmap(tA.root, 1), uint256(1) << 0);
        assertEq(vault.usedBitmap(tA.root, 2), uint256(1) << (700 - 512));
        assertEq(vault.usedBitmap(tA.root, 3), uint256(1) << 255);
        assertEq(vault.usedBitmap(tA.root, 4), 0);
        assertEq(vault.usedBitmap(tA.root, type(uint256).max), 0);
        assertEq(vault.usedCount(tA.root), 5);
        assertTrue(vault.isUsed(tA.root, 1023));
        assertFalse(vault.isUsed(tA.root, 1022));
        assertFalse(vault.isUsed(tA.root, 1024));
        assertFalse(vault.isUsed(tA.root, type(uint32).max));
        assertEq(vault.usedCount(tB.root), 0);
    }

    function test_DigestViews() public {
        _setRoot(alice, tA);
        bytes32 w = keccak256(
            abi.encode(
                keccak256("qcloak/v1/withdraw"),
                block.chainid,
                address(vault),
                alice,
                tA.root,
                address(usd),
                dest,
                uint256(5),
                uint256(3)
            )
        );
        assertEq(vault.withdrawDigest(alice, address(usd), dest, 5, 3), w);
        bytes32 r = keccak256(
            abi.encode(keccak256("qcloak/v1/rotate"), block.chainid, address(vault), alice, tA.root, tA2.root)
        );
        assertEq(vault.rotateDigest(alice, tA.root, tA2.root), r);
        bytes32 c = keccak256(
            abi.encode(keccak256("qcloak/v1/cancel"), block.chainid, address(vault), alice, tA.root, uint256(7))
        );
        assertEq(vault.cancelDigest(alice, 7), c);
    }

    // ================================================================ helpers

    function _closeAccount(address who) internal {
        WotsSigner.Tree memory t = loadTree(4);
        _setRoot(who, t);
        (uint64 unlockAt,) = _requestExit(who, dest);
        vm.warp(unlockAt);
        vm.prank(who);
        vault.executeExit();
        assertTrue(vault.closed(who));
    }
}
