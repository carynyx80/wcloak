// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {QcloakVerifierRouter} from "../src/QcloakVerifierRouter.sol";
import {EcdsaVerifier} from "../src/EcdsaVerifier.sol";
import {WotsVerifier} from "../src/WotsVerifier.sol";
import {QcloakKeys} from "../src/QcloakKeys.sol";

contract RevertingImpl {
    fallback() external {
        revert("nope");
    }
}

contract ShortReturnImpl {
    fallback() external {
        assembly {
            mstore(0, 1)
            return(31, 1)
        }
    }
}

contract TwoReturnImpl {
    fallback() external {
        assembly {
            mstore(0, 2)
            return(0, 32)
        }
    }
}

contract RouterTest is Test {
    QcloakVerifierRouter internal router;
    EcdsaVerifier internal ecdsa;
    WotsVerifier internal wots;

    address internal admin = makeAddr("admin");
    address internal admin2 = makeAddr("admin2");

    event VerifierSet(uint8 indexed scheme, address impl);
    event AdminTransferStarted(address indexed to);
    event AdminTransferred(address indexed from, address indexed to);

    function setUp() public {
        ecdsa = new EcdsaVerifier();
        wots = new WotsVerifier();
        router = new QcloakVerifierRouter(admin, _schemes(), _impls());
    }

    function _schemes() internal pure returns (uint8[] memory s) {
        s = new uint8[](2);
        s[0] = 1;
        s[1] = 2;
    }

    function _impls() internal view returns (address[] memory a) {
        a = new address[](2);
        a[0] = address(ecdsa);
        a[1] = address(wots);
    }

    function test_Constructor() public {
        assertEq(router.admin(), admin);
        assertEq(router.pendingAdmin(), address(0));
        assertEq(router.verifiers(1), address(ecdsa));
        assertEq(router.verifiers(2), address(wots));
        assertEq(router.verifiers(3), address(0));

        vm.expectEmit(true, true, true, true);
        emit AdminTransferred(address(0), admin);
        vm.expectEmit(true, true, true, true);
        emit VerifierSet(1, address(ecdsa));
        vm.expectEmit(true, true, true, true);
        emit VerifierSet(2, address(wots));
        new QcloakVerifierRouter(admin, _schemes(), _impls());
    }

    function test_Constructor_Reverts() public {
        vm.expectRevert(QcloakVerifierRouter.ZeroAddress.selector);
        new QcloakVerifierRouter(address(0), _schemes(), _impls());
        vm.expectRevert(QcloakVerifierRouter.LengthMismatch.selector);
        new QcloakVerifierRouter(admin, new uint8[](1), _impls());
    }

    function test_SetVerifier() public {
        vm.expectEmit(true, true, true, true, address(router));
        emit VerifierSet(7, address(0xbeef));
        vm.prank(admin);
        router.setVerifier(7, address(0xbeef));
        assertEq(router.verifiers(7), address(0xbeef));
        // remove
        vm.prank(admin);
        router.setVerifier(2, address(0));
        assertEq(router.verifiers(2), address(0));
    }

    function test_SetVerifier_RevertNotAdmin() public {
        vm.expectRevert(QcloakVerifierRouter.NotAdmin.selector);
        router.setVerifier(1, address(0));
    }

    function test_AdminTransfer_TwoStep() public {
        vm.expectEmit(true, true, true, true, address(router));
        emit AdminTransferStarted(admin2);
        vm.prank(admin);
        router.transferAdmin(admin2);
        assertEq(router.admin(), admin);
        assertEq(router.pendingAdmin(), admin2);

        vm.expectRevert(QcloakVerifierRouter.NotPendingAdmin.selector);
        router.acceptAdmin();

        vm.expectEmit(true, true, true, true, address(router));
        emit AdminTransferred(admin, admin2);
        vm.prank(admin2);
        router.acceptAdmin();
        assertEq(router.admin(), admin2);
        assertEq(router.pendingAdmin(), address(0));

        vm.prank(admin);
        vm.expectRevert(QcloakVerifierRouter.NotAdmin.selector);
        router.setVerifier(1, address(0));
        vm.prank(admin2);
        router.setVerifier(1, address(0));
    }

    function test_TransferAdmin_RevertNotAdmin() public {
        vm.expectRevert(QcloakVerifierRouter.NotAdmin.selector);
        router.transferAdmin(admin2);
    }

    function test_TransferAdmin_CancelWithZero() public {
        vm.prank(admin);
        router.transferAdmin(admin2);
        vm.prank(admin);
        router.transferAdmin(address(0));
        vm.prank(admin2);
        vm.expectRevert(QcloakVerifierRouter.NotPendingAdmin.selector);
        router.acceptAdmin();
        vm.prank(address(0));
        vm.expectRevert(QcloakVerifierRouter.NotPendingAdmin.selector);
        router.acceptAdmin();
    }

    function test_Verify_RoutesEcdsa() public {
        (address signer, uint256 pk) = makeAddrAndKey("signer");
        bytes32 d = keccak256("hello");
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, d);
        bytes memory sig = abi.encodePacked(r, s, v);
        assertTrue(router.verify(1, d, abi.encode(signer), sig));
        assertFalse(router.verify(1, keccak256("other"), abi.encode(signer), sig));
        assertFalse(router.verify(2, d, abi.encode(signer), sig));
    }

    function test_Verify_RoutesWots() public view {
        string memory pv = vm.readFile("../../kat/proof-vectors.json");
        for (uint256 i = 0; i < 28; i += 13) {
            string memory k = string.concat(".vectors[", vm.toString(i), "]");
            bytes32 digest = vm.parseJsonBytes32(pv, string.concat(k, ".digest"));
            bytes32 root = vm.parseJsonBytes32(pv, string.concat(k, ".root"));
            uint256 leaf = vm.parseJsonUint(pv, string.concat(k, ".leaf"));
            bytes memory sig = vm.parseJsonBytes(pv, string.concat(k, ".sig"));
            bool expected = vm.parseJsonBool(pv, string.concat(k, ".expected"));
            assertEq(router.verify(2, digest, abi.encode(root, leaf), sig), expected);
        }
    }

    function test_Verify_FalseWhenUnsetOrBroken() public {
        assertFalse(router.verify(9, bytes32(0), "", ""));
        vm.startPrank(admin);
        router.setVerifier(3, address(0xdead)); // no code
        router.setVerifier(4, address(new RevertingImpl()));
        router.setVerifier(5, address(new ShortReturnImpl()));
        router.setVerifier(6, address(new TwoReturnImpl()));
        vm.stopPrank();
        assertFalse(router.verify(3, bytes32(0), "", ""));
        assertFalse(router.verify(4, bytes32(0), "", ""));
        assertFalse(router.verify(5, bytes32(0), "", ""));
        assertFalse(router.verify(6, bytes32(0), "", ""));
    }
}

contract EcdsaVerifierTest is Test {
    EcdsaVerifier internal ecdsa;
    address internal signer;
    uint256 internal pk;

    uint256 internal constant N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141;

    function setUp() public {
        ecdsa = new EcdsaVerifier();
        (signer, pk) = makeAddrAndKey("signer");
    }

    function _sig(bytes32 d) internal view returns (bytes32 r, bytes32 s, uint8 v) {
        (v, r, s) = vm.sign(pk, d);
    }

    function test_ValidSignature() public view {
        bytes32 d = keccak256("m");
        (bytes32 r, bytes32 s, uint8 v) = _sig(d);
        assertTrue(ecdsa.verify(d, abi.encode(signer), abi.encodePacked(r, s, v)));
    }

    function test_RejectsWrongSignerOrDigest() public view {
        bytes32 d = keccak256("m");
        (bytes32 r, bytes32 s, uint8 v) = _sig(d);
        bytes memory sig = abi.encodePacked(r, s, v);
        assertFalse(ecdsa.verify(d, abi.encode(address(0xbeef)), sig));
        assertFalse(ecdsa.verify(keccak256("x"), abi.encode(signer), sig));
    }

    function test_RejectsHighS() public view {
        bytes32 d = keccak256("m");
        (bytes32 r, bytes32 s, uint8 v) = _sig(d);
        // the malleable twin (n - s, flipped v) recovers the same address but must be rejected
        bytes32 s2 = bytes32(N - uint256(s));
        uint8 v2 = v == 27 ? 28 : 27;
        assertEq(ecrecover(d, v2, r, s2), signer);
        assertFalse(ecdsa.verify(d, abi.encode(signer), abi.encodePacked(r, s2, v2)));
    }

    function test_RejectsBadV() public view {
        bytes32 d = keccak256("m");
        (bytes32 r, bytes32 s, uint8 v) = _sig(d);
        assertFalse(ecdsa.verify(d, abi.encode(signer), abi.encodePacked(r, s, v - 27)));
        assertFalse(ecdsa.verify(d, abi.encode(signer), abi.encodePacked(r, s, uint8(29))));
    }

    function test_RejectsMalformed() public view {
        bytes32 d = keccak256("m");
        (bytes32 r, bytes32 s, uint8 v) = _sig(d);
        bytes memory sig = abi.encodePacked(r, s, v);
        assertFalse(ecdsa.verify(d, abi.encodePacked(signer), sig)); // 20-byte key
        assertFalse(ecdsa.verify(d, abi.encode(uint256(uint160(signer)) | (1 << 200)), sig)); // dirty upper bits
        assertFalse(ecdsa.verify(d, abi.encode(address(0)), sig));
        assertFalse(ecdsa.verify(d, abi.encode(signer), abi.encodePacked(r, s)));
        assertFalse(ecdsa.verify(d, abi.encode(signer), bytes.concat(sig, hex"00")));
        assertFalse(ecdsa.verify(d, abi.encode(signer), abi.encodePacked(bytes32(0), s, v)));
        // zero signer cannot be "recovered" by an invalid signature
        assertFalse(ecdsa.verify(d, abi.encode(address(0)), abi.encodePacked(bytes32(0), bytes32(0), uint8(27))));
    }

    function testFuzz_RandomSignaturesRejected(bytes32 d, bytes32 r, bytes32 s, uint8 v) public view {
        assertFalse(ecdsa.verify(d, abi.encode(signer), abi.encodePacked(r, s, v)));
    }
}

contract QcloakKeysTest is Test {
    QcloakKeys internal keys;

    event RootAnnounced(address indexed account, bytes32 indexed root);

    function setUp() public {
        keys = new QcloakKeys();
    }

    function test_Announce() public {
        address a = makeAddr("a");
        vm.expectEmit(true, true, true, true, address(keys));
        emit RootAnnounced(a, bytes32(uint256(1)));
        vm.prank(a);
        keys.announce(bytes32(uint256(1)));
        assertEq(keys.latestAnnounced(a), bytes32(uint256(1)));
        vm.prank(a);
        keys.announce(bytes32(uint256(2)));
        assertEq(keys.latestAnnounced(a), bytes32(uint256(2)));
        assertEq(keys.latestAnnounced(address(this)), bytes32(0));
    }
}
