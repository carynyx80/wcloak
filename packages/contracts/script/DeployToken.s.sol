// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script} from "forge-std/Script.sol";
import {Vm} from "forge-std/Vm.sol";
import {QcloakToken} from "../src/token/QcloakToken.sol";
import {QcloakCredits} from "../src/token/QcloakCredits.sol";
import {QcloakTipJar} from "../src/token/QcloakTipJar.sol";
import {UniswapV3Adapter} from "../src/token/adapters/UniswapV3Adapter.sol";
import {IBurnableToken} from "../src/token/IBurnableToken.sol";

/// @notice Deploys the $QCLOAK utility contracts (docs/token/spec.md). The vault is not touched.
///         Writes deployments/<chainId>-token.json.
/// @dev Env:
///      Token:   QCLOAK_TOKEN_ADDRESS (e.g. the Pons launched token). If unset and SELF_LAUNCH=1, deploys
///               QcloakToken(TOKEN_RECIPIENT, TOKEN_SUPPLY) (not used on the Pons path).
///      Credits: CREDITS_OWNER (required). TOKEN_BURN_MODE = 0 (burn()) | 1 (dead address) | auto (default).
///               auto probes the token in a reverted simulation: burnMode 0 only if `burn(0)` succeeds AND the token
///               emits Transfer(caller, 0x0, 0); otherwise 1. An explicit 0 is refused if the probe fails.
///      Tip jar: SWAP_ADAPTER (existing ISwapAdapter), or SWAP_ROUTER + WETH + POOL_FEE to deploy a
///               UniswapV3Adapter; then TIPJAR_KEEPER, TIPJAR_MAX_ETH (wei), TIPJAR_MIN_INTERVAL (seconds).
///               Skipped entirely when neither SWAP_ADAPTER nor SWAP_ROUTER is set.
///      Other:   DEPLOYMENTS_DIR (default ../../deployments), GIT_COMMIT (else `git rev-parse HEAD` via ffi).
///      Usage:   forge script script/DeployToken.s.sol --rpc-url <rpc> --account <keystore> --broadcast
contract DeployToken is Script {
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    /// @dev an address with no code and no balance, used only as msg.sender of the simulated burn(0)
    address internal constant PROBE_CALLER = address(uint160(uint256(keccak256("qcloak.deploy-token.burn-probe"))));
    bytes32 internal constant TRANSFER_TOPIC = keccak256("Transfer(address,address,uint256)");

    struct Deployed {
        address token;
        bool selfLaunched;
        uint8 burnMode;
        string burnModeSource;
        QcloakCredits credits;
        UniswapV3Adapter adapterDeployed; // zero unless deployed here
        address adapter;
        QcloakTipJar tipJar; // zero if skipped
    }

    function run() external returns (Deployed memory d) {
        uint256 startBlock = block.number;
        address creditsOwner = vm.envAddress("CREDITS_OWNER");
        require(creditsOwner != address(0), "DeployToken: zero CREDITS_OWNER");

        // ---- token
        d.token = vm.envOr("QCLOAK_TOKEN_ADDRESS", address(0));
        if (d.token == address(0)) {
            require(vm.envOr("SELF_LAUNCH", uint256(0)) == 1, "DeployToken: set QCLOAK_TOKEN_ADDRESS or SELF_LAUNCH=1");
            address recipient = vm.envAddress("TOKEN_RECIPIENT");
            uint256 supply = vm.envUint("TOKEN_SUPPLY");
            require(recipient != address(0) && supply != 0, "DeployToken: TOKEN_RECIPIENT/TOKEN_SUPPLY");
            vm.startBroadcast();
            d.token = address(new QcloakToken(recipient, supply));
            vm.stopBroadcast();
            d.selfLaunched = true;
        }
        require(d.token.code.length != 0, "DeployToken: token has no code");

        // ---- burn mode
        (d.burnMode, d.burnModeSource) = _burnMode(d.token);

        // ---- credits
        vm.startBroadcast();
        d.credits = new QcloakCredits(d.token, creditsOwner, d.burnMode);
        vm.stopBroadcast();
        require(address(d.credits.token()) == d.token, "DeployToken: credits token");
        require(d.credits.owner() == creditsOwner, "DeployToken: credits owner");
        require(d.credits.burnMode() == d.burnMode, "DeployToken: credits burnMode");

        // ---- tip jar (optional)
        d.adapter = vm.envOr("SWAP_ADAPTER", address(0));
        address swapRouter = vm.envOr("SWAP_ROUTER", address(0));
        if (d.adapter != address(0) || swapRouter != address(0)) {
            address keeper = vm.envAddress("TIPJAR_KEEPER");
            uint256 maxEth = vm.envUint("TIPJAR_MAX_ETH");
            uint64 minInterval = uint64(vm.envUint("TIPJAR_MIN_INTERVAL"));
            vm.startBroadcast();
            if (d.adapter == address(0)) {
                address weth = vm.envAddress("WETH");
                uint24 fee = uint24(vm.envUint("POOL_FEE"));
                require(weth.code.length != 0 && swapRouter.code.length != 0, "DeployToken: WETH/SWAP_ROUTER no code");
                d.adapterDeployed = new UniswapV3Adapter(weth, swapRouter, fee);
                d.adapter = address(d.adapterDeployed);
            }
            d.tipJar = new QcloakTipJar(d.token, d.adapter, keeper, maxEth, minInterval, d.burnMode);
            vm.stopBroadcast();
            require(d.adapter.code.length != 0, "DeployToken: adapter has no code");
            require(d.tipJar.keeper() == keeper && address(d.tipJar.adapter()) == d.adapter, "DeployToken: tip jar");
        }

        _write(d, creditsOwner, startBlock);
    }

    /// @dev TOKEN_BURN_MODE: "0" | "1" | "auto" (default).
    function _burnMode(address token) internal returns (uint8 mode, string memory source) {
        string memory env = vm.envOr("TOKEN_BURN_MODE", string("auto"));
        bool burnable = probeBurn(token);
        if (_eq(env, "auto") || bytes(env).length == 0) return (burnable ? 0 : 1, "auto");
        if (_eq(env, "0")) {
            require(burnable, "DeployToken: TOKEN_BURN_MODE=0 but the token has no working burn()");
            return (0, "env");
        }
        require(_eq(env, "1"), "DeployToken: TOKEN_BURN_MODE must be 0, 1 or auto");
        return (1, "env");
    }

    /// @notice True iff `burn(0)` succeeds and the token emits Transfer(caller, 0x0, 0). Runs in a state snapshot that
    ///         is reverted afterwards and is never broadcast. A permissive fallback (no Transfer) reads as no burn.
    function probeBurn(address token) public returns (bool ok) {
        uint256 snap = vm.snapshotState();
        address caller = PROBE_CALLER;
        vm.recordLogs();
        vm.prank(caller);
        (bool success,) = token.call(abi.encodeCall(IBurnableToken.burn, (0)));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        if (success) {
            for (uint256 i = 0; i < logs.length; ++i) {
                Vm.Log memory l = logs[i];
                if (
                    l.emitter == token && l.topics.length == 3 && l.topics[0] == TRANSFER_TOPIC
                        && l.topics[1] == bytes32(uint256(uint160(caller))) && l.topics[2] == bytes32(0)
                ) ok = true;
            }
        }
        vm.revertToState(snap);
    }

    function _write(Deployed memory d, address creditsOwner, uint256 startBlock) internal {
        // serialization objects are process wide: reset them so a second run never inherits stale keys
        string memory addrs = "tokenAddresses";
        vm.serializeJson(addrs, "{}");
        vm.serializeAddress(addrs, "token", d.token);
        vm.serializeAddress(addrs, "credits", address(d.credits));
        vm.serializeAddress(addrs, "swapAdapter", d.adapter);
        string memory addrJson = vm.serializeAddress(addrs, "tipJar", address(d.tipJar));

        string memory root = "tokenDeployment";
        vm.serializeJson(root, "{}");
        if (address(d.tipJar) != address(0)) {
            string memory tj = "tipJarParams";
            vm.serializeJson(tj, "{}");
            vm.serializeAddress(tj, "keeper", d.tipJar.keeper());
            vm.serializeUint(tj, "maxEthPerBuyback", d.tipJar.maxEthPerBuyback());
            vm.serializeUint(tj, "minInterval", d.tipJar.minInterval());
            vm.serializeBool(tj, "adapterDeployedHere", address(d.adapterDeployed) != address(0));
            string memory tjJson;
            if (address(d.adapterDeployed) != address(0)) {
                vm.serializeString(tj, "adapterKind", "UniswapV3Adapter");
                vm.serializeAddress(tj, "swapRouter", address(d.adapterDeployed.swapRouter()));
                vm.serializeAddress(tj, "weth", address(d.adapterDeployed.weth()));
                tjJson = vm.serializeUint(tj, "poolFee", d.adapterDeployed.poolFee());
            } else {
                tjJson = vm.serializeString(tj, "adapterKind", "external");
            }
            vm.serializeString(root, "tipJar", tjJson);
        }
        vm.serializeUint(root, "chainId", block.chainid);
        vm.serializeAddress(root, "deployer", msg.sender);
        vm.serializeUint(root, "blockNumber", startBlock);
        vm.serializeString(root, "gitCommit", _gitCommit());
        vm.serializeBool(root, "selfLaunched", d.selfLaunched);
        vm.serializeUint(root, "burnMode", d.burnMode);
        vm.serializeString(root, "burnModeSource", d.burnModeSource);
        vm.serializeAddress(root, "creditsOwner", creditsOwner);
        string memory json = vm.serializeString(root, "addresses", addrJson);

        string memory dir = vm.envOr("DEPLOYMENTS_DIR", string("../../deployments"));
        vm.writeJson(json, string.concat(dir, "/", vm.toString(block.chainid), "-token.json"));
    }

    function _eq(string memory a, string memory b) internal pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    function _gitCommit() internal returns (string memory c) {
        c = vm.envOr("GIT_COMMIT", string(""));
        if (bytes(c).length != 0) return c;
        string[] memory cmd = new string[](3);
        cmd[0] = "git";
        cmd[1] = "rev-parse";
        cmd[2] = "HEAD";
        try vm.ffi(cmd) returns (bytes memory out) {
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
