// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, stdStorage, StdStorage} from "forge-std/Test.sol";
import {QcloakVault} from "../src/QcloakVault.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";
import {IWotsVerifier} from "../src/interfaces/IWotsVerifier.sol";

/// @notice kat/digests.json (computed in Python with eth_abi) must equal the vault's digest view functions.
///         The vault's runtime code is placed at each KAT vault address with vm.etch and the chain id is set with
///         vm.chainId, so address(this) and block.chainid inside the vault match the KAT inputs.
contract DigestsKatTest is Test {
    using stdStorage for StdStorage;

    string internal json;
    bytes internal runtime;

    function setUp() public {
        json = vm.readFile("../../kat/digests.json");
        QcloakVault template = new QcloakVault(IWotsVerifier(address(new WotsVerifier())), address(this));
        runtime = address(template).code;
    }

    function _vaultAt(address a, uint256 chainId) internal returns (QcloakVault v) {
        vm.etch(a, runtime);
        vm.chainId(chainId);
        v = QcloakVault(payable(a));
    }

    function _setRootOf(QcloakVault v, address account, bytes32 root) internal {
        stdstore.target(address(v)).sig(v.rootOf.selector).with_key(account).checked_write(root);
        assertEq(v.rootOf(account), root);
    }

    function test_Tags() public view {
        assertEq(vm.parseJsonBytes32(json, ".tags.WITHDRAW_TAG"), keccak256("qcloak/v1/withdraw"));
        assertEq(vm.parseJsonBytes32(json, ".tags.ROTATE_TAG"), keccak256("qcloak/v1/rotate"));
        assertEq(vm.parseJsonBytes32(json, ".tags.CANCEL_TAG"), keccak256("qcloak/v1/cancel"));
    }

    function test_WithdrawDigests() public {
        uint256 n = _len(".withdraw");
        assertGt(n, 0);
        for (uint256 i = 0; i < n; ++i) {
            string memory k = string.concat(".withdraw[", vm.toString(i), "]");
            QcloakVault v = _vaultAt(
                vm.parseJsonAddress(json, string.concat(k, ".vault")),
                vm.parseJsonUint(json, string.concat(k, ".chainId"))
            );
            address account = vm.parseJsonAddress(json, string.concat(k, ".account"));
            _setRootOf(v, account, vm.parseJsonBytes32(json, string.concat(k, ".root")));
            bytes32 got = v.withdrawDigest(
                account,
                vm.parseJsonAddress(json, string.concat(k, ".token")),
                vm.parseJsonAddress(json, string.concat(k, ".to")),
                vm.parseJsonUint(json, string.concat(k, ".amount")),
                uint32(vm.parseJsonUint(json, string.concat(k, ".leaf")))
            );
            assertEq(got, vm.parseJsonBytes32(json, string.concat(k, ".digest")), k);
        }
    }

    function test_RotateDigests() public {
        uint256 n = _len(".rotate");
        assertGt(n, 0);
        for (uint256 i = 0; i < n; ++i) {
            string memory k = string.concat(".rotate[", vm.toString(i), "]");
            QcloakVault v = _vaultAt(
                vm.parseJsonAddress(json, string.concat(k, ".vault")),
                vm.parseJsonUint(json, string.concat(k, ".chainId"))
            );
            bytes32 got = v.rotateDigest(
                vm.parseJsonAddress(json, string.concat(k, ".account")),
                vm.parseJsonBytes32(json, string.concat(k, ".oldRoot")),
                vm.parseJsonBytes32(json, string.concat(k, ".newRoot"))
            );
            assertEq(got, vm.parseJsonBytes32(json, string.concat(k, ".digest")), k);
        }
    }

    function test_CancelDigests() public {
        uint256 n = _len(".cancel");
        assertGt(n, 0);
        for (uint256 i = 0; i < n; ++i) {
            string memory k = string.concat(".cancel[", vm.toString(i), "]");
            QcloakVault v = _vaultAt(
                vm.parseJsonAddress(json, string.concat(k, ".vault")),
                vm.parseJsonUint(json, string.concat(k, ".chainId"))
            );
            address account = vm.parseJsonAddress(json, string.concat(k, ".account"));
            _setRootOf(v, account, vm.parseJsonBytes32(json, string.concat(k, ".root")));
            uint256 nonce = vm.parseJsonUint(json, string.concat(k, ".exitNonce"));
            assertLe(nonce, type(uint64).max);
            bytes32 got = v.cancelDigest(account, uint64(nonce));
            assertEq(got, vm.parseJsonBytes32(json, string.concat(k, ".digest")), k);
        }
    }

    function _len(string memory key) internal view returns (uint256 n) {
        while (vm.keyExistsJson(json, string.concat(key, "[", vm.toString(n), "]"))) {
            ++n;
        }
    }
}
