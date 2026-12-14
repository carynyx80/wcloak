// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {CommonBase} from "forge-std/Base.sol";
import {StdCheats} from "forge-std/StdCheats.sol";
import {StdUtils} from "forge-std/StdUtils.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QcloakToken} from "../../src/token/QcloakToken.sol";
import {QcloakCredits} from "../../src/token/QcloakCredits.sol";
import {QcloakTipJar} from "../../src/token/QcloakTipJar.sol";
import {UniswapV3Adapter} from "../../src/token/adapters/UniswapV3Adapter.sol";
import {NoBurnToken, MockWETH, MockSwapRouter} from "./TokenMocks.sol";

/// @notice Random buys, price changes, ownership moves, tips, buybacks and time travel. Ghosts are read from the
///         emitted events (CreditsPurchased.amount, BuybackBurned.ethIn / tokenOut), not recomputed.
contract TokenHandler is CommonBase, StdCheats, StdUtils {
    bytes32 internal constant PURCHASED =
        keccak256("CreditsPurchased(address,address,uint8,uint32,uint256,uint64,uint64)");
    bytes32 internal constant BOUGHT_BACK = keccak256("BuybackBurned(uint256,uint256,uint256)");

    QcloakCredits public immutable credits;
    QcloakTipJar public immutable jar;
    IERC20 public immutable token;
    address public immutable keeper;
    address[4] public actors;

    uint256 public ghostPurchasedSum; // Σ CreditsPurchased.amount
    uint256 public ghostPurchases;
    uint256 public ghostTips; // Σ msg.value of tips
    uint256 public ghostEthIn; // Σ BuybackBurned.ethIn
    uint256 public ghostTokenOut; // Σ BuybackBurned.tokenOut
    uint256 public ghostPaidUntilDecreased;
    uint256 public ghostOwnerChangedWithoutAccept;
    address public ghostOwner;

    constructor(QcloakCredits c, QcloakTipJar j, IERC20 t, address keeper_, address[4] memory a) {
        credits = c;
        jar = j;
        token = t;
        keeper = keeper_;
        actors = a;
        ghostOwner = c.owner();
    }

    function buy(uint256 actorSeed, uint256 benSeed, uint8 product, uint32 units) external {
        address actor = actors[actorSeed % 4];
        address ben = actors[benSeed % 4];
        product = uint8(bound(product, 0, 4)); // includes unknown ids
        units = uint32(bound(units, 0, 400)); // includes zero
        uint64 before = credits.paidUntil(ben, product);
        vm.recordLogs();
        vm.prank(actor);
        bool ok;
        try credits.buy(product, units, ben) returns (uint64) {
            ok = true;
        } catch {}
        // recordLogs also captures logs of reverted frames: only count events of calls that succeeded
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; ok && i < logs.length; ++i) {
            if (logs[i].emitter == address(credits) && logs[i].topics[0] == PURCHASED) {
                (, uint256 amount,,) = abi.decode(logs[i].data, (uint32, uint256, uint64, uint64));
                ghostPurchasedSum += amount;
                ghostPurchases++;
            }
        }
        if (credits.paidUntil(ben, product) < before) ghostPaidUntilDecreased++;
    }

    function setPrice(uint256 callerSeed, uint8 product, uint256 price) external {
        address caller = callerSeed % 3 == 0 ? actors[callerSeed % 4] : credits.owner();
        product = uint8(bound(product, 0, 4));
        price = bound(price, 0, 1_000_000 ether);
        vm.prank(caller);
        try credits.setPrice(product, price) {} catch {}
    }

    function moveOwnership(uint256 seed, bool accept) external {
        address to = actors[seed % 4];
        address current = credits.owner();
        vm.prank(seed % 5 == 0 ? to : current);
        try credits.transferOwnership(to) {} catch {}
        if (accept) {
            vm.prank(to);
            try credits.acceptOwnership() {
                ghostOwner = to;
            } catch {}
        }
        if (credits.owner() != ghostOwner) ghostOwnerChangedWithoutAccept++;
    }

    function tip(uint256 actorSeed, uint96 amount) external {
        address actor = actors[actorSeed % 4];
        uint256 v = bound(amount, 0, 5 ether);
        vm.deal(actor, v);
        vm.prank(actor);
        try jar.tip{value: v}(actors[(actorSeed % 4 + 1) % 4]) {
            ghostTips += v;
        } catch {}
    }

    function buyback(uint256 ethIn, uint256 minOut, bool asKeeper) external {
        ethIn = bound(ethIn, 0, 2 ether);
        minOut = bound(minOut, 0, 2_000 ether);
        vm.recordLogs();
        vm.prank(asKeeper ? keeper : actors[0]);
        bool ok;
        try jar.buybackAndBurn(ethIn, minOut) {
            ok = true;
        } catch {}
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; ok && i < logs.length; ++i) {
            if (logs[i].emitter == address(jar) && logs[i].topics[0] == BOUGHT_BACK) {
                (uint256 a, uint256 b,) = abi.decode(logs[i].data, (uint256, uint256, uint256));
                ghostEthIn += a;
                ghostTokenOut += b;
            }
        }
    }

    function warp(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 0, 90 days));
    }
}

abstract contract TokenInvariantsBase is Test {
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 internal constant SUPPLY = 1_000_000_000 ether;
    TokenHandler internal handler;
    QcloakCredits internal credits;
    QcloakTipJar internal jar;
    IERC20 internal token;
    MockSwapRouter internal router;
    uint8 internal mode;
    address[4] internal actors;

    function _setUp(uint8 burnMode) internal {
        mode = burnMode;
        vm.warp(1_800_000_000);
        address owner = makeAddr("owner");
        address keeper = makeAddr("keeper");
        actors = [makeAddr("a0"), makeAddr("a1"), makeAddr("a2"), owner];
        router = new MockSwapRouter();
        MockWETH weth = new MockWETH();
        address treasury = makeAddr("treasury");
        if (burnMode == 0) token = IERC20(address(new QcloakToken(treasury, SUPPLY)));
        else token = IERC20(address(new NoBurnToken(treasury, SUPPLY)));
        credits = new QcloakCredits(address(token), owner, burnMode);
        UniswapV3Adapter adapter = new UniswapV3Adapter(address(weth), address(router), 3000);
        jar = new QcloakTipJar(address(token), address(adapter), keeper, 1 ether, 1 hours, burnMode);
        vm.startPrank(owner);
        credits.setPrice(1, 3 ether);
        credits.setPrice(2, 5 ether);
        credits.setPrice(3, 1 ether);
        vm.stopPrank();
        vm.startPrank(treasury);
        token.transfer(address(router), SUPPLY / 2);
        for (uint256 i = 0; i < 4; ++i) {
            token.transfer(actors[i], SUPPLY / 8);
        }
        vm.stopPrank();
        for (uint256 i = 0; i < 4; ++i) {
            vm.prank(actors[i]);
            token.approve(address(credits), type(uint256).max);
        }
        handler = new TokenHandler(credits, jar, token, keeper, actors);
        targetContract(address(handler));
    }

    function _burnedOnToken() internal view returns (uint256) {
        return mode == 0 ? SUPPLY - token.totalSupply() : token.balanceOf(DEAD);
    }

    /// The credits contract never holds a token balance after any call.
    function invariant_CreditsBalanceZero() public view {
        assertEq(token.balanceOf(address(credits)), 0);
    }

    /// totalBurned equals the sum of CreditsPurchased.amount.
    function invariant_TotalBurnedEqualsPurchases() public view {
        assertEq(credits.totalBurned(), handler.ghostPurchasedSum());
    }

    /// What left circulation equals what both contracts report burned.
    function invariant_BurnedMatchesToken() public view {
        assertEq(_burnedOnToken(), credits.totalBurned() + jar.totalBurned());
        assertEq(jar.totalBurned(), handler.ghostTokenOut());
    }

    /// Tip jar ETH only leaves through the swap: balance == tips - Σ ethIn, and the router got exactly Σ ethIn.
    function invariant_TipJarEthAccounting() public view {
        assertEq(address(jar).balance, handler.ghostTips() - handler.ghostEthIn());
        assertEq(
            IERC20(address(UniswapV3Adapter(address(jar.adapter())).weth())).balanceOf(address(router)),
            handler.ghostEthIn()
        );
        assertEq(token.balanceOf(address(jar)), 0);
        assertEq(address(jar.adapter()).balance, 0);
    }

    function invariant_EntitlementsNeverShrink() public view {
        assertEq(handler.ghostPaidUntilDecreased(), 0);
        assertEq(handler.ghostOwnerChangedWithoutAccept(), 0);
    }
}

contract TokenInvariantsBurnMode is TokenInvariantsBase {
    function setUp() public {
        _setUp(0);
    }
}

contract TokenInvariantsDeadMode is TokenInvariantsBase {
    function setUp() public {
        _setUp(1);
    }
}
