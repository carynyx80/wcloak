// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script} from "forge-std/Script.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";
import {EcdsaVerifier} from "../src/EcdsaVerifier.sol";
import {QcloakVerifierRouter} from "../src/QcloakVerifierRouter.sol";
import {QcloakVault} from "../src/QcloakVault.sol";
import {QcloakKeys} from "../src/QcloakKeys.sol";
import {IWotsVerifier} from "../src/interfaces/IWotsVerifier.sol";

/// @notice Spec 7.6: WotsVerifier -> EcdsaVerifier -> Router (admin = ROUTER_ADMIN, schemes 1 and 2) ->
///         QcloakVault(verifier, owner = VAULT_OWNER) -> QcloakKeys. Writes deployments/<chainId>.json.
/// @dev Usage (deployer from a keystore or hardware wallet, never a plaintext key):
///        ROUTER_ADMIN=0x.. VAULT_OWNER=0x.. forge script script/Deploy.s.sol --rpc-url $RH_RPC_TESTNET \
///          --account <keystore> --broadcast [--verify --verifier blockscout --verifier-url <explorer>/api/]
///      then `node script/finalize-deployment.mjs <chainId>` adds the deploy tx hashes and blocks from the broadcast log.
///      Optional env: GIT_COMMIT (else `git rev-parse HEAD` via ffi), DEPLOYMENTS_DIR (default ../../deployments).
contract Deploy is Script {
    struct Deployed {
        WotsVerifier wots;
        EcdsaVerifier ecdsa;
        QcloakVerifierRouter router;
        QcloakVault vault;
        QcloakKeys keys;
    }

    function run() external returns (Deployed memory d) {
        address routerAdmin = vm.envAddress("ROUTER_ADMIN");
        address vaultOwner = vm.envAddress("VAULT_OWNER");
        require(routerAdmin != address(0) && vaultOwner != address(0), "Deploy: zero admin/owner");

        uint256 startBlock = block.number;
        vm.startBroadcast();
        d.wots = new WotsVerifier();
        d.ecdsa = new EcdsaVerifier();
        uint8[] memory schemes = new uint8[](2);
        address[] memory impls = new address[](2);
        schemes[0] = 1;
        impls[0] = address(d.ecdsa);
        schemes[1] = 2;
        impls[1] = address(d.wots);
        d.router = new QcloakVerifierRouter(routerAdmin, schemes, impls);
        d.vault = new QcloakVault(IWotsVerifier(address(d.wots)), vaultOwner);
        d.keys = new QcloakKeys();
        vm.stopBroadcast();

        _check(d, routerAdmin, vaultOwner);
        _write(d, routerAdmin, vaultOwner, startBlock);
    }

    function _check(Deployed memory d, address routerAdmin, address vaultOwner) internal view {
        require(address(d.vault.verifier()) == address(d.wots), "Deploy: vault verifier");
        require(d.vault.owner() == vaultOwner, "Deploy: vault owner");
        require(d.router.admin() == routerAdmin, "Deploy: router admin");
        require(d.router.verifiers(1) == address(d.ecdsa), "Deploy: scheme 1");
        require(d.router.verifiers(2) == address(d.wots), "Deploy: scheme 2");
        require(d.wots.SIG_BYTES() == 2500 && d.wots.LEAVES() == 1024, "Deploy: wots params");
    }

    function _write(Deployed memory d, address routerAdmin, address vaultOwner, uint256 startBlock) internal {
        string memory addrs = "addresses";
        vm.serializeAddress(addrs, "WotsVerifier", address(d.wots));
        vm.serializeAddress(addrs, "EcdsaVerifier", address(d.ecdsa));
        vm.serializeAddress(addrs, "QcloakVerifierRouter", address(d.router));
        vm.serializeAddress(addrs, "QcloakVault", address(d.vault));
        string memory addrJson = vm.serializeAddress(addrs, "QcloakKeys", address(d.keys));

        string memory compiler = "compiler";
        string memory meta = vm.parseJsonString(vm.readFile("out/QcloakVault.sol/QcloakVault.json"), ".rawMetadata");
        vm.serializeString(compiler, "solc", vm.parseJsonString(meta, ".compiler.version"));
        vm.serializeBool(compiler, "optimizer", vm.parseJsonBool(meta, ".settings.optimizer.enabled"));
        vm.serializeUint(compiler, "optimizerRuns", vm.parseJsonUint(meta, ".settings.optimizer.runs"));
        vm.serializeBool(compiler, "viaIR", vm.keyExistsJson(meta, ".settings.viaIR"));
        string memory compilerJson =
            vm.serializeString(compiler, "evmVersion", vm.parseJsonString(meta, ".settings.evmVersion"));

        string memory root = "deployment";
        vm.serializeUint(root, "chainId", block.chainid);
        vm.serializeAddress(root, "deployer", msg.sender);
        vm.serializeAddress(root, "routerAdmin", routerAdmin);
        vm.serializeAddress(root, "vaultOwner", vaultOwner);
        vm.serializeUint(root, "blockNumber", startBlock);
        vm.serializeString(root, "gitCommit", _gitCommit());
        vm.serializeString(root, "addresses", addrJson);
        string memory json = vm.serializeString(root, "compiler", compilerJson);

        string memory dir = vm.envOr("DEPLOYMENTS_DIR", string("../../deployments"));
        string memory path = string.concat(dir, "/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);
    }

    function _gitCommit() internal returns (string memory c) {
        c = vm.envOr("GIT_COMMIT", string(""));
        if (bytes(c).length != 0) return c;
        string[] memory cmd = new string[](3);
        cmd[0] = "git";
        cmd[1] = "rev-parse";
        cmd[2] = "HEAD";
        try vm.ffi(cmd) returns (bytes memory out) {
            // `git rev-parse` prints 40 hex chars; vm.ffi hex-decodes them into 20 bytes
            c = out.length == 20 ? _hex(out) : string(out);
        } catch {
            c = "unknown";
        }
    }

    function _hex(bytes memory b) internal pure returns (string memory) {
        bytes memory s = new bytes(b.length * 2);
        bytes16 digits = "0123456789abcdef";
        for (uint256 i = 0; i < b.length; ++i) {
            s[2 * i] = digits[uint8(b[i]) >> 4];
            s[2 * i + 1] = digits[uint8(b[i]) & 0x0f];
        }
        return string(s);
    }
}
