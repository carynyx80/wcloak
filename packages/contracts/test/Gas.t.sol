// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {VaultBase} from "./utils/VaultBase.sol";
import {WotsSigner} from "./utils/WotsSigner.sol";

/// @notice Execution-gas measurements (no intrinsic 21k / calldata cost, no Arbitrum L1 data component).
///         Named results are written by forge to snapshots/GasTest.json; docs/measurements.json is built from them.
contract GasTest is VaultBase {
    using WotsSigner for WotsSigner.Tree;

    bytes32 internal constant PATTERN = 0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef;

    function setUp() public override {
        super.setUp();
        _setRoot(alice, tA);
        _depositNative(alice, 10 ether);
        _depositToken(alice, usd, 1e24);
    }

    function _verifyGas(string memory name, bytes32 digest, uint32 leaf) internal {
        bytes memory sig = tA.sign(leaf, digest);
        bool ok = verifier.verify(digest, tA.root, leaf, sig);
        vm.snapshotGasLastCall(name);
        assertTrue(ok);
    }

    /// all-0 digest: every message digit 0 -> 15 steps per message chain (most work); checksum digits 3,12,0.
    function test_Gas_Verify_All0() public {
        _verifyGas("verify_all0_worst", bytes32(0), 0);
    }

    /// all-f digest: every message digit 15 -> 0 steps per message chain (least work); checksum digits 0,0,0.
    function test_Gas_Verify_AllF() public {
        _verifyGas("verify_allF_best", bytes32(type(uint256).max), 0);
    }

    /// mixed digests: the 0x0123..ef pattern and a keccak digest (typical).
    function test_Gas_Verify_Mixed() public {
        _verifyGas("verify_pattern_mixed", PATTERN, 0);
        _verifyGas("verify_keccak_typical", keccak256("qcloak gas digest"), 1);
    }

    function test_Gas_Verify_Invalid() public {
        bytes memory sig = tA.sign(0, bytes32(0));
        sig[100] = sig[100] ^ 0x01;
        verifier.verify(bytes32(0), tA.root, 0, sig);
        vm.snapshotGasLastCall("verify_invalid_all0");
    }

    function test_Gas_WithdrawNative() public {
        bytes memory sig = _withdrawSig(tA, alice, address(0), dest, 1 ether, 3);
        vm.prank(alice);
        vault.withdraw(address(0), dest, 1 ether, 3, sig);
        vm.snapshotGasLastCall("withdraw_native_partial");
    }

    function test_Gas_WithdrawErc20() public {
        bytes memory sig = _withdrawSig(tA, alice, address(usd), dest, 1e18, 4);
        vm.prank(alice);
        vault.withdraw(address(usd), dest, 1e18, 4, sig);
        vm.snapshotGasLastCall("withdraw_erc20_partial");
    }

    function test_Gas_RotateRoot() public {
        bytes32 d = vault.rotateDigest(alice, tA.root, tA2.root);
        bytes memory oldSig = tA.sign(5, d);
        bytes memory newSig = tA2.sign(0, d);
        vm.prank(alice);
        vault.rotateRoot(tA2.root, 5, oldSig, 0, newSig);
        vm.snapshotGasLastCall("rotateRoot");
    }

    function test_Gas_CancelExit() public {
        vm.prank(alice);
        vault.requestExit(dest);
        vm.snapshotGasLastCall("requestExit");
        bytes memory sig = _cancelSig(tA, alice, 1, 6);
        vm.prank(relayer);
        vault.cancelExit(alice, 1, 6, sig);
        vm.snapshotGasLastCall("cancelExit_pending");
    }

    function test_Gas_ExecuteExit_TwoAssets() public {
        vm.prank(alice);
        vault.requestExit(dest);
        vm.warp(block.timestamp + 14 days);
        vm.prank(alice);
        vault.executeExit();
        vm.snapshotGasLastCall("executeExit_native_plus_erc20");
    }

    function test_Gas_Deposits() public {
        _setRoot(bob, tB);
        vm.prank(bob);
        vault.depositNative{value: 1 ether}();
        vm.snapshotGasLastCall("depositNative_first");
        usd.mint(bob, 100);
        vm.prank(bob);
        usd.approve(address(vault), 100);
        vm.prank(bob);
        vault.deposit(address(usd), 100);
        vm.snapshotGasLastCall("deposit_erc20_first");
    }

    function test_Gas_SetRoot() public {
        vm.prank(bob);
        vault.setRoot(tB.root);
        vm.snapshotGasLastCall("setRoot");
    }
}
