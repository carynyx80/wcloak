// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {WotsSigner} from "./WotsSigner.sol";

/// @notice Loads public test-only trees written by test/fixtures/gen_fixtures.py.
abstract contract Fixtures is Test {
    function loadTree(uint256 i) internal view returns (WotsSigner.Tree memory t) {
        string memory json = vm.readFile(string.concat("test/fixtures/tree", vm.toString(i), ".json"));
        t.skSeed = vm.parseJsonBytes32(json, ".skSeed");
        t.pubSeed = vm.parseJsonBytes32(json, ".pubSeed");
        t.merkleRoot = vm.parseJsonBytes32(json, ".merkleRoot");
        t.root = vm.parseJsonBytes32(json, ".root");
        t.nodes = vm.parseJsonBytes(json, ".nodes");
    }
}
