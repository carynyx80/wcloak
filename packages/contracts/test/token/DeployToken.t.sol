// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {DeployToken} from "../../script/DeployToken.s.sol";
import {QcloakToken} from "../../src/token/QcloakToken.sol";
import {NoBurnToken, MockWETH, MockSwapRouter} from "./TokenMocks.sol";

/// @notice Accepts any call (including burn) without doing anything: must not be detected as burnable.
contract PermissiveToken is NoBurnToken {
    constructor(address to) NoBurnToken(to, 1e24) {}

    fallback() external {}
}

/// @dev Env vars are process wide and suites run in parallel, so every scenario runs inside one test, in order.
///      "Unset" is expressed as the zero address, which the script treats as unset.
contract DeployTokenScriptTest is Test {
    string internal constant ZERO = "0x0000000000000000000000000000000000000000";
    string internal constant DIR = "../../deployments/local";

    function test_DeployTokenScript_AllPaths() public {
        address owner = makeAddr("creditsOwner");
        address keeper = makeAddr("keeper");
        address recipient = makeAddr("recipient");
        vm.setEnv("DEPLOYMENTS_DIR", DIR);
        vm.setEnv("GIT_COMMIT", "test");
        vm.setEnv("CREDITS_OWNER", vm.toString(owner));
        vm.setEnv("SWAP_ADAPTER", ZERO);
        vm.setEnv("SWAP_ROUTER", ZERO);
        vm.setEnv("TOKEN_BURN_MODE", "auto");

        // 1. no token, no self launch -> refuses
        vm.setEnv("QCLOAK_TOKEN_ADDRESS", ZERO);
        vm.setEnv("SELF_LAUNCH", "0");
        DeployToken s = new DeployToken();
        vm.expectRevert(bytes("DeployToken: set QCLOAK_TOKEN_ADDRESS or SELF_LAUNCH=1"));
        s.run();

        // 2. self launch, auto -> burn mode 0, tip jar with a freshly deployed UniswapV3Adapter
        MockWETH weth = new MockWETH();
        MockSwapRouter router = new MockSwapRouter();
        vm.setEnv("SELF_LAUNCH", "1");
        vm.setEnv("TOKEN_RECIPIENT", vm.toString(recipient));
        vm.setEnv("TOKEN_SUPPLY", "1000000000000000000000000000");
        vm.setEnv("SWAP_ROUTER", vm.toString(address(router)));
        vm.setEnv("WETH", vm.toString(address(weth)));
        vm.setEnv("POOL_FEE", "10000");
        vm.setEnv("TIPJAR_KEEPER", vm.toString(keeper));
        vm.setEnv("TIPJAR_MAX_ETH", "100000000000000000");
        vm.setEnv("TIPJAR_MIN_INTERVAL", "86400");
        DeployToken.Deployed memory d = new DeployToken().run();
        assertTrue(d.selfLaunched);
        assertEq(d.burnMode, 0);
        assertEq(d.burnModeSource, "auto");
        assertEq(QcloakToken(d.token).balanceOf(recipient), 1e27);
        assertEq(d.credits.owner(), owner);
        assertEq(d.credits.burnMode(), 0);
        assertEq(address(d.tipJar.adapter()), address(d.adapterDeployed));
        assertEq(address(d.adapterDeployed.swapRouter()), address(router));
        assertEq(address(d.adapterDeployed.weth()), address(weth));
        assertEq(d.adapterDeployed.poolFee(), 10000);
        assertEq(d.tipJar.keeper(), keeper);
        assertEq(d.tipJar.maxEthPerBuyback(), 0.1 ether);
        assertEq(d.tipJar.minInterval(), 86400);
        assertEq(d.tipJar.burnMode(), 0);
        assertEq(QcloakToken(d.token).totalSupply(), 1e27); // the probe was reverted

        string memory json = vm.readFile(string.concat(DIR, "/", vm.toString(block.chainid), "-token.json"));
        assertEq(vm.parseJsonAddress(json, ".addresses.token"), d.token);
        assertEq(vm.parseJsonAddress(json, ".addresses.credits"), address(d.credits));
        assertEq(vm.parseJsonAddress(json, ".addresses.tipJar"), address(d.tipJar));
        assertEq(vm.parseJsonAddress(json, ".addresses.swapAdapter"), address(d.adapterDeployed));
        assertEq(vm.parseJsonUint(json, ".burnMode"), 0);
        assertEq(vm.parseJsonString(json, ".burnModeSource"), "auto");
        assertEq(vm.parseJsonUint(json, ".tipJar.poolFee"), 10000);
        assertEq(vm.parseJsonString(json, ".tipJar.adapterKind"), "UniswapV3Adapter");
        assertEq(vm.parseJsonString(json, ".gitCommit"), "test");

        // 3. existing token without burn (Pons style), auto -> dead mode; existing adapter is reused
        NoBurnToken nb = new NoBurnToken(recipient, 1e27);
        vm.setEnv("SELF_LAUNCH", "0");
        vm.setEnv("QCLOAK_TOKEN_ADDRESS", vm.toString(address(nb)));
        vm.setEnv("SWAP_ADAPTER", vm.toString(d.adapter));
        d = new DeployToken().run();
        assertFalse(d.selfLaunched);
        assertEq(d.token, address(nb));
        assertEq(d.burnMode, 1);
        assertEq(address(d.adapterDeployed), address(0));
        assertEq(d.tipJar.burnMode(), 1);
        json = vm.readFile(string.concat(DIR, "/", vm.toString(block.chainid), "-token.json"));
        assertEq(vm.parseJsonString(json, ".tipJar.adapterKind"), "external");

        // 4. explicit 0 against a token without burn -> refused
        vm.setEnv("TOKEN_BURN_MODE", "0");
        s = new DeployToken();
        vm.expectRevert(bytes("DeployToken: TOKEN_BURN_MODE=0 but the token has no working burn()"));
        s.run();

        // 5. permissive fallback token: burn(0) "succeeds" but emits nothing -> auto picks dead mode
        PermissiveToken pt = new PermissiveToken(recipient);
        s = new DeployToken();
        assertFalse(s.probeBurn(address(pt)));
        assertFalse(s.probeBurn(address(nb)));
        assertTrue(s.probeBurn(address(new QcloakToken(recipient, 1))));
        vm.setEnv("TOKEN_BURN_MODE", "auto");
        vm.setEnv("QCLOAK_TOKEN_ADDRESS", vm.toString(address(pt)));
        vm.setEnv("SWAP_ADAPTER", ZERO);
        vm.setEnv("SWAP_ROUTER", ZERO);
        d = new DeployToken().run();
        assertEq(d.burnMode, 1);
        assertEq(address(d.tipJar), address(0)); // tip jar skipped
        json = vm.readFile(string.concat(DIR, "/", vm.toString(block.chainid), "-token.json"));
        assertEq(vm.parseJsonAddress(json, ".addresses.tipJar"), address(0));
        assertFalse(vm.keyExistsJson(json, ".tipJar")); // no stale keys from the previous run

        // 6. explicit 1 on a burnable token is allowed; bad value refused; token with no code refused
        QcloakToken burnable = new QcloakToken(recipient, 1);
        vm.setEnv("QCLOAK_TOKEN_ADDRESS", vm.toString(address(burnable)));
        vm.setEnv("TOKEN_BURN_MODE", "1");
        d = new DeployToken().run();
        assertEq(d.burnMode, 1);
        assertEq(d.burnModeSource, "env");
        vm.setEnv("TOKEN_BURN_MODE", "0");
        d = new DeployToken().run();
        assertEq(d.burnMode, 0);
        vm.setEnv("TOKEN_BURN_MODE", "2");
        s = new DeployToken();
        vm.expectRevert(bytes("DeployToken: TOKEN_BURN_MODE must be 0, 1 or auto"));
        s.run();
        vm.setEnv("TOKEN_BURN_MODE", "auto");
        vm.setEnv("QCLOAK_TOKEN_ADDRESS", vm.toString(makeAddr("eoa")));
        s = new DeployToken();
        vm.expectRevert(bytes("DeployToken: token has no code"));
        s.run();
    }
}
