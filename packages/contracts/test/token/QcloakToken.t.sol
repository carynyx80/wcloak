// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {QcloakToken} from "../../src/token/QcloakToken.sol";
import {IBurnableToken} from "../../src/token/IBurnableToken.sol";

contract QcloakTokenTest is Test {
    address internal recipient = makeAddr("recipient");
    address internal alice = makeAddr("alice");
    uint256 internal constant SUPPLY = 1_000_000_000 ether;
    QcloakToken internal t;

    function setUp() public {
        t = new QcloakToken(recipient, SUPPLY);
    }

    function test_Metadata() public view {
        assertEq(t.name(), "Qcloak");
        assertEq(t.symbol(), "QCLOAK");
        assertEq(t.decimals(), 18);
        assertEq(t.totalSupply(), SUPPLY);
        assertEq(t.balanceOf(recipient), SUPPLY);
    }

    function test_Constructor_EmitsMintTransfer() public {
        vm.expectEmit(true, true, false, true);
        emit IERC20.Transfer(address(0), alice, 5);
        new QcloakToken(alice, 5);
    }

    function test_Constructor_RevertZeroRecipient() public {
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InvalidReceiver.selector, address(0)));
        new QcloakToken(address(0), 1);
    }

    function test_Constructor_ZeroSupply() public {
        QcloakToken z = new QcloakToken(alice, 0);
        assertEq(z.totalSupply(), 0);
    }

    function testFuzz_Constructor(address to, uint256 supply) public {
        vm.assume(to != address(0));
        QcloakToken z = new QcloakToken(to, supply);
        assertEq(z.totalSupply(), supply);
        assertEq(z.balanceOf(to), supply);
    }

    function test_Burn() public {
        vm.prank(recipient);
        vm.expectEmit(true, true, false, true);
        emit IERC20.Transfer(recipient, address(0), 10 ether);
        t.burn(10 ether);
        assertEq(t.totalSupply(), SUPPLY - 10 ether);
        assertEq(t.balanceOf(recipient), SUPPLY - 10 ether);
    }

    function test_Burn_RevertInsufficientBalance() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, alice, 0, 1));
        t.burn(1);
    }

    function test_BurnFrom() public {
        vm.prank(recipient);
        t.approve(alice, 7);
        vm.prank(alice);
        t.burnFrom(recipient, 7);
        assertEq(t.totalSupply(), SUPPLY - 7);
        assertEq(t.allowance(recipient, alice), 0);
    }

    function test_BurnFrom_RevertNoAllowance() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, alice, 0, 1));
        t.burnFrom(recipient, 1);
    }

    function test_ConformsToIBurnableToken() public {
        IBurnableToken b = IBurnableToken(address(t));
        vm.prank(recipient);
        b.burn(1);
        assertEq(b.totalSupply(), SUPPLY - 1);
    }

    /// No owner, mint, pause or blacklist entry points exist.
    function test_NoAdminSurface() public {
        bytes4[6] memory sels = [
            bytes4(keccak256("owner()")),
            bytes4(keccak256("mint(address,uint256)")),
            bytes4(keccak256("pause()")),
            bytes4(keccak256("blacklist(address)")),
            bytes4(keccak256("transferOwnership(address)")),
            bytes4(keccak256("setFee(uint256)"))
        ];
        for (uint256 i = 0; i < sels.length; ++i) {
            (bool ok,) = address(t).call(abi.encodeWithSelector(sels[i], alice, 1));
            assertFalse(ok);
        }
    }

    function testFuzz_TransferNoTax(uint256 amount) public {
        amount = bound(amount, 0, SUPPLY);
        vm.prank(recipient);
        t.transfer(alice, amount);
        assertEq(t.balanceOf(alice), amount);
        assertEq(t.totalSupply(), SUPPLY);
    }
}
