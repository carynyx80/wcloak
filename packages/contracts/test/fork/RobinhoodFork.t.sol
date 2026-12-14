// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {VaultBase} from "../utils/VaultBase.sol";
import {WotsSigner} from "../utils/WotsSigner.sol";
import {WotsVerifier} from "../../src/WotsVerifier.sol";
import {QcloakVault} from "../../src/QcloakVault.sol";
import {IWotsVerifier} from "../../src/interfaces/IWotsVerifier.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Fork tests against Robinhood Chain mainnet (4663): real WETH, USDG and Stock Tokens (spec V5, V7).
///         Skipped unless RH_RPC_MAINNET is set. Stock Token addresses come from RH_STOCK_TOKENS (comma-separated)
///         because the official list must be verified at run time (V5) and is never hard-coded here.
///   RH_RPC_MAINNET=<rpc> RH_STOCK_TOKENS=0x..,0x.. forge test --match-path test/fork/RobinhoodFork.t.sol -vv
contract RobinhoodForkTest is VaultBase {
    using WotsSigner for WotsSigner.Tree;

    // spec section 2 (official token contracts page, read 2026-12-14)
    address internal constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;

    bool internal forked;
    uint32 internal leaf;

    function setUp() public override {
        string memory url = vm.envOr("RH_RPC_MAINNET", string(""));
        if (bytes(url).length == 0) return;
        vm.createSelectFork(url);
        assertEq(block.chainid, 4663, "not Robinhood Chain mainnet");
        forked = true;
        super.setUp();
        _setRoot(alice, tA);
    }

    modifier onlyFork() {
        if (!forked) {
            vm.skip(true);
            return;
        }
        _;
    }

    function _roundTrip(address token, uint256 amount) internal {
        assertGt(token.code.length, 0, "token has no code");
        deal(token, alice, amount);
        vm.startPrank(alice);
        IERC20(token).approve(address(vault), amount);
        vault.deposit(token, amount);
        vm.stopPrank();
        uint256 credited = vault.balanceOf(alice, token);
        assertGt(credited, 0);
        uint256 half = credited / 2;
        uint256 before = IERC20(token).balanceOf(dest);
        _withdraw(tA, alice, token, dest, half, leaf++);
        assertEq(IERC20(token).balanceOf(dest) - before, half);
    }

    function test_Fork_Weth() public onlyFork {
        _roundTrip(WETH, 1 ether);
    }

    function test_Fork_Usdg() public onlyFork {
        _roundTrip(USDG, 1_000e6);
    }

    function test_Fork_StockTokens_DepositWithdrawExit() public onlyFork {
        address[] memory stocks = vm.envOr("RH_STOCK_TOKENS", ",", new address[](0));
        if (stocks.length < 2) {
            emit log("RH_STOCK_TOKENS needs >= 2 verified Stock Token addresses (V5); skipping stock leg");
            vm.skip(true);
            return;
        }
        for (uint256 i = 0; i < stocks.length; ++i) {
            _roundTrip(stocks[i], 10e18);
        }
        (uint64 unlockAt,) = _requestExit(alice, carol);
        vm.warp(unlockAt);
        vm.recordLogs();
        vm.prank(alice);
        vault.executeExit();
        // a failing payout is reported per token (ExitTransfer ok=false) and stays claimable; surface it loudly (V7)
        for (uint256 i = 0; i < stocks.length; ++i) {
            uint256 left = vault.balanceOf(alice, stocks[i]);
            if (left != 0) emit log_named_address("V7: exit transfer failed for Stock Token", stocks[i]);
        }
        assertTrue(vault.closed(alice));
    }

    /// Prints calldata for `cast estimate` against the fork to capture the Arbitrum L1 data component (V12).
    function test_Fork_PrintVerifyCalldata() public onlyFork {
        bytes32 d = bytes32(0);
        bytes memory sig = tA.sign(0, d);
        WotsVerifier v = new WotsVerifier();
        assertTrue(v.verify(d, tA.root, 0, sig));
        emit log_named_bytes(
            "verify calldata",
            abi.encodeWithSignature("verify(bytes32,bytes32,uint32,bytes)", d, tA.root, uint32(0), sig)
        );
    }
}
