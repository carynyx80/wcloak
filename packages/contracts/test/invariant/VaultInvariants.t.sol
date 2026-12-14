// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {CommonBase} from "forge-std/Base.sol";
import {StdCheats} from "forge-std/StdCheats.sol";
import {StdUtils} from "forge-std/StdUtils.sol";
import {Fixtures} from "../utils/Fixtures.sol";
import {WotsSigner} from "../utils/WotsSigner.sol";
import {MockERC20} from "../utils/Tokens.sol";
import {QcloakVault} from "../../src/QcloakVault.sol";
import {WotsVerifier} from "../../src/WotsVerifier.sol";
import {IWotsVerifier} from "../../src/interfaces/IWotsVerifier.sol";

/// @notice Drives the vault with real WOTS+ signatures (in-EVM test signer over fixture trees) and records ghosts.
contract VaultHandler is CommonBase, StdCheats, StdUtils {
    using WotsSigner for WotsSigner.Tree;

    QcloakVault public immutable vault;
    MockERC20 public immutable token;
    address public immutable owner;

    uint256 public constant N_ACTORS = 3;
    address[N_ACTORS] public actors;
    WotsSigner.Tree[] internal trees; // 5 trees; actor i starts with tree i, trees 3 and 4 are rotation targets
    mapping(bytes32 => uint256) internal treeOfRoot; // root => index + 1
    mapping(bytes32 => uint32) internal nextLeaf;

    // ---- ghosts
    mapping(bytes32 => mapping(uint32 => bool)) public ghostConsumed;
    mapping(bytes32 => uint256) public ghostConsumedCount;
    uint256 public ghostDoubleConsume; // I1
    uint256 public ghostOwnerLoweredBalance; // I3
    mapping(bytes32 => address) public ghostFirstOwner; // I5
    uint256 public ghostOwnerChanged; // I5
    mapping(address => mapping(uint64 => bool)) public ghostExecuted; // I6
    uint256 public ghostDoublePay; // I6
    uint256 public ghostReuseAccepted; // I1 (explicit replay attempts that succeeded)
    bytes32[] public allRoots;

    // ---- call counters (for the run summary)
    mapping(bytes32 => uint256) public calls;

    constructor(QcloakVault vault_, MockERC20 token_, address owner_, WotsSigner.Tree[] memory trees_) {
        vault = vault_;
        token = token_;
        owner = owner_;
        for (uint256 i = 0; i < trees_.length; ++i) {
            trees.push(trees_[i]);
            treeOfRoot[trees_[i].root] = i + 1;
            allRoots.push(trees_[i].root);
        }
        for (uint256 i = 0; i < N_ACTORS; ++i) {
            actors[i] = address(uint160(0xA11CE0 + i));
        }
    }

    function allRootsLength() external view returns (uint256) {
        return allRoots.length;
    }

    function _actor(uint256 seed) internal view returns (address) {
        return actors[seed % N_ACTORS];
    }

    function _tree(bytes32 root) internal view returns (WotsSigner.Tree memory) {
        return trees[treeOfRoot[root] - 1];
    }

    function _takeLeaf(bytes32 root) internal returns (uint32 leaf) {
        leaf = nextLeaf[root]++;
    }

    function _recordConsume(bytes32 root, uint32 leaf) internal {
        if (ghostConsumed[root][leaf]) ++ghostDoubleConsume;
        ghostConsumed[root][leaf] = true;
        ++ghostConsumedCount[root];
    }

    function _recordOwners() internal {
        for (uint256 i = 0; i < allRoots.length; ++i) {
            address o = vault.rootOwner(allRoots[i]);
            address first = ghostFirstOwner[allRoots[i]];
            if (first == address(0)) ghostFirstOwner[allRoots[i]] = o;
            else if (o != first) ++ghostOwnerChanged;
        }
    }

    // ------------------------------------------------------------------ actions

    function setRoot(uint256 actorSeed, uint256 treeSeed) external {
        calls["setRoot"]++;
        address a = _actor(actorSeed);
        bytes32 r = trees[treeSeed % trees.length].root;
        vm.prank(a);
        try vault.setRoot(r) {
            calls["ok:setRoot"]++;
        } catch {}
        _recordOwners();
    }

    function depositNative(uint256 actorSeed, uint256 amount) external {
        calls["depositNative"]++;
        address a = _actor(actorSeed);
        amount = bound(amount, 1, 100 ether);
        vm.deal(a, a.balance + amount);
        vm.prank(a);
        try vault.depositNative{value: amount}() {} catch {}
    }

    function depositToken(uint256 actorSeed, uint256 amount) external {
        calls["depositToken"]++;
        address a = _actor(actorSeed);
        amount = bound(amount, 1, 1e30);
        token.mint(a, amount);
        vm.startPrank(a);
        token.approve(address(vault), amount);
        try vault.deposit(address(token), amount) {} catch {}
        vm.stopPrank();
    }

    function withdraw(uint256 actorSeed, uint256 amount, bool native, uint256 toSeed) external {
        calls["withdraw"]++;
        address a = _actor(actorSeed);
        bytes32 root = vault.rootOf(a);
        if (root == bytes32(0)) return;
        address tok = native ? address(0) : address(token);
        uint256 bal = vault.balanceOf(a, tok);
        if (bal == 0) return;
        _doWithdraw(a, root, tok, address(uint160(bound(toSeed, 0x1000, 0xffff))), bound(amount, 1, bal));
    }

    function _doWithdraw(address a, bytes32 root, address tok, address to, uint256 amount) internal {
        uint32 leaf = _takeLeaf(root);
        if (leaf >= 1024) return;
        bytes memory sig = _tree(root).sign(leaf, vault.withdrawDigest(a, tok, to, amount, leaf));
        vm.prank(a);
        vault.withdraw(tok, to, amount, leaf, sig);
        _recordConsume(root, leaf);
        calls["ok:withdraw"]++;
    }

    /// Replays a consumed (root, leaf) with a fresh, valid signature over a different digest. Must always fail.
    function replayLeaf(uint256 actorSeed, uint256 leafSeed) external {
        calls["replayLeaf"]++;
        address a = _actor(actorSeed);
        bytes32 root = vault.rootOf(a);
        if (root == bytes32(0) || nextLeaf[root] == 0) return;
        uint32 leaf = uint32(bound(leafSeed, 0, nextLeaf[root] - 1));
        if (!ghostConsumed[root][leaf]) return;
        uint64 nonce = vault.exitNonce(a) + 1000;
        bytes memory sig = _tree(root).sign(leaf, vault.cancelDigest(a, nonce));
        try vault.cancelExit(a, nonce, leaf, sig) {
            ++ghostReuseAccepted;
        } catch {}
    }

    function rotate(uint256 actorSeed, uint256 treeSeed) external {
        calls["rotate"]++;
        address a = _actor(actorSeed);
        bytes32 oldRoot = vault.rootOf(a);
        if (oldRoot == bytes32(0)) return;
        bytes32 newRoot = trees[treeSeed % trees.length].root;
        if (vault.rootOwner(newRoot) != address(0) || vault.rootRetired(newRoot)) return;
        _doRotate(a, oldRoot, newRoot);
        _recordOwners();
    }

    function _doRotate(address a, bytes32 oldRoot, bytes32 newRoot) internal {
        uint32 oldLeaf = _takeLeaf(oldRoot);
        uint32 newLeaf = _takeLeaf(newRoot);
        if (oldLeaf >= 1024 || newLeaf >= 1024) return;
        bytes32 d = vault.rotateDigest(a, oldRoot, newRoot);
        bytes memory oldSig = _tree(oldRoot).sign(oldLeaf, d);
        bytes memory newSig = _tree(newRoot).sign(newLeaf, d);
        vm.prank(a);
        vault.rotateRoot(newRoot, oldLeaf, oldSig, newLeaf, newSig);
        _recordConsume(oldRoot, oldLeaf);
        _recordConsume(newRoot, newLeaf);
        calls["ok:rotate"]++;
    }

    function requestExit(uint256 actorSeed, uint256 toSeed) external {
        calls["requestExit"]++;
        address a = _actor(actorSeed);
        vm.prank(a);
        try vault.requestExit(address(uint160(bound(toSeed, 0x1000, 0xffff)))) {} catch {}
    }

    function cancelExit(uint256 actorSeed, bool stale, address caller) external {
        calls["cancelExit"]++;
        address a = _actor(actorSeed);
        bytes32 root = vault.rootOf(a);
        if (root == bytes32(0)) return;
        uint64 nonce = vault.exitNonce(a) + (stale ? 1 : 0);
        uint32 leaf = _takeLeaf(root);
        if (leaf >= 1024) return;
        bytes memory sig = _tree(root).sign(leaf, vault.cancelDigest(a, nonce));
        vm.prank(caller);
        vault.cancelExit(a, nonce, leaf, sig);
        _recordConsume(root, leaf);
        calls["ok:cancel"]++;
    }

    function executeExit(uint256 actorSeed, bool jumpToUnlock) external {
        calls["executeExit"]++;
        address a = _actor(actorSeed);
        (, uint64 nonce, uint64 unlockAt,) = vault.pendingExit(a);
        if (jumpToUnlock && unlockAt > block.timestamp) vm.warp(unlockAt);
        vm.prank(a);
        try vault.executeExit() {
            if (ghostExecuted[a][nonce]) ++ghostDoublePay;
            ghostExecuted[a][nonce] = true;
            calls["ok:executeExit"]++;
        } catch {}
        // a second execution of the same nonce must never succeed
        vm.prank(a);
        try vault.executeExit() {
            ++ghostDoublePay;
        } catch {}
    }

    function claimClosed(uint256 actorSeed, bool native) external {
        calls["claimClosed"]++;
        address a = _actor(actorSeed);
        vm.prank(a);
        try vault.claimClosed(native ? address(0) : address(token), address(0xc1a1)) {} catch {}
    }

    function warp(uint256 secs) external {
        calls["warp"]++;
        vm.warp(block.timestamp + bound(secs, 1, 22 days));
    }

    function donate(uint256 amount, bool native) external {
        calls["donate"]++;
        amount = bound(amount, 1, 1e24);
        if (native) {
            vm.deal(address(this), amount);
            // forced send without calling receive()
            new Forcer{value: amount}(payable(address(vault)));
        } else {
            token.mint(address(vault), amount);
        }
    }

    /// The owner tries everything it can; no user balance may go down.
    function ownerActs(uint256 seed, bool native) external {
        calls["ownerActs"]++;
        uint256[N_ACTORS] memory before;
        address tok = native ? address(0) : address(token);
        for (uint256 i = 0; i < N_ACTORS; ++i) {
            before[i] = vault.balanceOf(actors[i], tok);
        }
        vm.startPrank(owner);
        try vault.sweepSurplus(tok, owner) {} catch {}
        try vault.withdraw(tok, owner, 1, uint32(seed % 1024), "") {} catch {}
        try vault.executeExit() {} catch {}
        try vault.claimClosed(tok, owner) {} catch {}
        vm.stopPrank();
        for (uint256 i = 0; i < N_ACTORS; ++i) {
            if (vault.balanceOf(actors[i], tok) < before[i]) ++ghostOwnerLoweredBalance;
        }
    }
}

contract Forcer {
    constructor(address payable to) payable {
        selfdestruct(to);
    }
}

abstract contract VaultInvariantBase is Fixtures {
    QcloakVault internal vault;
    MockERC20 internal token;
    VaultHandler internal handler;
    address internal owner = makeAddr("owner");

    function setUp() public {
        vault = new QcloakVault(IWotsVerifier(address(new WotsVerifier())), owner);
        token = new MockERC20("USD");
        WotsSigner.Tree[] memory trees = new WotsSigner.Tree[](5);
        for (uint256 i = 0; i < 5; ++i) {
            trees[i] = loadTree(i);
        }
        handler = new VaultHandler(vault, token, owner, trees);
        targetContract(address(handler));
    }

    /// I1: a (root, leaf) is consumed at most once.
    function _checkI1_LeafConsumedAtMostOnce() internal view {
        assertEq(handler.ghostDoubleConsume(), 0);
        assertEq(handler.ghostReuseAccepted(), 0);
        for (uint256 i = 0; i < handler.allRootsLength(); ++i) {
            bytes32 r = handler.allRoots(i);
            assertEq(vault.usedCount(r), handler.ghostConsumedCount(r));
        }
    }

    /// I2: for every token, sum of balances == totalHeld <= actual holdings.
    function _checkI2_Solvency() internal view {
        address[2] memory toks = [address(0), address(token)];
        for (uint256 t = 0; t < 2; ++t) {
            uint256 sum;
            for (uint256 i = 0; i < handler.N_ACTORS(); ++i) {
                sum += vault.balanceOf(handler.actors(i), toks[t]);
            }
            assertEq(sum, vault.totalHeld(toks[t]));
            uint256 actual = toks[t] == address(0) ? address(vault).balance : token.balanceOf(address(vault));
            assertLe(vault.totalHeld(toks[t]), actual);
        }
    }

    /// I3: no owner call sequence lowers any balance.
    function _checkI3_OwnerCannotLowerBalances() internal view {
        assertEq(handler.ghostOwnerLoweredBalance(), 0);
    }

    /// I4: a closed account never regains a root.
    function _checkI4_ClosedHasNoRoot() internal view {
        for (uint256 i = 0; i < handler.N_ACTORS(); ++i) {
            address a = handler.actors(i);
            if (vault.closed(a)) {
                assertEq(vault.rootOf(a), bytes32(0));
                (uint8 s,) = vault.exitState(a);
                assertEq(s, 0);
            }
        }
    }

    /// I5: a root has at most one rootOwner, ever.
    function _checkI5_SingleRootOwner() internal view {
        assertEq(handler.ghostOwnerChanged(), 0);
        for (uint256 i = 0; i < handler.allRootsLength(); ++i) {
            bytes32 r = handler.allRoots(i);
            address o = vault.rootOwner(r);
            address first = handler.ghostFirstOwner(r);
            if (first != address(0)) assertEq(o, first);
        }
    }

    /// I6: an executed exit nonce never pays twice.
    function _checkI6_ExitPaysOnce() internal view {
        assertEq(handler.ghostDoublePay(), 0);
    }

    /// Token set bookkeeping stays consistent with balances.
    function _checkTokenSetConsistent() internal view {
        for (uint256 i = 0; i < handler.N_ACTORS(); ++i) {
            address a = handler.actors(i);
            address[] memory list = vault.tokensOf(a);
            assertLe(list.length, 32);
            for (uint256 j = 0; j < list.length; ++j) {
                assertGt(vault.balanceOf(a, list[j]), 0);
            }
            uint256 nonZero =
                (vault.balanceOf(a, address(0)) > 0 ? 1 : 0) + (vault.balanceOf(a, address(token)) > 0 ? 1 : 0);
            assertEq(list.length, nonZero);
        }
    }
}

contract VaultInvariantTest is VaultInvariantBase {
    function invariant_I1_LeafConsumedAtMostOnce() public view {
        _checkI1_LeafConsumedAtMostOnce();
    }

    function invariant_I2_Solvency() public view {
        _checkI2_Solvency();
    }

    function invariant_I3_OwnerCannotLowerBalances() public view {
        _checkI3_OwnerCannotLowerBalances();
    }

    function invariant_I4_ClosedHasNoRoot() public view {
        _checkI4_ClosedHasNoRoot();
    }

    function invariant_I5_SingleRootOwner() public view {
        _checkI5_SingleRootOwner();
    }

    function invariant_I6_ExitPaysOnce() public view {
        _checkI6_ExitPaysOnce();
    }

    function invariant_TokenSetConsistent() public view {
        _checkTokenSetConsistent();
    }

    /// Run summary (visible with -vv): successful state-changing actions in the last run.
    function afterInvariant() external {
        emit log_named_uint("ok setRoot", handler.calls("ok:setRoot"));
        emit log_named_uint("ok withdraw", handler.calls("ok:withdraw"));
        emit log_named_uint("ok rotate", handler.calls("ok:rotate"));
        emit log_named_uint("ok cancel", handler.calls("ok:cancel"));
        emit log_named_uint("ok executeExit", handler.calls("ok:executeExit"));
    }
}

/// @notice Deterministic smoke test of the handler itself: every action path is reachable.
contract VaultHandlerSmokeTest is VaultInvariantBase {
    function test_HandlerPathsReachable() public {
        handler.setRoot(0, 0);
        handler.depositNative(0, 5 ether);
        handler.depositToken(0, 1000);
        handler.withdraw(0, 1 ether, true, 0x1234);
        handler.rotate(0, 3);
        handler.requestExit(0, 0x2222);
        handler.cancelExit(0, true, address(this));
        handler.replayLeaf(0, 0);
        handler.donate(1 ether, true);
        handler.ownerActs(0, true);
        handler.executeExit(0, true);
        handler.claimClosed(0, true);
        assertEq(handler.calls("ok:setRoot"), 1);
        assertEq(handler.calls("ok:withdraw"), 1);
        assertEq(handler.calls("ok:rotate"), 1);
        assertEq(handler.calls("ok:cancel"), 1);
        assertEq(handler.calls("ok:executeExit"), 1);
        assertTrue(vault.closed(handler.actors(0)));
        _checkI1_LeafConsumedAtMostOnce();
        _checkI2_Solvency();
        _checkI3_OwnerCannotLowerBalances();
        _checkI4_ClosedHasNoRoot();
        _checkI5_SingleRootOwner();
        _checkI6_ExitPaysOnce();
        _checkTokenSetConsistent();
    }
}
