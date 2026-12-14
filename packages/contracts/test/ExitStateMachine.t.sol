// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {VaultBase} from "./utils/VaultBase.sol";
import {WotsSigner} from "./utils/WotsSigner.sol";
import {QcloakVault} from "../src/QcloakVault.sol";

/// @notice Every arrow and every forbidden transition of the exit state machine (spec 7.3), with vm.warp at exactly
///         unlockAt - 1, unlockAt, expiresAt - 1 and expiresAt.
contract ExitStateMachineTest is VaultBase {
    using WotsSigner for WotsSigner.Tree;

    uint8 internal constant NONE = 0;
    uint8 internal constant LOCKED = 1;
    uint8 internal constant OPEN = 2;
    uint8 internal constant EXPIRED = 3;

    uint32 internal nextLeaf;

    function setUp() public override {
        super.setUp();
        _setRoot(alice, tA);
        _depositNative(alice, 5 ether);
        _depositToken(alice, usd, 1000);
    }

    function _cancel(uint64 nonce) internal returns (uint32 leaf) {
        leaf = nextLeaf++;
        bytes memory sig = _cancelSig(tA, alice, nonce, leaf);
        vm.prank(relayer);
        vault.cancelExit(alice, nonce, leaf, sig);
    }

    // ---------------------------------------------------------------- NONE

    function test_None_Initial() public view {
        (uint8 s, QcloakVault.Exit memory e) = vault.exitState(alice);
        assertEq(s, NONE);
        assertEq(e.unlockAt, 0);
        assertEq(e.to, address(0));
    }

    function test_None_RequestExit_ToLocked() public {
        (uint64 unlockAt, uint64 expiresAt) = _requestExit(alice, dest);
        assertEq(_state(alice), LOCKED);
        assertEq(unlockAt, block.timestamp + 14 days);
        assertEq(expiresAt, block.timestamp + 21 days);
    }

    function test_None_ExecuteExit_Reverts() public {
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoPendingExit.selector);
        vault.executeExit();
    }

    function test_None_CancelStale_UnchangedLeafBurned() public {
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitCancelled(alice, 1, 0, false);
        uint32 leaf = _cancel(1);
        assertEq(_state(alice), NONE);
        assertTrue(vault.isUsed(tA.root, leaf));
    }

    function test_None_NoRoot_RequestExitReverts() public {
        vm.prank(bob);
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.requestExit(dest);
    }

    // ---------------------------------------------------------------- LOCKED

    function test_Locked_RequestExit_NewNonceClockRestarts() public {
        (uint64 u1,) = _requestExit(alice, dest);
        vm.warp(block.timestamp + 3 days);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitRequested(alice, 2, carol, uint64(block.timestamp) + 14 days, uint64(block.timestamp) + 21 days);
        (uint64 u2,) = _requestExit(alice, carol);
        assertEq(u2, u1 + 3 days);
        (uint8 s, QcloakVault.Exit memory e) = vault.exitState(alice);
        assertEq(s, LOCKED);
        assertEq(e.nonce, 2);
        assertEq(e.to, carol);
        // the old unlock time no longer opens it
        vm.warp(u1);
        assertEq(_state(alice), LOCKED);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.ExitLocked.selector, u2));
        vault.executeExit();
    }

    function test_Locked_CancelMatching_ToNone() public {
        _requestExit(alice, dest);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitCancelled(alice, 1, 0, true);
        _cancel(1);
        assertEq(_state(alice), NONE);
    }

    function test_Locked_CancelStale_Unchanged() public {
        _requestExit(alice, dest);
        _requestExit(alice, dest);
        uint32 leaf = _cancel(1);
        assertEq(_state(alice), LOCKED);
        assertTrue(vault.isUsed(tA.root, leaf));
        uint32 leaf2 = _cancel(3); // future nonce: also stale
        assertEq(_state(alice), LOCKED);
        assertTrue(vault.isUsed(tA.root, leaf2));
    }

    function test_Locked_Rotate_ToNone() public {
        _requestExit(alice, dest);
        _rotate(alice, tA, 50, tA2, 0);
        assertEq(_state(alice), NONE);
    }

    function test_Locked_Boundary_UnlockAtMinusOne() public {
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt - 1);
        assertEq(_state(alice), LOCKED);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.ExitLocked.selector, unlockAt));
        vault.executeExit();
    }

    function test_Locked_Boundary_UnlockAt_ToOpen() public {
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);
        assertEq(_state(alice), OPEN);
    }

    // ---------------------------------------------------------------- OPEN

    function test_Open_ExecuteAtUnlockAt_ToClosed() public {
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);
        vm.prank(alice);
        vault.executeExit();
        assertTrue(vault.closed(alice));
        assertEq(_state(alice), NONE);
        assertEq(dest.balance, 5 ether);
        assertEq(usd.balanceOf(dest), 1000);
    }

    function test_Open_ExecuteAtExpiresAtMinusOne_ToClosed() public {
        (, uint64 expiresAt) = _requestExit(alice, dest);
        vm.warp(expiresAt - 1);
        assertEq(_state(alice), OPEN);
        vm.prank(alice);
        vault.executeExit();
        assertTrue(vault.closed(alice));
    }

    function test_Open_CancelMatching_ToNone() public {
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt + 1 days);
        _cancel(1);
        assertEq(_state(alice), NONE);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoPendingExit.selector);
        vault.executeExit();
    }

    function test_Open_CancelStale_Unchanged() public {
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);
        _cancel(7);
        assertEq(_state(alice), OPEN);
    }

    function test_Open_Rotate_ToNone() public {
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);
        _rotate(alice, tA, 0, tA2, 0);
        assertEq(_state(alice), NONE);
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoPendingExit.selector);
        vault.executeExit();
    }

    function test_Open_RequestExit_ToLocked() public {
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);
        _requestExit(alice, carol);
        (uint8 s, QcloakVault.Exit memory e) = vault.exitState(alice);
        assertEq(s, LOCKED);
        assertEq(e.nonce, 2);
        assertEq(e.unlockAt, unlockAt + 14 days);
    }

    function test_Open_Boundary_ExpiresAt_ToExpired() public {
        (, uint64 expiresAt) = _requestExit(alice, dest);
        vm.warp(expiresAt - 1);
        assertEq(_state(alice), OPEN);
        vm.warp(expiresAt);
        assertEq(_state(alice), EXPIRED);
    }

    // ---------------------------------------------------------------- EXPIRED

    function test_Expired_ExecuteReverts() public {
        (, uint64 expiresAt) = _requestExit(alice, dest);
        vm.warp(expiresAt);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.ExitExpired.selector, expiresAt));
        vault.executeExit();
        vm.warp(expiresAt + 365 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.ExitExpired.selector, expiresAt));
        vault.executeExit();
    }

    function test_Expired_RequestExitAllowed_ToLocked() public {
        (, uint64 expiresAt) = _requestExit(alice, dest);
        vm.warp(expiresAt);
        _requestExit(alice, dest);
        (uint8 s, QcloakVault.Exit memory e) = vault.exitState(alice);
        assertEq(s, LOCKED);
        assertEq(e.nonce, 2);
    }

    function test_Expired_BehavesAsNone_FundsUsable() public {
        (, uint64 expiresAt) = _requestExit(alice, dest);
        vm.warp(expiresAt);
        _withdraw(tA, alice, address(0), dest, 1 ether, 900);
        _depositNative(alice, 1 ether);
        assertEq(vault.balanceOf(alice, address(0)), 5 ether);
        assertFalse(vault.closed(alice));
    }

    function test_Expired_CancelStale_Unchanged() public {
        (, uint64 expiresAt) = _requestExit(alice, dest);
        vm.warp(expiresAt);
        uint32 leaf = _cancel(9);
        assertEq(_state(alice), EXPIRED);
        assertTrue(vault.isUsed(tA.root, leaf));
    }

    function test_Expired_CancelMatching_ClearsRecord() public {
        (, uint64 expiresAt) = _requestExit(alice, dest);
        vm.warp(expiresAt);
        _cancel(1);
        assertEq(_state(alice), NONE);
    }

    function test_Expired_Rotate_ToNone() public {
        (, uint64 expiresAt) = _requestExit(alice, dest);
        vm.warp(expiresAt);
        _rotate(alice, tA, 0, tA2, 0);
        assertEq(_state(alice), NONE);
    }

    // ---------------------------------------------------------------- CLOSED: only claimClosed

    function _closed() internal {
        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);
        vm.prank(alice);
        vault.executeExit();
        assertTrue(vault.closed(alice));
    }

    function test_Closed_EverythingButClaimReverts() public {
        _closed();
        vm.startPrank(alice);
        vm.expectRevert(QcloakVault.AccountClosed.selector);
        vault.setRoot(tA2.root);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.AccountClosed.selector));
        vault.setRoot(tA.root); // AccountClosed is checked before availability
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.depositNative{value: 1}();
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.deposit(address(usd), 1);
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.withdraw(address(0), dest, 1, 0, "");
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.requestExit(dest);
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.rotateRoot(tA2.root, 0, "", 0, "");
        vm.expectRevert(QcloakVault.NoPendingExit.selector);
        vault.executeExit();
        vm.stopPrank();
        vm.expectRevert(QcloakVault.NoRoot.selector);
        vault.cancelExit(alice, 1, 0, "");
        // claimClosed is reachable (nothing left to claim here)
        vm.prank(alice);
        vm.expectRevert(QcloakVault.ZeroAmount.selector);
        vault.claimClosed(address(0), dest);
    }

    function test_Closed_RootNeverReusable() public {
        _closed();
        assertTrue(vault.rootRetired(tA.root));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.RootUnavailable.selector, tA.root));
        vault.setRoot(tA.root);
    }

    function test_Closed_ExecuteTwiceReverts() public {
        _closed();
        vm.prank(alice);
        vm.expectRevert(QcloakVault.NoPendingExit.selector);
        vault.executeExit();
    }
}
