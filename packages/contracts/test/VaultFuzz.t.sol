// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {VaultBase} from "./utils/VaultBase.sol";
import {WotsSigner} from "./utils/WotsSigner.sol";
import {QcloakVault} from "../src/QcloakVault.sol";

contract VaultFuzzTest is VaultBase {
    using WotsSigner for WotsSigner.Tree;

    function setUp() public override {
        super.setUp();
        _setRoot(alice, tA);
    }

    function _assumeRecipient(address to) internal view {
        vm.assume(to != address(0) && to != address(vault) && to.code.length == 0 && uint160(to) > 0x100);
        vm.assume(to != alice && to != address(usd) && to != address(verifier));
    }

    /// Random amounts, recipients, leaves and assets: a correctly signed withdrawal pays exactly and burns the leaf.
    function testFuzz_Withdraw(uint256 deposited, uint256 amount, address to, uint256 leafSeed, bool native) public {
        _assumeRecipient(to);
        deposited = bound(deposited, 1, native ? 100 ether : type(uint128).max);
        amount = bound(amount, 1, deposited);
        uint32 leaf = uint32(bound(leafSeed, 0, 1023));
        address tok = native ? address(0) : address(usd);
        if (native) _depositNative(alice, deposited);
        else _depositToken(alice, usd, deposited);
        uint256 before = native ? to.balance : usd.balanceOf(to);

        _withdraw(tA, alice, tok, to, amount, leaf);

        assertEq((native ? to.balance : usd.balanceOf(to)) - before, amount);
        assertEq(vault.balanceOf(alice, tok), deposited - amount);
        assertEq(vault.totalHeld(tok), deposited - amount);
        assertTrue(vault.isUsed(tA.root, leaf));
        assertEq(vault.usedCount(tA.root), 1);
        assertEq(vault.tokensOf(alice).length, deposited == amount ? 0 : 1);
    }

    /// Changing any signed field (amount, recipient, token, leaf) makes the signature invalid and burns nothing.
    function testFuzz_WithdrawTamperedRejected(uint256 amount, address to, address otherTo, uint256 delta, uint8 which)
        public
    {
        _assumeRecipient(to);
        _assumeRecipient(otherTo);
        vm.assume(to != otherTo);
        amount = bound(amount, 1, 1 ether);
        delta = bound(delta, 1, 1 ether);
        _depositNative(alice, 3 ether);
        _depositToken(alice, usd, 3 ether);
        bytes memory sig = _withdrawSig(tA, alice, address(0), to, amount, 5);
        which = which % 4;
        vm.prank(alice);
        vm.expectRevert(QcloakVault.BadSignature.selector);
        if (which == 0) vault.withdraw(address(0), to, amount + delta, 5, sig);
        else if (which == 1) vault.withdraw(address(0), otherTo, amount, 5, sig);
        else if (which == 2) vault.withdraw(address(usd), to, amount, 5, sig);
        else vault.withdraw(address(0), to, amount, 6, sig);
        assertFalse(vault.isUsed(tA.root, 5));
        assertFalse(vault.isUsed(tA.root, 6));
    }

    /// Leaves >= 1024 are rejected by the vault before the verifier is called.
    function testFuzz_WithdrawLeafOutOfRange(uint32 leaf) public {
        leaf = uint32(bound(leaf, 1024, type(uint32).max));
        _depositNative(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.LeafOutOfRange.selector, leaf));
        vault.withdraw(address(0), dest, 1, leaf, "");
    }

    /// Anyone may submit a valid cancel; the leaf is burned exactly once.
    function testFuzz_CancelByAnyone(address caller, uint256 leafSeed, bool matching) public {
        uint32 leaf = uint32(bound(leafSeed, 0, 1023));
        _requestExit(alice, dest);
        uint64 nonce = matching ? 1 : 2;
        bytes memory sig = _cancelSig(tA, alice, nonce, leaf);
        vm.prank(caller);
        vault.cancelExit(alice, nonce, leaf, sig);
        (uint8 s,) = vault.exitState(alice);
        assertEq(s, matching ? 0 : 1);
        assertTrue(vault.isUsed(tA.root, leaf));
        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(QcloakVault.KeyAlreadyUsed.selector, tA.root, leaf));
        vault.cancelExit(alice, nonce, leaf, sig);
    }

    /// Deposits of any size credit exactly and keep totalHeld equal to the sum of balances.
    function testFuzz_Deposits(uint256 a, uint256 b, uint256 n) public {
        a = bound(a, 1, type(uint128).max);
        b = bound(b, 1, type(uint128).max);
        n = bound(n, 1, 100 ether);
        _setRoot(bob, tB);
        _depositToken(alice, usd, a);
        _depositToken(bob, usd, b);
        vm.deal(bob, n);
        _depositNative(bob, n);
        assertEq(vault.totalHeld(address(usd)), a + b);
        assertEq(vault.balanceOf(alice, address(usd)) + vault.balanceOf(bob, address(usd)), a + b);
        assertEq(vault.totalHeld(address(0)), n);
    }
}
