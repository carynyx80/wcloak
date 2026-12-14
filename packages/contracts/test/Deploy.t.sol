// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";

contract DeployScriptTest is Test {
    function test_DeployScript() public {
        address admin = makeAddr("routerAdmin");
        address owner = makeAddr("vaultOwner");
        vm.setEnv("ROUTER_ADMIN", vm.toString(admin));
        vm.setEnv("VAULT_OWNER", vm.toString(owner));
        vm.setEnv("DEPLOYMENTS_DIR", "../../deployments/local");
        vm.setEnv("GIT_COMMIT", "test");
        Deploy script = new Deploy();
        Deploy.Deployed memory d = script.run();
        assertEq(address(d.vault.verifier()), address(d.wots));
        assertEq(d.vault.owner(), owner);
        assertEq(d.router.admin(), admin);
        assertEq(d.router.verifiers(1), address(d.ecdsa));
        assertEq(d.router.verifiers(2), address(d.wots));

        string memory json = vm.readFile(string.concat("../../deployments/local/", vm.toString(block.chainid), ".json"));
        assertEq(vm.parseJsonAddress(json, ".addresses.QcloakVault"), address(d.vault));
        assertEq(vm.parseJsonAddress(json, ".addresses.WotsVerifier"), address(d.wots));
        assertEq(vm.parseJsonAddress(json, ".vaultOwner"), owner);
        assertEq(vm.parseJsonString(json, ".compiler.evmVersion"), "shanghai");
        assertEq(vm.parseJsonUint(json, ".compiler.optimizerRuns"), 10000);
        assertEq(vm.parseJsonString(json, ".gitCommit"), "test");
    }
}
