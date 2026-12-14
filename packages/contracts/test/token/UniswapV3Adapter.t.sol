// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {UniswapV3Adapter} from "../../src/token/adapters/UniswapV3Adapter.sol";
import {ISwapRouter02} from "../../src/token/adapters/ISwapRouter02.sol";
import {NoBurnToken, MockWETH, MockSwapRouter} from "./TokenMocks.sol";

contract UniswapV3AdapterTest is Test {
    uint24 internal constant FEE = 3000;
    MockWETH internal weth;
    MockSwapRouter internal router;
    IERC20 internal token;
    UniswapV3Adapter internal adapter;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public {
        weth = new MockWETH();
        router = new MockSwapRouter();
        token = IERC20(address(new NoBurnToken(address(router), 1e27)));
        adapter = new UniswapV3Adapter(address(weth), address(router), FEE);
        vm.deal(alice, 100 ether);
    }

    function test_Immutables() public view {
        assertEq(address(adapter.weth()), address(weth));
        assertEq(address(adapter.swapRouter()), address(router));
        assertEq(adapter.poolFee(), FEE);
    }

    function test_Constructor_RevertZero() public {
        vm.expectRevert(UniswapV3Adapter.ZeroAddress.selector);
        new UniswapV3Adapter(address(0), address(router), FEE);
        vm.expectRevert(UniswapV3Adapter.ZeroAddress.selector);
        new UniswapV3Adapter(address(weth), address(0), FEE);
    }

    function test_Swap_PaysRecipient_NoResidue() public {
        vm.prank(alice);
        uint256 out = adapter.swapExactETHForToken{value: 2 ether}(address(token), 2000 ether, bob);
        assertEq(out, 2000 ether);
        assertEq(token.balanceOf(bob), 2000 ether);
        assertEq(token.balanceOf(address(adapter)), 0);
        assertEq(weth.balanceOf(address(adapter)), 0);
        assertEq(address(adapter).balance, 0);
        assertEq(weth.allowance(address(adapter), address(router)), 0);
        ISwapRouter02.ExactInputSingleParams memory p = router.last();
        assertEq(p.tokenIn, address(weth));
        assertEq(p.tokenOut, address(token));
        assertEq(p.fee, FEE);
        assertEq(p.recipient, bob);
        assertEq(p.amountIn, 2 ether);
        assertEq(p.amountOutMinimum, 2000 ether);
        assertEq(p.sqrtPriceLimitX96, 0);
    }

    function test_Swap_RevertMinOut() public {
        vm.expectRevert(bytes("Too little received"));
        vm.prank(alice);
        adapter.swapExactETHForToken{value: 1 ether}(address(token), 1000 ether + 1, bob);
    }

    function test_Swap_RevertZeroValue() public {
        vm.expectRevert(UniswapV3Adapter.ZeroAmount.selector);
        adapter.swapExactETHForToken(address(token), 0, bob);
    }

    function test_Swap_RevertZeroTokenOrRecipient() public {
        vm.startPrank(alice);
        vm.expectRevert(UniswapV3Adapter.ZeroAddress.selector);
        adapter.swapExactETHForToken{value: 1}(address(0), 0, bob);
        vm.expectRevert(UniswapV3Adapter.ZeroAddress.selector);
        adapter.swapExactETHForToken{value: 1}(address(token), 0, address(0));
        vm.stopPrank();
    }

    function test_RejectsPlainEth() public {
        vm.prank(alice);
        (bool ok,) = address(adapter).call{value: 1}("");
        assertFalse(ok);
    }

    function testFuzz_Swap(uint256 amountIn, uint256 rate) public {
        amountIn = bound(amountIn, 1, 100 ether);
        rate = bound(rate, 1, 1000);
        router.setRate(rate, 1);
        vm.prank(alice);
        uint256 out = adapter.swapExactETHForToken{value: amountIn}(address(token), amountIn * rate, bob);
        assertEq(out, amountIn * rate);
        assertEq(token.balanceOf(bob), out);
        assertEq(weth.balanceOf(address(router)), amountIn);
        assertEq(address(adapter).balance, 0);
    }
}
