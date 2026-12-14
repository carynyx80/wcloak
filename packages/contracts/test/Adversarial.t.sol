// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {VaultBase} from "./utils/VaultBase.sol";
import {WotsSigner} from "./utils/WotsSigner.sol";
import {QcloakVault} from "../src/QcloakVault.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {
    MockERC20,
    FeeOnTransferToken,
    NoReturnToken,
    BrokenToken,
    ReentrantToken,
    ReentrantReceiver,
    ForceSend
} from "./utils/Tokens.sol";

contract AdversarialTest is VaultBase {
    using WotsSigner for WotsSigner.Tree;

    bytes4 internal immutable REENTRANT = ReentrancyGuard.ReentrancyGuardReentrantCall.selector;

    function setUp() public override {
        super.setUp();
        _setRoot(alice, tA);
    }

    function _exitNow(address who, address to) internal {
        (uint64 unlockAt,) = _requestExit(who, to);
        vm.warp(unlockAt);
        vm.prank(who);
        vault.executeExit();
    }

    // ---------------------------------------------------------------- reentrant ERC-20

    function test_ReentrantToken_DepositHookCannotReenter() public {
        ReentrantToken rt = new ReentrantToken();
        rt.mint(alice, 100);
        rt.arm(address(vault), abi.encodeCall(QcloakVault.claimClosed, (address(rt), dest)));
        vm.startPrank(alice);
        rt.approve(address(vault), 100);
        vault.deposit(address(rt), 100);
        vm.stopPrank();
        assertFalse(rt.lastOk());
        assertEq(bytes4(rt.lastRet()), REENTRANT);
        assertEq(vault.balanceOf(alice, address(rt)), 100);
    }

    function test_ReentrantToken_WithdrawHookCannotReenter() public {
        ReentrantToken rt = new ReentrantToken();
        rt.mint(alice, 100);
        vm.startPrank(alice);
        rt.approve(address(vault), 100);
        vault.deposit(address(rt), 100);
        vm.stopPrank();
        // hook tries to deposit again (nonReentrant) and to sweep (nonReentrant)
        rt.arm(address(vault), abi.encodeCall(QcloakVault.deposit, (address(rt), 1)));
        _withdraw(tA, alice, address(rt), dest, 40, 0);
        assertFalse(rt.lastOk());
        assertEq(bytes4(rt.lastRet()), REENTRANT);
        assertEq(rt.balanceOf(dest), 40);
        assertEq(vault.balanceOf(alice, address(rt)), 60);
        assertEq(vault.totalHeld(address(rt)), 60);
    }

    function test_ReentrantToken_ExitHookCannotReenter() public {
        ReentrantToken rt = new ReentrantToken();
        rt.mint(alice, 100);
        vm.startPrank(alice);
        rt.approve(address(vault), 100);
        vault.deposit(address(rt), 100);
        vm.stopPrank();
        rt.arm(address(vault), abi.encodeCall(QcloakVault.executeExit, ()));
        _exitNow(alice, dest);
        assertFalse(rt.lastOk());
        assertEq(bytes4(rt.lastRet()), REENTRANT);
        assertEq(rt.balanceOf(dest), 100);
        assertEq(vault.totalHeld(address(rt)), 0);
    }

    // ---------------------------------------------------------------- reentrant ETH recipient (a contract account)

    function test_ReentrantReceiver_WithdrawCannotReenter() public {
        ReentrantReceiver acct = new ReentrantReceiver();
        vm.deal(address(acct), 10 ether);
        acct.exec(address(vault), 0, abi.encodeCall(QcloakVault.setRoot, (tB.root)));
        acct.exec(address(vault), 3 ether, abi.encodeCall(QcloakVault.depositNative, ()));

        // the receiver will try to withdraw again with a second, valid signature while receiving
        bytes32 d2 = vault.withdrawDigest(address(acct), address(0), address(acct), 1 ether, 1);
        acct.arm(
            address(vault),
            abi.encodeCall(QcloakVault.withdraw, (address(0), address(acct), 1 ether, 1, tB.sign(1, d2)))
        );
        bytes32 d1 = vault.withdrawDigest(address(acct), address(0), address(acct), 1 ether, 0);
        acct.exec(
            address(vault),
            0,
            abi.encodeCall(QcloakVault.withdraw, (address(0), address(acct), 1 ether, 0, tB.sign(0, d1)))
        );
        assertFalse(acct.lastOk());
        assertEq(bytes4(acct.lastRet()), REENTRANT);
        assertEq(vault.balanceOf(address(acct), address(0)), 2 ether);
        assertFalse(vault.isUsed(tB.root, 1));
        assertEq(address(acct).balance, 8 ether);
    }

    function test_ReentrantReceiver_ExitCannotReenter() public {
        ReentrantReceiver acct = new ReentrantReceiver();
        vm.deal(address(acct), 10 ether);
        acct.exec(address(vault), 0, abi.encodeCall(QcloakVault.setRoot, (tB.root)));
        acct.exec(address(vault), 3 ether, abi.encodeCall(QcloakVault.depositNative, ()));
        acct.exec(address(vault), 0, abi.encodeCall(QcloakVault.requestExit, (address(acct))));
        (,, uint64 unlockAt,) = vault.pendingExit(address(acct));
        vm.warp(unlockAt);
        acct.arm(address(vault), abi.encodeCall(QcloakVault.claimClosed, (address(0), address(acct))));
        acct.exec(address(vault), 0, abi.encodeCall(QcloakVault.executeExit, ()));
        assertFalse(acct.lastOk());
        assertEq(bytes4(acct.lastRet()), REENTRANT);
        assertTrue(vault.closed(address(acct)));
        assertEq(address(acct).balance, 10 ether);
        assertEq(vault.totalHeld(address(0)), 0);
    }

    // ---------------------------------------------------------------- USDT-style token (no return value)

    function test_NoReturnToken_DepositWithdrawExit() public {
        NoReturnToken nr = new NoReturnToken();
        nr.mint(alice, 1000);
        vm.startPrank(alice);
        nr.approve(address(vault), 1000);
        vault.deposit(address(nr), 1000);
        vm.stopPrank();
        assertEq(vault.balanceOf(alice, address(nr)), 1000);

        bytes memory sig = _withdrawSig(tA, alice, address(nr), dest, 300, 0);
        vm.prank(alice);
        vault.withdraw(address(nr), dest, 300, 0, sig);
        assertEq(nr.balanceOf(dest), 300);

        (uint64 unlockAt,) = _requestExit(alice, carol);
        vm.warp(unlockAt);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitTransfer(alice, address(nr), carol, 700, true);
        vm.prank(alice);
        vault.executeExit();
        assertEq(nr.balanceOf(carol), 700);
        assertEq(vault.totalHeld(address(nr)), 0);
    }

    // ---------------------------------------------------------------- fee-on-transfer

    function test_FeeOnTransfer_CreditsWhatArrived() public {
        FeeOnTransferToken fot = new FeeOnTransferToken(100); // 1%
        fot.mint(alice, 10_000);
        vm.startPrank(alice);
        fot.approve(address(vault), 10_000);
        vm.expectEmit(true, true, true, true, address(vault));
        emit Deposited(alice, address(fot), 9_900);
        vault.deposit(address(fot), 10_000);
        vm.stopPrank();
        assertEq(vault.balanceOf(alice, address(fot)), 9_900);
        assertEq(vault.totalHeld(address(fot)), 9_900);
        assertEq(fot.balanceOf(address(vault)), 9_900);
        // withdrawing the full credited balance works (recipient receives net of fee)
        _withdraw(tA, alice, address(fot), dest, 9_900, 0);
        assertEq(fot.balanceOf(dest), 9_801);
        assertEq(fot.balanceOf(address(vault)), 0);
    }

    function test_FeeOnTransfer_NothingReceived() public {
        FeeOnTransferToken fot = new FeeOnTransferToken(10_000); // 100% fee
        fot.mint(alice, 100);
        vm.startPrank(alice);
        fot.approve(address(vault), 100);
        vm.expectRevert(QcloakVault.NothingReceived.selector);
        vault.deposit(address(fot), 100);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- token that reverts / returns false

    function test_RevertingToken_ExitStillClosesAndClaimLater() public {
        BrokenToken bt = new BrokenToken();
        bt.mint(alice, 500);
        vm.startPrank(alice);
        bt.approve(address(vault), 500);
        vault.deposit(address(bt), 500);
        vm.stopPrank();
        _depositNative(alice, 1 ether);
        bt.setMode(true, false);

        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitTransfer(alice, address(bt), dest, 500, false);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitTransfer(alice, address(0), dest, 1 ether, true);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitExecuted(alice, 1, dest);
        vm.prank(alice);
        vault.executeExit();

        assertTrue(vault.closed(alice));
        assertEq(vault.rootOf(alice), bytes32(0));
        assertEq(dest.balance, 1 ether);
        assertEq(vault.balanceOf(alice, address(bt)), 500);
        assertEq(vault.totalHeld(address(bt)), 500);

        // claim reverts while the token is broken; the balance stays claimable
        vm.prank(alice);
        vm.expectRevert("BrokenToken: transfer disabled");
        vault.claimClosed(address(bt), carol);
        assertEq(vault.balanceOf(alice, address(bt)), 500);

        bt.setMode(false, false);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ClosedClaim(alice, address(bt), carol, 500);
        vm.prank(alice);
        vault.claimClosed(address(bt), carol);
        assertEq(bt.balanceOf(carol), 500);
        assertEq(vault.totalHeld(address(bt)), 0);
        assertEq(vault.tokensOf(alice).length, 0);
    }

    function test_FalseReturningToken_ExitOkFalse_WithdrawReverts() public {
        BrokenToken bt = new BrokenToken();
        bt.mint(alice, 500);
        vm.startPrank(alice);
        bt.approve(address(vault), 500);
        vault.deposit(address(bt), 500);
        vm.stopPrank();
        bt.setMode(false, true);

        bytes memory sig = _withdrawSig(tA, alice, address(bt), dest, 1, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, address(bt)));
        vault.withdraw(address(bt), dest, 1, 0, sig);

        (uint64 unlockAt,) = _requestExit(alice, dest);
        vm.warp(unlockAt);
        vm.expectEmit(true, true, true, true, address(vault));
        emit ExitTransfer(alice, address(bt), dest, 500, false);
        vm.prank(alice);
        vault.executeExit();
        assertEq(vault.balanceOf(alice, address(bt)), 500);
    }

    // ---------------------------------------------------------------- 32-token limit and a full exit

    function test_TokenLimit_ExitWith32Tokens() public {
        MockERC20[] memory toks = new MockERC20[](31);
        for (uint256 i = 0; i < 31; ++i) {
            toks[i] = new MockERC20("T");
            _depositToken(alice, toks[i], i + 1);
        }
        _depositNative(alice, 1 ether);
        assertEq(vault.tokensOf(alice).length, 32);
        uint256 g = gasleft();
        _exitNow(alice, dest);
        emit log_named_uint("executeExit gas (32 tokens, incl. warp/prank overhead)", g - gasleft());
        for (uint256 i = 0; i < 31; ++i) {
            assertEq(toks[i].balanceOf(dest), i + 1);
            assertEq(vault.totalHeld(address(toks[i])), 0);
        }
        assertEq(dest.balance, 1 ether);
        assertEq(vault.tokensOf(alice).length, 0);
    }

    // ---------------------------------------------------------------- forced ETH

    function test_ForcedEth_IsSurplusNotUserBalance() public {
        _depositNative(alice, 1 ether);
        new ForceSend{value: 2 ether}(payable(address(vault)));
        assertEq(vault.balanceOf(alice, address(0)), 1 ether);
        assertEq(vault.totalHeld(address(0)), 1 ether);
        vm.prank(owner);
        vault.sweepSurplus(address(0), owner);
        assertEq(owner.balance, 2 ether);
        // user funds untouched and still withdrawable
        _withdraw(tA, alice, address(0), dest, 1 ether, 0);
        assertEq(dest.balance, 1 ether);
        assertEq(address(vault).balance, 0);
    }

    function test_DirectTokenTransfer_IsSurplus() public {
        _depositToken(alice, usd, 100);
        usd.mint(bob, 50);
        vm.prank(bob);
        usd.transfer(address(vault), 50);
        assertEq(vault.balanceOf(bob, address(usd)), 0);
        vm.prank(owner);
        vault.sweepSurplus(address(usd), owner);
        assertEq(usd.balanceOf(owner), 50);
        assertEq(usd.balanceOf(address(vault)), 100);
    }
}
