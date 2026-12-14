// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {stdError} from "forge-std/StdError.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {QcloakToken} from "../../src/token/QcloakToken.sol";
import {QcloakCredits} from "../../src/token/QcloakCredits.sol";
import {NoBurnToken} from "./TokenMocks.sol";

abstract contract CreditsBase is Test {
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 internal constant SUPPLY = 1_000_000_000 ether;
    uint64 internal constant UNIT = 30 days;

    address internal owner = makeAddr("owner");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    event PriceSet(uint8 indexed product, uint256 pricePerUnit);
    event CreditsPurchased(
        address indexed buyer,
        address indexed beneficiary,
        uint8 indexed product,
        uint32 units,
        uint256 amount,
        uint64 validFrom,
        uint64 validUntil
    );
    event OwnerTransferStarted(address indexed to);
    event OwnerTransferred(address indexed from, address indexed to);

    IERC20 internal token;
    QcloakCredits internal credits;
    uint8 internal mode;

    function _deploy(uint8 burnMode) internal {
        mode = burnMode;
        if (burnMode == 0) token = IERC20(address(new QcloakToken(alice, SUPPLY)));
        else token = IERC20(address(new NoBurnToken(alice, SUPPLY)));
        credits = new QcloakCredits(address(token), owner, burnMode);
        vm.startPrank(owner);
        credits.setPrice(1, 100 ether);
        credits.setPrice(2, 250 ether);
        credits.setPrice(3, 10 ether);
        vm.stopPrank();
        vm.prank(alice);
        token.approve(address(credits), type(uint256).max);
        vm.warp(1_800_000_000);
    }

    function _burned() internal view returns (uint256) {
        return mode == 0 ? SUPPLY - token.totalSupply() : token.balanceOf(DEAD);
    }
}

/// Shared behaviour, run once per burn mode.
abstract contract CreditsBehaviour is CreditsBase {
    // ---------------------------------------------------------------- constructor / views
    function test_InitialState() public view {
        assertEq(address(credits.token()), address(token));
        assertEq(credits.owner(), owner);
        assertEq(credits.pendingOwner(), address(0));
        assertEq(credits.burnMode(), mode);
        assertEq(credits.UNIT(), 30 days);
        assertEq(credits.DEAD(), DEAD);
        assertEq(credits.totalBurned(), 0);
        assertEq(credits.priceOf(0), 0);
        assertEq(credits.priceOf(1), 100 ether);
        assertEq(credits.priceOf(4), 0);
        assertEq(credits.paidUntil(alice, 1), 0);
    }

    // ---------------------------------------------------------------- buy: success
    function test_Buy_FreshEntitlement_ExactEventsAndBurn() public {
        uint64 nowTs = uint64(block.timestamp);
        uint64 expected = nowTs + 3 * UNIT;
        vm.recordLogs();
        vm.prank(alice);
        uint64 until = credits.buy(1, 3, bob);
        assertEq(until, expected);

        Vm.Log[] memory logs = vm.getRecordedLogs();
        // CreditsPurchased, Transfer(alice -> credits), Transfer(credits -> 0 | DEAD)
        assertEq(logs.length, 3);
        assertEq(logs[0].emitter, address(credits));
        assertEq(logs[0].topics.length, 4);
        assertEq(logs[0].topics[0], CreditsPurchased.selector);
        assertEq(logs[0].topics[1], bytes32(uint256(uint160(alice))));
        assertEq(logs[0].topics[2], bytes32(uint256(uint160(bob))));
        assertEq(logs[0].topics[3], bytes32(uint256(1)));
        (uint32 units, uint256 amount, uint64 vf, uint64 vu) =
            abi.decode(logs[0].data, (uint32, uint256, uint64, uint64));
        assertEq(units, 3);
        assertEq(amount, 300 ether);
        assertEq(vf, nowTs);
        assertEq(vu, expected);

        assertEq(logs[1].emitter, address(token));
        assertEq(logs[1].topics[0], IERC20.Transfer.selector);
        assertEq(logs[1].topics[1], bytes32(uint256(uint160(alice))));
        assertEq(logs[1].topics[2], bytes32(uint256(uint160(address(credits)))));
        assertEq(abi.decode(logs[1].data, (uint256)), 300 ether);

        assertEq(logs[2].emitter, address(token));
        assertEq(logs[2].topics[1], bytes32(uint256(uint160(address(credits)))));
        assertEq(logs[2].topics[2], bytes32(uint256(uint160(mode == 0 ? address(0) : DEAD))));
        assertEq(abi.decode(logs[2].data, (uint256)), 300 ether);

        assertEq(credits.paidUntil(bob, 1), expected);
        assertEq(credits.paidUntil(alice, 1), 0);
        assertEq(credits.totalBurned(), 300 ether);
        assertEq(_burned(), 300 ether);
        assertEq(token.balanceOf(address(credits)), 0);
        assertEq(token.balanceOf(alice), SUPPLY - 300 ether);
    }

    function test_Buy_ExpectEmit() public {
        vm.expectEmit(true, true, true, true, address(credits));
        emit CreditsPurchased(alice, alice, 2, 1, 250 ether, uint64(block.timestamp), uint64(block.timestamp) + UNIT);
        vm.prank(alice);
        credits.buy(2, 1, alice);
    }

    function test_Buy_ExtendsActiveEntitlement() public {
        vm.prank(alice);
        uint64 first = credits.buy(1, 1, alice);
        vm.warp(block.timestamp + 10 days);
        vm.expectEmit(true, true, true, true, address(credits));
        emit CreditsPurchased(alice, alice, 1, 2, 200 ether, first, first + 2 * UNIT);
        vm.prank(alice);
        uint64 second = credits.buy(1, 2, alice);
        assertEq(second, first + 2 * UNIT);
    }

    function test_Buy_AfterExpiry_StartsNow() public {
        vm.prank(alice);
        uint64 first = credits.buy(1, 1, alice);
        vm.warp(first + 5 days);
        vm.prank(alice);
        uint64 second = credits.buy(1, 1, alice);
        assertEq(second, first + 5 days + UNIT);
    }

    function test_Buy_ExactlyAtExpiry() public {
        vm.prank(alice);
        uint64 first = credits.buy(1, 1, alice);
        vm.warp(first); // no longer active (active iff now < paidUntil)
        vm.prank(alice);
        uint64 second = credits.buy(1, 1, alice);
        assertEq(second, first + UNIT);
    }

    function test_Buy_ProductsIndependent() public {
        vm.startPrank(alice);
        credits.buy(1, 1, bob);
        credits.buy(3, 4, bob);
        vm.stopPrank();
        assertEq(credits.paidUntil(bob, 1), block.timestamp + UNIT);
        assertEq(credits.paidUntil(bob, 2), 0);
        assertEq(credits.paidUntil(bob, 3), block.timestamp + 4 * UNIT);
        assertEq(credits.totalBurned(), 100 ether + 40 ether);
    }

    function test_Buy_GiftByThirdParty() public {
        vm.prank(alice);
        token.transfer(carol, 1000 ether);
        vm.startPrank(carol);
        token.approve(address(credits), 100 ether);
        credits.buy(1, 1, bob);
        vm.stopPrank();
        assertEq(token.balanceOf(carol), 900 ether);
        assertEq(credits.paidUntil(bob, 1), block.timestamp + UNIT);
        assertEq(credits.paidUntil(carol, 1), 0);
    }

    function test_Buy_ExactApproval() public {
        vm.prank(alice);
        token.transfer(carol, 250 ether);
        vm.startPrank(carol);
        token.approve(address(credits), 250 ether);
        credits.buy(2, 1, carol);
        vm.stopPrank();
        assertEq(token.allowance(carol, address(credits)), 0);
        assertEq(token.balanceOf(carol), 0);
    }

    function test_Buy_UsesPriceAtCallTime() public {
        vm.prank(owner);
        credits.setPrice(1, 7);
        vm.prank(alice);
        credits.buy(1, 3, alice);
        assertEq(credits.totalBurned(), 21);
    }

    // ---------------------------------------------------------------- buy: reverts
    function test_Buy_RevertUnknownProduct() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakCredits.UnknownProduct.selector, 0));
        credits.buy(0, 1, alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakCredits.UnknownProduct.selector, 4));
        credits.buy(4, 1, alice);
        vm.expectRevert(abi.encodeWithSelector(QcloakCredits.UnknownProduct.selector, 255));
        credits.buy(255, 1, alice);
        vm.stopPrank();
    }

    function testFuzz_Buy_RevertUnknownProduct(uint8 product) public {
        vm.assume(product == 0 || product > 3);
        vm.expectRevert(abi.encodeWithSelector(QcloakCredits.UnknownProduct.selector, product));
        vm.prank(alice);
        credits.buy(product, 1, alice);
    }

    function test_Buy_RevertDisabled() public {
        vm.prank(owner);
        credits.setPrice(2, 0);
        vm.expectRevert(abi.encodeWithSelector(QcloakCredits.ProductDisabled.selector, 2));
        vm.prank(alice);
        credits.buy(2, 1, alice);
    }

    function test_Buy_RevertDisabledBeforeAnyPrice() public {
        QcloakCredits fresh = new QcloakCredits(address(token), owner, mode);
        for (uint8 p = 1; p <= 3; ++p) {
            vm.expectRevert(abi.encodeWithSelector(QcloakCredits.ProductDisabled.selector, p));
            fresh.buy(p, 1, alice);
        }
    }

    function test_Buy_RevertZeroUnits() public {
        vm.expectRevert(QcloakCredits.ZeroUnits.selector);
        vm.prank(alice);
        credits.buy(1, 0, alice);
    }

    function test_Buy_RevertZeroBeneficiary() public {
        vm.expectRevert(QcloakCredits.ZeroAddress.selector);
        vm.prank(alice);
        credits.buy(1, 1, address(0));
    }

    function test_Buy_RevertNoAllowance() public {
        vm.prank(alice);
        token.transfer(bob, 1000 ether);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(credits), 0, 100 ether)
        );
        vm.prank(bob);
        credits.buy(1, 1, bob);
    }

    function test_Buy_RevertInsufficientBalance() public {
        vm.prank(bob);
        token.approve(address(credits), type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, bob, 0, 100 ether));
        vm.prank(bob);
        credits.buy(1, 1, bob);
    }

    function test_Buy_RevertPriceTimesUnitsOverflow() public {
        vm.prank(owner);
        credits.setPrice(1, type(uint256).max);
        vm.expectRevert(stdError.arithmeticError);
        vm.prank(alice);
        credits.buy(1, 2, alice);
    }

    function test_Buy_RevertPaidUntilOverflow() public {
        vm.prank(owner);
        credits.setPrice(1, 1);
        // max units per call adds ~1.1e16 s; uint64 holds ~1.8e19, so ~1,600 max size purchases overflow
        vm.startPrank(alice);
        uint64 until;
        uint256 i;
        while (true) {
            if (uint256(until == 0 ? block.timestamp : until) + uint256(type(uint32).max) * UNIT > type(uint64).max) {
                break;
            }
            until = credits.buy(1, type(uint32).max, alice);
            ++i;
        }
        uint256 burnedBefore = credits.totalBurned();
        vm.expectRevert(stdError.arithmeticError);
        credits.buy(1, type(uint32).max, alice);
        vm.stopPrank();
        assertEq(credits.totalBurned(), burnedBefore);
        assertGt(i, 1000);
    }

    function test_Buy_StateUnchangedOnRevert() public {
        vm.prank(alice);
        credits.buy(1, 1, bob);
        uint64 before = credits.paidUntil(bob, 1);
        vm.prank(bob); // no tokens, no approval
        vm.expectRevert();
        credits.buy(1, 1, bob);
        assertEq(credits.paidUntil(bob, 1), before);
        assertEq(credits.totalBurned(), 100 ether);
    }

    // ---------------------------------------------------------------- setPrice
    function test_SetPrice() public {
        vm.expectEmit(true, false, false, true, address(credits));
        emit PriceSet(3, 42);
        vm.prank(owner);
        credits.setPrice(3, 42);
        assertEq(credits.priceOf(3), 42);
    }

    function test_SetPrice_Zero_Disables() public {
        vm.expectEmit(true, false, false, true, address(credits));
        emit PriceSet(1, 0);
        vm.prank(owner);
        credits.setPrice(1, 0);
        assertEq(credits.priceOf(1), 0);
    }

    function test_SetPrice_RevertNotOwner() public {
        vm.expectRevert(QcloakCredits.NotOwner.selector);
        vm.prank(alice);
        credits.setPrice(1, 1);
    }

    function testFuzz_SetPrice_RevertNotOwner(address who) public {
        vm.assume(who != owner);
        vm.expectRevert(QcloakCredits.NotOwner.selector);
        vm.prank(who);
        credits.setPrice(1, 1);
    }

    function testFuzz_SetPrice_RevertUnknownProduct(uint8 product, uint256 price) public {
        vm.assume(product == 0 || product > 3);
        vm.expectRevert(abi.encodeWithSelector(QcloakCredits.UnknownProduct.selector, product));
        vm.prank(owner);
        credits.setPrice(product, price);
    }

    function testFuzz_SetPrice(uint8 product, uint256 price) public {
        product = uint8(bound(product, 1, 3));
        vm.prank(owner);
        credits.setPrice(product, price);
        assertEq(credits.priceOf(product), price);
    }

    // ---------------------------------------------------------------- ownership
    function test_Ownership_TwoStep() public {
        vm.expectEmit(true, false, false, false, address(credits));
        emit OwnerTransferStarted(bob);
        vm.prank(owner);
        credits.transferOwnership(bob);
        assertEq(credits.pendingOwner(), bob);
        assertEq(credits.owner(), owner); // unchanged until accepted

        vm.expectEmit(true, true, false, false, address(credits));
        emit OwnerTransferred(owner, bob);
        vm.prank(bob);
        credits.acceptOwnership();
        assertEq(credits.owner(), bob);
        assertEq(credits.pendingOwner(), address(0));

        vm.expectRevert(QcloakCredits.NotOwner.selector);
        vm.prank(owner);
        credits.setPrice(1, 1);
        vm.prank(bob);
        credits.setPrice(1, 1);
        assertEq(credits.priceOf(1), 1);
    }

    function test_Ownership_RevertNotOwner() public {
        vm.expectRevert(QcloakCredits.NotOwner.selector);
        vm.prank(bob);
        credits.transferOwnership(bob);
    }

    function test_Ownership_RevertNotPending() public {
        vm.prank(owner);
        credits.transferOwnership(bob);
        vm.expectRevert(QcloakCredits.NotPendingOwner.selector);
        vm.prank(carol);
        credits.acceptOwnership();
    }

    function test_Ownership_RevertAcceptWithoutPending() public {
        vm.expectRevert(QcloakCredits.NotPendingOwner.selector);
        vm.prank(address(0));
        credits.acceptOwnership();
        vm.expectRevert(QcloakCredits.NotPendingOwner.selector);
        vm.prank(owner);
        credits.acceptOwnership();
    }

    function test_Ownership_CancelWithZero() public {
        vm.startPrank(owner);
        credits.transferOwnership(bob);
        vm.expectEmit(true, false, false, false, address(credits));
        emit OwnerTransferStarted(address(0));
        credits.transferOwnership(address(0));
        vm.stopPrank();
        assertEq(credits.pendingOwner(), address(0));
        vm.expectRevert(QcloakCredits.NotPendingOwner.selector);
        vm.prank(bob);
        credits.acceptOwnership();
    }

    function test_Ownership_PendingCannotActBeforeAccept() public {
        vm.prank(owner);
        credits.transferOwnership(bob);
        vm.expectRevert(QcloakCredits.NotOwner.selector);
        vm.prank(bob);
        credits.setPrice(1, 1);
    }

    // ---------------------------------------------------------------- no withdraw surface, no ETH
    function test_NoWithdrawSurface() public {
        bytes4[4] memory sels = [
            bytes4(keccak256("withdraw(address,uint256)")),
            bytes4(keccak256("withdraw()")),
            bytes4(keccak256("rescue(address,address,uint256)")),
            bytes4(keccak256("refund(address,uint8)"))
        ];
        for (uint256 i = 0; i < sels.length; ++i) {
            (bool ok,) = address(credits).call(abi.encodeWithSelector(sels[i], alice, 1, 1));
            assertFalse(ok);
        }
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        (bool sent,) = address(credits).call{value: 1}("");
        assertFalse(sent);
    }

    // ---------------------------------------------------------------- fuzz: amounts, units, extension math
    function testFuzz_Buy(uint8 product, uint32 units, uint256 price, uint64 preWarp, address beneficiary) public {
        product = uint8(bound(product, 1, 3));
        units = uint32(bound(units, 1, type(uint32).max));
        price = bound(price, 1, SUPPLY / units);
        vm.assume(beneficiary != address(0));
        vm.prank(owner);
        credits.setPrice(product, price);
        vm.warp(bound(preWarp, 1, type(uint32).max));

        uint256 amount = price * units;
        uint64 expected = uint64(block.timestamp) + uint64(units) * UNIT;
        uint256 aliceBefore = token.balanceOf(alice);
        vm.expectEmit(true, true, true, true, address(credits));
        emit CreditsPurchased(alice, beneficiary, product, units, amount, uint64(block.timestamp), expected);
        vm.prank(alice);
        uint64 until = credits.buy(product, units, beneficiary);

        assertEq(until, expected);
        assertEq(credits.paidUntil(beneficiary, product), expected);
        assertEq(credits.totalBurned(), amount);
        assertEq(_burned(), amount);
        assertEq(token.balanceOf(alice), aliceBefore - amount);
        assertEq(token.balanceOf(address(credits)), 0);
    }

    function testFuzz_Extension(uint32 u1, uint32 u2, uint64 gap) public {
        u1 = uint32(bound(u1, 1, 100_000));
        u2 = uint32(bound(u2, 1, 100_000));
        gap = uint64(bound(gap, 0, uint256(u1) * UNIT * 2));
        vm.prank(owner);
        credits.setPrice(1, 1);
        uint64 t0 = uint64(block.timestamp);
        vm.prank(alice);
        uint64 first = credits.buy(1, u1, bob);
        assertEq(first, t0 + uint64(u1) * UNIT);

        vm.warp(t0 + gap);
        uint64 nowTs = uint64(block.timestamp);
        uint64 validFrom = first > nowTs ? first : nowTs;
        vm.expectEmit(true, true, true, true, address(credits));
        emit CreditsPurchased(alice, bob, 1, u2, u2, validFrom, validFrom + uint64(u2) * UNIT);
        vm.prank(alice);
        uint64 second = credits.buy(1, u2, bob);
        assertEq(second, validFrom + uint64(u2) * UNIT);
        // active iff now < paidUntil
        assertTrue(block.timestamp < credits.paidUntil(bob, 1));
        assertEq(credits.totalBurned(), uint256(u1) + u2);
    }
}

contract QcloakCreditsBurnModeTest is CreditsBehaviour {
    function setUp() public {
        _deploy(0);
    }

    function test_Constructor_EmitsOwnerTransferred() public {
        vm.expectEmit(true, true, false, false);
        emit OwnerTransferred(address(0), bob);
        new QcloakCredits(address(token), bob, 0);
    }

    function test_Constructor_RevertZeroToken() public {
        vm.expectRevert(QcloakCredits.ZeroAddress.selector);
        new QcloakCredits(address(0), owner, 0);
    }

    function test_Constructor_RevertZeroOwner() public {
        vm.expectRevert(QcloakCredits.ZeroAddress.selector);
        new QcloakCredits(address(token), address(0), 0);
    }

    function testFuzz_Constructor_RevertInvalidBurnMode(uint8 m) public {
        m = uint8(bound(m, 2, 255));
        vm.expectRevert(abi.encodeWithSelector(QcloakCredits.InvalidBurnMode.selector, m));
        new QcloakCredits(address(token), owner, m);
    }

    function test_SupplyShrinks() public {
        vm.prank(alice);
        credits.buy(1, 2, alice);
        assertEq(token.totalSupply(), SUPPLY - 200 ether);
        assertEq(token.balanceOf(DEAD), 0);
    }
}

contract QcloakCreditsDeadModeTest is CreditsBehaviour {
    function setUp() public {
        _deploy(1);
    }

    function test_DeadMode_SupplyUnchanged_DeadHolds() public {
        vm.prank(alice);
        credits.buy(1, 2, alice);
        assertEq(token.totalSupply(), SUPPLY); // token has no burn; tokens are parked at 0x...dEaD
        assertEq(token.balanceOf(DEAD), 200 ether);
        assertEq(credits.totalBurned(), 200 ether);
    }

    /// burnMode 0 against a token without burn() reverts the whole purchase (nothing is taken).
    function test_BurnModeAgainstNoBurnToken_Reverts() public {
        QcloakCredits wrong = new QcloakCredits(address(token), owner, 0);
        vm.prank(owner);
        wrong.setPrice(1, 1 ether);
        vm.startPrank(alice);
        token.approve(address(wrong), 1 ether);
        uint256 before = token.balanceOf(alice);
        vm.expectRevert();
        wrong.buy(1, 1, alice);
        vm.stopPrank();
        assertEq(token.balanceOf(alice), before);
        assertEq(wrong.paidUntil(alice, 1), 0);
    }
}
