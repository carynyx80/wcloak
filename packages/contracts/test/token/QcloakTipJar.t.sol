// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QcloakToken} from "../../src/token/QcloakToken.sol";
import {QcloakTipJar} from "../../src/token/QcloakTipJar.sol";
import {ISwapRouter02} from "../../src/token/adapters/ISwapRouter02.sol";
import {UniswapV3Adapter} from "../../src/token/adapters/UniswapV3Adapter.sol";
import {NoBurnToken, MockWETH, MockSwapRouter} from "./TokenMocks.sol";

abstract contract TipJarBase is Test {
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 internal constant SUPPLY = 1_000_000_000 ether;
    uint24 internal constant FEE = 10000;
    uint256 internal constant MAX_ETH = 1 ether;
    uint64 internal constant INTERVAL = 1 days;

    address internal keeper = makeAddr("keeper");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    event Tipped(address indexed from, address indexed forAccount, uint256 amount);
    event BuybackBurned(uint256 ethIn, uint256 tokenOut, uint256 minOut);
    event KeeperSet(address indexed keeper);

    IERC20 internal token;
    MockWETH internal weth;
    MockSwapRouter internal router;
    UniswapV3Adapter internal adapter;
    QcloakTipJar internal jar;
    uint8 internal mode;

    function _deploy(uint8 burnMode) internal {
        mode = burnMode;
        weth = new MockWETH();
        router = new MockSwapRouter();
        if (burnMode == 0) token = IERC20(address(new QcloakToken(address(router), SUPPLY)));
        else token = IERC20(address(new NoBurnToken(address(router), SUPPLY)));
        adapter = new UniswapV3Adapter(address(weth), address(router), FEE);
        jar = new QcloakTipJar(address(token), address(adapter), keeper, MAX_ETH, INTERVAL, burnMode);
        vm.deal(alice, 100 ether);
        vm.warp(1_800_000_000);
    }

    function _burned() internal view returns (uint256) {
        return mode == 0 ? SUPPLY - token.totalSupply() : token.balanceOf(DEAD);
    }

    function _fund(uint256 amount) internal {
        vm.prank(alice);
        jar.tip{value: amount}(bob);
    }
}

abstract contract TipJarBehaviour is TipJarBase {
    // ---------------------------------------------------------------- constructor / views
    function test_InitialState() public view {
        assertEq(address(jar.token()), address(token));
        assertEq(address(jar.adapter()), address(adapter));
        assertEq(jar.keeper(), keeper);
        assertEq(jar.maxEthPerBuyback(), MAX_ETH);
        assertEq(jar.minInterval(), INTERVAL);
        assertEq(jar.burnMode(), mode);
        assertEq(jar.lastBuybackAt(), 0);
        assertEq(jar.totalBurned(), 0);
        assertEq(jar.DEAD(), DEAD);
    }

    function test_Constructor_EmitsKeeperSet() public {
        vm.expectEmit(true, false, false, false);
        emit KeeperSet(bob);
        new QcloakTipJar(address(token), address(adapter), bob, MAX_ETH, INTERVAL, mode);
    }

    function test_Constructor_RevertZeroAddresses() public {
        vm.expectRevert(QcloakTipJar.ZeroAddress.selector);
        new QcloakTipJar(address(0), address(adapter), keeper, MAX_ETH, INTERVAL, mode);
        vm.expectRevert(QcloakTipJar.ZeroAddress.selector);
        new QcloakTipJar(address(token), address(0), keeper, MAX_ETH, INTERVAL, mode);
        vm.expectRevert(QcloakTipJar.ZeroAddress.selector);
        new QcloakTipJar(address(token), address(adapter), address(0), MAX_ETH, INTERVAL, mode);
    }

    function test_Constructor_RevertZeroMax() public {
        vm.expectRevert(QcloakTipJar.ZeroAmount.selector);
        new QcloakTipJar(address(token), address(adapter), keeper, 0, INTERVAL, mode);
    }

    function testFuzz_Constructor_RevertInvalidBurnMode(uint8 m) public {
        m = uint8(bound(m, 2, 255));
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.InvalidBurnMode.selector, m));
        new QcloakTipJar(address(token), address(adapter), keeper, MAX_ETH, INTERVAL, m);
    }

    // ---------------------------------------------------------------- tips
    function test_Tip() public {
        vm.expectEmit(true, true, false, true, address(jar));
        emit Tipped(alice, bob, 0.3 ether);
        vm.prank(alice);
        jar.tip{value: 0.3 ether}(bob);
        assertEq(address(jar).balance, 0.3 ether);
    }

    function test_Tip_NoAccount() public {
        vm.expectEmit(true, true, false, true, address(jar));
        emit Tipped(alice, address(0), 1);
        vm.prank(alice);
        jar.tip{value: 1}(address(0));
    }

    function test_Receive() public {
        vm.expectEmit(true, true, false, true, address(jar));
        emit Tipped(alice, address(0), 2 ether);
        vm.prank(alice);
        (bool ok,) = address(jar).call{value: 2 ether}("");
        assertTrue(ok);
        assertEq(address(jar).balance, 2 ether);
    }

    function test_Tip_RevertZero() public {
        vm.expectRevert(QcloakTipJar.ZeroAmount.selector);
        vm.prank(alice);
        jar.tip(bob);
    }

    function test_Receive_RevertZero() public {
        vm.prank(alice);
        (bool ok, bytes memory ret) = address(jar).call("");
        assertFalse(ok);
        assertEq(bytes4(ret), QcloakTipJar.ZeroAmount.selector);
    }

    function test_UnknownCalldata_Reverts() public {
        vm.prank(alice);
        (bool ok,) = address(jar).call{value: 1}(abi.encodeWithSignature("withdraw(uint256)", 1));
        assertFalse(ok);
    }

    function testFuzz_Tip(address from, address forAccount, uint96 amount) public {
        vm.assume(amount > 0);
        vm.assume(from != address(jar));
        vm.deal(from, amount);
        vm.expectEmit(true, true, false, true, address(jar));
        emit Tipped(from, forAccount, amount);
        vm.prank(from);
        jar.tip{value: amount}(forAccount);
        assertEq(address(jar).balance, amount);
    }

    // ---------------------------------------------------------------- buyback: success
    function test_Buyback_ExactEventsAndBurn() public {
        _fund(3 ether);
        uint256 out = router.quote(0.5 ether);
        uint256 minOut = out - 1;
        vm.recordLogs();
        vm.prank(keeper);
        jar.buybackAndBurn(0.5 ether, minOut);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        // Find BuybackBurned and check it is emitted exactly once with exact data.
        uint256 found;
        for (uint256 i = 0; i < logs.length; ++i) {
            if (logs[i].emitter == address(jar)) {
                assertEq(logs[i].topics[0], BuybackBurned.selector);
                (uint256 a, uint256 b, uint256 c) = abi.decode(logs[i].data, (uint256, uint256, uint256));
                assertEq(a, 0.5 ether);
                assertEq(b, out);
                assertEq(c, minOut);
                ++found;
            }
        }
        assertEq(found, 1);
        // The last log is the burn transfer from the jar to 0 (burn mode) or to DEAD.
        Vm.Log memory burnLog = logs[logs.length - 1];
        assertEq(burnLog.emitter, address(token));
        assertEq(burnLog.topics[0], IERC20.Transfer.selector);
        assertEq(burnLog.topics[1], bytes32(uint256(uint160(address(jar)))));
        assertEq(burnLog.topics[2], bytes32(uint256(uint160(mode == 0 ? address(0) : DEAD))));
        assertEq(abi.decode(burnLog.data, (uint256)), out);

        assertEq(address(jar).balance, 2.5 ether);
        assertEq(token.balanceOf(address(jar)), 0);
        assertEq(weth.balanceOf(address(jar)), 0);
        assertEq(weth.balanceOf(address(adapter)), 0);
        assertEq(address(adapter).balance, 0);
        assertEq(weth.allowance(address(adapter), address(router)), 0);
        assertEq(weth.balanceOf(address(router)), 0.5 ether);
        assertEq(jar.totalBurned(), out);
        assertEq(_burned(), out);
        assertEq(jar.lastBuybackAt(), block.timestamp);
    }

    function test_Buyback_ExpectEmitAndRouterParams() public {
        _fund(1 ether);
        vm.expectEmit(false, false, false, true, address(jar));
        emit BuybackBurned(1 ether, 1000 ether, 1000 ether);
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 1000 ether); // exactly minOut succeeds

        ISwapRouter02.ExactInputSingleParams memory p = router.last();
        assertEq(p.tokenIn, address(weth));
        assertEq(p.tokenOut, address(token));
        assertEq(p.fee, FEE);
        assertEq(p.recipient, address(jar));
        assertEq(p.amountIn, 1 ether);
        assertEq(p.amountOutMinimum, 1000 ether);
        assertEq(p.sqrtPriceLimitX96, 0);
        assertEq(router.lastMsgValue(), 0); // ETH is wrapped by the adapter; the router only sees WETH
        assertEq(router.calls(), 1);
    }

    function test_Buyback_IntervalBoundary() public {
        _fund(5 ether);
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
        uint256 t0 = block.timestamp;

        vm.warp(t0 + INTERVAL - 1);
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.TooSoon.selector, t0 + INTERVAL));
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);

        vm.warp(t0 + INTERVAL);
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
        assertEq(jar.lastBuybackAt(), t0 + INTERVAL);
        assertEq(address(jar).balance, 3 ether);
    }

    function test_Buyback_SameBlockTwice_Reverts() public {
        _fund(5 ether);
        vm.startPrank(keeper);
        jar.buybackAndBurn(1 ether, 0);
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.TooSoon.selector, block.timestamp + INTERVAL));
        jar.buybackAndBurn(1 ether, 0);
        vm.stopPrank();
    }

    function test_Buyback_ZeroInterval_AllowsBackToBack() public {
        QcloakTipJar j = new QcloakTipJar(address(token), address(adapter), keeper, MAX_ETH, 0, mode);
        vm.prank(alice);
        j.tip{value: 2 ether}(bob);
        vm.startPrank(keeper);
        j.buybackAndBurn(1 ether, 0);
        j.buybackAndBurn(1 ether, 0);
        vm.stopPrank();
        assertEq(address(j).balance, 0);
        assertEq(j.totalBurned(), 2000 ether);
    }

    function test_Buyback_FullMaxAndWholeBalance() public {
        _fund(MAX_ETH);
        vm.prank(keeper);
        jar.buybackAndBurn(MAX_ETH, 0);
        assertEq(address(jar).balance, 0);
    }

    // ---------------------------------------------------------------- buyback: reverts
    function test_Buyback_RevertNotKeeper() public {
        _fund(1 ether);
        vm.expectRevert(QcloakTipJar.NotKeeper.selector);
        vm.prank(alice);
        jar.buybackAndBurn(1 ether, 0);
    }

    function testFuzz_Buyback_RevertNotKeeper(address who) public {
        vm.assume(who != keeper);
        _fund(1 ether);
        vm.expectRevert(QcloakTipJar.NotKeeper.selector);
        vm.prank(who);
        jar.buybackAndBurn(0.1 ether, 0);
    }

    function test_Buyback_RevertZero() public {
        _fund(1 ether);
        vm.expectRevert(QcloakTipJar.ZeroAmount.selector);
        vm.prank(keeper);
        jar.buybackAndBurn(0, 0);
    }

    function test_Buyback_RevertAboveMax() public {
        _fund(5 ether);
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.AmountTooLarge.selector, MAX_ETH + 1, MAX_ETH));
        vm.prank(keeper);
        jar.buybackAndBurn(MAX_ETH + 1, 0);
    }

    function test_Buyback_RevertInsufficientBalance() public {
        _fund(0.2 ether);
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.InsufficientBalance.selector, 0.5 ether, 0.2 ether));
        vm.prank(keeper);
        jar.buybackAndBurn(0.5 ether, 0);
    }

    function test_Buyback_RevertMinOut_RouterEnforced() public {
        _fund(1 ether);
        vm.expectRevert(bytes("Too little received"));
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 1000 ether + 1);
        assertEq(jar.lastBuybackAt(), 0); // whole call rolled back
        assertEq(address(jar).balance, 1 ether);
    }

    function test_Buyback_RevertMinOut_JarEnforced() public {
        router.setMode(MockSwapRouter.Mode.IgnoreMinOut);
        router.setRate(1, 2); // pays 0.5 per wei in
        _fund(1 ether);
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.InsufficientOutput.selector, 0.5 ether, 0.6 ether));
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0.6 ether);
        assertEq(address(jar).balance, 1 ether);
    }

    function test_Buyback_RevertZeroOutput() public {
        router.setRate(0, 1);
        _fund(1 ether);
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.InsufficientOutput.selector, 0, 0));
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
    }

    function test_Buyback_RevertRouterPaysElsewhere() public {
        router.setMode(MockSwapRouter.Mode.PayElsewhere);
        _fund(1 ether);
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.InsufficientOutput.selector, 0, 1));
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 1);
    }

    function test_Buyback_RevertRouterDown() public {
        router.setMode(MockSwapRouter.Mode.Revert);
        _fund(1 ether);
        vm.expectRevert(bytes("router down"));
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
    }

    function test_Buyback_ReentryFromRouterRejected() public {
        router.setMode(MockSwapRouter.Mode.Reenter);
        router.setReenter(address(jar), abi.encodeCall(QcloakTipJar.buybackAndBurn, (0.1 ether, 0)));
        _fund(2 ether);
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
        assertFalse(router.reenterOk());
        assertEq(bytes4(router.reenterRet()), QcloakTipJar.NotKeeper.selector);
        assertEq(address(jar).balance, 1 ether);
    }

    /// Only the swap's own output is burned; tokens donated earlier stay where they are and are not counted.
    function test_Buyback_BurnsExactlyReceived() public {
        vm.prank(address(router));
        token.transfer(address(jar), 5 ether);
        _fund(1 ether);
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
        assertEq(token.balanceOf(address(jar)), 5 ether);
        assertEq(jar.totalBurned(), 1000 ether);
    }

    // ---------------------------------------------------------------- keeper
    function test_SetKeeper() public {
        vm.expectEmit(true, false, false, false, address(jar));
        emit KeeperSet(bob);
        vm.prank(keeper);
        jar.setKeeper(bob);
        assertEq(jar.keeper(), bob);

        _fund(1 ether);
        vm.expectRevert(QcloakTipJar.NotKeeper.selector);
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
        vm.prank(bob);
        jar.buybackAndBurn(1 ether, 0);
    }

    function test_SetKeeper_RevertNotKeeper() public {
        vm.expectRevert(QcloakTipJar.NotKeeper.selector);
        vm.prank(alice);
        jar.setKeeper(alice);
    }

    function test_SetKeeper_RevertZero() public {
        vm.expectRevert(QcloakTipJar.ZeroAddress.selector);
        vm.prank(keeper);
        jar.setKeeper(address(0));
    }

    // ---------------------------------------------------------------- fuzz
    function testFuzz_Buyback(uint256 tips, uint256 ethIn, uint256 rateNum, uint256 slack) public {
        tips = bound(tips, 1, 50 ether);
        ethIn = bound(ethIn, 1, MAX_ETH);
        rateNum = bound(rateNum, 1, 10_000);
        router.setRate(rateNum, 1);
        vm.deal(alice, tips);
        _fund(tips);
        uint256 out = ethIn * rateNum;
        slack = bound(slack, 0, out);
        uint256 minOut = out - slack;
        uint256 aliceEth = alice.balance;
        uint256 keeperEth = keeper.balance;

        vm.prank(keeper);
        if (ethIn > tips) {
            vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.InsufficientBalance.selector, ethIn, tips));
            jar.buybackAndBurn(ethIn, minOut);
            return;
        }
        vm.expectEmit(false, false, false, true, address(jar));
        emit BuybackBurned(ethIn, out, minOut);
        jar.buybackAndBurn(ethIn, minOut);
        assertEq(address(jar).balance, tips - ethIn);
        assertEq(weth.balanceOf(address(router)), ethIn); // the only place ETH went
        assertEq(alice.balance, aliceEth);
        assertEq(keeper.balance, keeperEth);
        assertEq(token.balanceOf(address(jar)), 0);
        assertEq(_burned(), out);
        assertEq(jar.totalBurned(), out);
    }

    function testFuzz_Buyback_MinOutRevert(uint256 ethIn, uint256 extra) public {
        ethIn = bound(ethIn, 1, MAX_ETH);
        extra = bound(extra, 1, type(uint128).max);
        router.setMode(MockSwapRouter.Mode.IgnoreMinOut);
        _fund(MAX_ETH);
        uint256 out = router.quote(ethIn);
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.InsufficientOutput.selector, out, out + extra));
        vm.prank(keeper);
        jar.buybackAndBurn(ethIn, out + extra);
    }

    function testFuzz_Buyback_RevertAboveMax(uint256 ethIn) public {
        ethIn = bound(ethIn, MAX_ETH + 1, type(uint256).max);
        _fund(10 ether);
        vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.AmountTooLarge.selector, ethIn, MAX_ETH));
        vm.prank(keeper);
        jar.buybackAndBurn(ethIn, 0);
    }

    function testFuzz_Interval(uint64 dt) public {
        dt = uint64(bound(dt, 0, 3 * INTERVAL));
        _fund(2 ether);
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
        uint256 t0 = block.timestamp;
        vm.warp(t0 + dt);
        vm.prank(keeper);
        if (dt < INTERVAL) {
            vm.expectRevert(abi.encodeWithSelector(QcloakTipJar.TooSoon.selector, t0 + INTERVAL));
        }
        jar.buybackAndBurn(1 ether, 0);
    }
}

contract QcloakTipJarBurnModeTest is TipJarBehaviour {
    function setUp() public {
        _deploy(0);
    }

    function test_SupplyShrinks() public {
        _fund(1 ether);
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
        assertEq(token.totalSupply(), SUPPLY - 1000 ether);
    }
}

contract QcloakTipJarDeadModeTest is TipJarBehaviour {
    function setUp() public {
        _deploy(1);
    }

    function test_DeadMode() public {
        _fund(1 ether);
        vm.prank(keeper);
        jar.buybackAndBurn(1 ether, 0);
        assertEq(token.totalSupply(), SUPPLY);
        assertEq(token.balanceOf(DEAD), 1000 ether);
    }
}
