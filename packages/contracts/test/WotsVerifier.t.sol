// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";
import {IKeyedVerifier} from "../src/interfaces/IKeyedVerifier.sol";
import {WotsSigner} from "./utils/WotsSigner.sol";
import {Fixtures} from "./utils/Fixtures.sol";

/// @notice Test-only harness exposing the verifier's internal root recomputation.
contract WotsVerifierHarness is WotsVerifier {
    function computeRoot(bytes32 digest, uint32 leaf, bytes calldata sig) external pure returns (bytes32) {
        require(sig.length == 2500 && leaf < 1024, "harness: bad input");
        uint256 off;
        assembly {
            off := sig.offset
        }
        return _computeRoot(digest, leaf, off);
    }
}

contract WotsVerifierTest is Fixtures {
    using WotsSigner for WotsSigner.Tree;

    WotsVerifierHarness internal v;
    WotsSigner.Tree internal tree0;

    // proof vector 1, a known-valid signature used as the base for bit-flip fuzzing
    bytes32 internal pvDigest;
    bytes32 internal pvRoot;
    uint32 internal pvLeaf;
    bytes internal pvSig;

    function setUp() public {
        v = new WotsVerifierHarness();
        tree0 = loadTree(0);
        string memory pv = vm.readFile("../../kat/proof-vectors.json");
        pvDigest = vm.parseJsonBytes32(pv, ".vectors[0].digest");
        pvRoot = vm.parseJsonBytes32(pv, ".vectors[0].root");
        pvLeaf = uint32(vm.parseJsonUint(pv, ".vectors[0].leaf"));
        pvSig = vm.parseJsonBytes(pv, ".vectors[0].sig");
        assertTrue(vm.parseJsonBool(pv, ".vectors[0].expected"));
    }

    // ------------------------------------------------------------------ constants

    function test_Constants() public view {
        assertEq(v.SIG_BYTES(), 2500);
        assertEq(v.LEAVES(), 1024);
    }

    // ------------------------------------------------------------------ section 5.5 sanity vectors

    function test_SanityDigits_Spec() public pure {
        uint8[67] memory d = WotsSigner.digits(bytes32(0));
        for (uint256 i = 0; i < 64; ++i) {
            assertEq(d[i], 0);
        }
        assertEq(d[64], 3);
        assertEq(d[65], 12);
        assertEq(d[66], 0);

        d = WotsSigner.digits(bytes32(type(uint256).max));
        for (uint256 i = 0; i < 64; ++i) {
            assertEq(d[i], 15);
        }
        assertEq(d[64], 0);
        assertEq(d[65], 0);
        assertEq(d[66], 0);

        d = WotsSigner.digits(0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef);
        for (uint256 i = 0; i < 64; ++i) {
            assertEq(d[i], i % 16);
        }
        assertEq(d[64], 1);
        assertEq(d[65], 14);
        assertEq(d[66], 0);
    }

    function test_Kat_KeccakEmptyAndSanity() public view {
        string memory json = vm.readFile("../../kat/wots.json");
        assertEq(vm.parseJsonBytes32(json, ".keccakEmpty"), keccak256(""));
        assertEq(vm.parseJsonUint(json, ".params.sigBytes"), 2500);
        assertEq(vm.parseJsonUint(json, ".params.leaves"), 1024);
        for (uint256 i = 0; i < 3; ++i) {
            string memory k = string.concat(".sanity[", vm.toString(i), "]");
            bytes32 m = vm.parseJsonBytes32(json, string.concat(k, ".digest"));
            uint256[] memory want = vm.parseJsonUintArray(json, string.concat(k, ".digits"));
            uint8[67] memory got = WotsSigner.digits(m);
            assertEq(want.length, 67);
            for (uint256 j = 0; j < 67; ++j) {
                assertEq(got[j], want[j]);
            }
        }
    }

    // ------------------------------------------------------------------ kat/wots.json (all 288 signatures)

    function test_Kat_AllSignatures() public view {
        string memory json = vm.readFile("../../kat/wots.json");
        uint256 nCases = 12;
        uint256 checked;
        for (uint256 ci = 0; ci < nCases; ++ci) {
            string memory ck = string.concat(".cases[", vm.toString(ci), "]");
            bytes32 root = vm.parseJsonBytes32(json, string.concat(ck, ".root"));
            bytes32 skSeed = vm.parseJsonBytes32(json, string.concat(ck, ".skSeed"));
            bytes32 pubSeed = vm.parseJsonBytes32(json, string.concat(ck, ".pubSeed"));
            bytes32 merkleRoot = vm.parseJsonBytes32(json, string.concat(ck, ".merkleRoot"));
            assertEq(keccak256(abi.encodePacked(pubSeed, WotsSigner.adrs(3, 0, 0, 0, 0, 0), merkleRoot)), root);
            for (uint256 li = 0; li < 6; ++li) {
                checked += _checkLeaf(json, string.concat(ck, ".leaves[", vm.toString(li), "]"), root, skSeed, pubSeed);
            }
        }
        assertEq(checked, 288);
    }

    struct KatLeaf {
        bytes32 root;
        bytes32 skSeed;
        bytes32 pubSeed;
        uint32 leaf;
        bytes32[10] auth;
    }

    function _checkLeaf(string memory json, string memory lk, bytes32 root, bytes32 skSeed, bytes32 pubSeed)
        internal
        view
        returns (uint256 n)
    {
        KatLeaf memory k;
        k.root = root;
        k.skSeed = skSeed;
        k.pubSeed = pubSeed;
        k.leaf = uint32(vm.parseJsonUint(json, string.concat(lk, ".leaf")));
        bytes32[] memory authArr = vm.parseJsonBytes32Array(json, string.concat(lk, ".authPath"));
        for (uint256 h = 0; h < 10; ++h) {
            k.auth[h] = authArr[h];
        }
        for (uint256 si = 0; si < 4; ++si) {
            string memory sk = string.concat(lk, ".sigs[", vm.toString(si), "]");
            _checkKat(
                k,
                vm.parseJsonBytes32(json, string.concat(sk, ".digest")),
                vm.parseJsonBytes(json, string.concat(sk, ".sig")),
                vm.parseJsonUintArray(json, string.concat(sk, ".digits"))
            );
            ++n;
        }
    }

    function _checkKat(KatLeaf memory k, bytes32 digest, bytes memory sig, uint256[] memory wantDigits) internal view {
        bytes32 root = k.root;
        uint32 leaf = k.leaf;
        // valid vector verifies
        assertTrue(v.verify(digest, root, leaf, sig), "kat sig must verify");
        assertTrue(v.verify(digest, abi.encode(root, leaf), sig), "keyed verify");
        // intermediate values
        assertEq(v.computeRoot(digest, leaf, sig), root, "root");
        uint8[67] memory d = WotsSigner.digits(digest);
        for (uint256 j = 0; j < 67; ++j) {
            assertEq(d[j], wantDigits[j], "digits");
        }
        // the Solidity test signer reproduces the reference signature byte for byte
        assertEq(
            keccak256(WotsSigner.signWithAuth(k.skSeed, k.pubSeed, k.auth, leaf, digest)), keccak256(sig), "signer"
        );
        // corrupted copies fail: a bit in a pseudo-random position, wrong root, wrong digest, wrong leaf
        uint256 pos = uint256(keccak256(abi.encode(root, leaf, digest))) % (2500 * 8);
        bytes memory bad = bytes.concat(sig);
        bad[pos / 8] = bad[pos / 8] ^ bytes1(uint8(1) << uint8(pos % 8));
        assertFalse(v.verify(digest, root, leaf, bad), "flipped bit");
        assertFalse(v.verify(digest, root ^ bytes32(uint256(1)), leaf, sig), "wrong root");
        assertFalse(v.verify(digest ^ bytes32(uint256(1) << 255), root, leaf, sig), "wrong digest");
        assertFalse(v.verify(digest, root, leaf ^ 1, sig), "wrong leaf");
    }

    // ------------------------------------------------------------------ kat/proof-vectors.json (28 rows)

    function test_Kat_ProofVectors() public view {
        string memory json = vm.readFile("../../kat/proof-vectors.json");
        uint256 matches;
        uint256 valid;
        for (uint256 i = 0; i < 28; ++i) {
            string memory k = string.concat(".vectors[", vm.toString(i), "]");
            assertEq(vm.parseJsonUint(json, string.concat(k, ".no")), i + 1);
            bool expected = vm.parseJsonBool(json, string.concat(k, ".expected"));
            bytes32 digest = vm.parseJsonBytes32(json, string.concat(k, ".digest"));
            bytes32 root = vm.parseJsonBytes32(json, string.concat(k, ".root"));
            uint32 leaf = uint32(vm.parseJsonUint(json, string.concat(k, ".leaf")));
            bytes memory sig = vm.parseJsonBytes(json, string.concat(k, ".sig"));
            bool got = v.verify(digest, root, leaf, sig);
            assertEq(got, expected, string.concat("vector ", vm.toString(i + 1)));
            assertEq(v.verify(digest, abi.encode(root, leaf), sig), expected, "keyed");
            if (got == expected) ++matches;
            if (expected) ++valid;
        }
        assertEq(matches, 28);
        assertEq(valid, 14);
    }

    // ------------------------------------------------------------------ malformed input never reverts

    function test_RejectsWrongLengths() public view {
        assertFalse(v.verify(pvDigest, pvRoot, pvLeaf, ""));
        assertFalse(v.verify(pvDigest, pvRoot, pvLeaf, _slice(pvSig, 2499)));
        assertFalse(v.verify(pvDigest, pvRoot, pvLeaf, bytes.concat(pvSig, hex"00")));
        assertTrue(v.verify(pvDigest, pvRoot, pvLeaf, pvSig));
    }

    function test_RejectsLeafOutOfRange() public view {
        bytes memory sig = bytes.concat(pvSig);
        // header 1024 and leaf 1024 agree but are out of range
        sig[2] = 0x04;
        sig[3] = 0x00;
        sig[0] = 0;
        sig[1] = 0;
        assertFalse(v.verify(pvDigest, pvRoot, 1024, sig));
        assertFalse(v.verify(pvDigest, pvRoot, type(uint32).max, pvSig));
    }

    function test_RejectsHeaderMismatch() public view {
        bytes memory sig = bytes.concat(pvSig);
        sig[0] = 0x01; // header high byte set: header != leaf
        assertFalse(v.verify(pvDigest, pvRoot, pvLeaf, sig));
    }

    function test_KeyedRejectsMalformedKey() public view {
        assertTrue(v.verify(pvDigest, abi.encode(pvRoot, pvLeaf), pvSig));
        assertFalse(v.verify(pvDigest, abi.encodePacked(pvRoot), pvSig));
        assertFalse(v.verify(pvDigest, bytes.concat(abi.encode(pvRoot, pvLeaf), hex"00"), pvSig));
        assertFalse(v.verify(pvDigest, abi.encode(pvRoot, uint256(1024)), pvSig));
        assertFalse(v.verify(pvDigest, abi.encode(pvRoot, uint256(pvLeaf) | (1 << 32)), pvSig));
        assertFalse(v.verify(pvDigest, "", pvSig));
    }

    // ------------------------------------------------------------------ fuzz

    /// Any single bit flip anywhere in a valid signature makes it invalid.
    function testFuzz_BitFlipRejected(uint256 bitPos) public view {
        bitPos = bound(bitPos, 0, 2500 * 8 - 1);
        bytes memory sig = bytes.concat(pvSig);
        sig[bitPos / 8] = sig[bitPos / 8] ^ bytes1(uint8(1) << uint8(bitPos % 8));
        assertFalse(v.verify(pvDigest, pvRoot, pvLeaf, sig));
    }

    /// Any length other than 2500 returns false and never reverts.
    function testFuzz_WrongLengthRejected(uint256 len, bytes32 fill) public view {
        len = bound(len, 0, 5000);
        vm.assume(len != 2500);
        bytes memory sig = new bytes(len);
        for (uint256 i = 0; i < len; i += 32) {
            uint256 word = uint256(keccak256(abi.encode(fill, i)));
            for (uint256 j = 0; j < 32 && i + j < len; ++j) {
                sig[i + j] = bytes1(uint8(word >> (8 * j)));
            }
        }
        if (len >= 4) {
            sig[0] = 0;
            sig[1] = 0;
            sig[2] = 0;
            sig[3] = bytes1(uint8(pvLeaf));
        }
        assertFalse(v.verify(pvDigest, pvRoot, pvLeaf, sig));
    }

    /// Leaf >= 1024 returns false even when the header agrees with it.
    function testFuzz_LeafOutOfRangeRejected(uint32 leaf) public view {
        leaf = uint32(bound(leaf, 1024, type(uint32).max));
        bytes memory sig = bytes.concat(pvSig);
        sig[0] = bytes1(uint8(leaf >> 24));
        sig[1] = bytes1(uint8(leaf >> 16));
        sig[2] = bytes1(uint8(leaf >> 8));
        sig[3] = bytes1(uint8(leaf));
        assertFalse(v.verify(pvDigest, pvRoot, leaf, sig));
        assertFalse(v.verify(pvDigest, abi.encode(pvRoot, uint256(leaf)), sig));
    }

    /// Random digests signed at random leaves verify; any other digest does not.
    function testFuzz_RandomDigestSignedVerifies(bytes32 digest, uint256 leafSeed, bytes32 other) public view {
        uint32 leaf = uint32(bound(leafSeed, 0, 1023));
        bytes memory sig = tree0.sign(leaf, digest);
        assertTrue(v.verify(digest, tree0.root, leaf, sig));
        vm.assume(other != digest);
        assertFalse(v.verify(other, tree0.root, leaf, sig));
    }

    /// Random garbage of the right length (with a matching header) never verifies and never reverts.
    function testFuzz_RandomSigRejected(bytes32 seed, uint256 leafSeed) public view {
        uint32 leaf = uint32(bound(leafSeed, 0, 1023));
        bytes memory sig = new bytes(2500);
        for (uint256 i = 0; i < 2500; i += 32) {
            bytes32 w = keccak256(abi.encode(seed, i));
            for (uint256 j = 0; j < 32 && i + j < 2500; ++j) {
                sig[i + j] = w[j];
            }
        }
        sig[0] = bytes1(uint8(leaf >> 24));
        sig[1] = bytes1(uint8(leaf >> 16));
        sig[2] = bytes1(uint8(leaf >> 8));
        sig[3] = bytes1(uint8(leaf));
        assertFalse(v.verify(seed, tree0.root, leaf, sig));
    }

    // ------------------------------------------------------------------ cross-check with the reference signer (ffi)

    /// The Python reference signer (packages/wots-ref/sign_cli.py) and the in-EVM test signer agree byte for byte.
    function test_Ffi_ReferenceSignerAgrees() public {
        uint32[4] memory leaves = [uint32(0), 7, 600, 1023];
        for (uint256 i = 0; i < leaves.length; ++i) {
            bytes32 digest = keccak256(abi.encode("ffi digest", i));
            string[] memory cmd = new string[](12);
            cmd[0] = "python3";
            cmd[1] = "../wots-ref/sign_cli.py";
            cmd[2] = "--sk-seed";
            cmd[3] = vm.toString(tree0.skSeed);
            cmd[4] = "--pub-seed";
            cmd[5] = vm.toString(tree0.pubSeed);
            cmd[6] = "--leaf";
            cmd[7] = vm.toString(uint256(leaves[i]));
            cmd[8] = "--digest";
            cmd[9] = vm.toString(digest);
            cmd[10] = "--format";
            cmd[11] = "abi";
            (bytes32 root, bytes memory sig) = abi.decode(vm.ffi(cmd), (bytes32, bytes));
            assertEq(root, tree0.root);
            assertEq(keccak256(sig), keccak256(tree0.sign(leaves[i], digest)));
            assertTrue(v.verify(digest, root, leaves[i], sig));
        }
    }

    function _slice(bytes memory b, uint256 len) internal pure returns (bytes memory out) {
        out = new bytes(len);
        for (uint256 i = 0; i < len; ++i) {
            out[i] = b[i];
        }
    }
}
