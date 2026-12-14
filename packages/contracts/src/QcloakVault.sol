// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IWotsVerifier} from "./interfaces/IWotsVerifier.sol";

/// @title QcloakVault
/// @notice Non-custodial vault. Fast path: wallet (msg.sender) + a one-time WOTS+ signature. Slow path: a
///         wallet-only, whole-account exit that unlocks after 14 days, can be executed for 7 more and can be
///         cancelled by the one-time key at any time before execution.
/// @dev No proxy, no delegatecall, no selfdestruct, no pause. The owner can only sweep tokens held above the sum of
///      all user balances. The verifier is immutable; this contract never reads the router.
contract QcloakVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------- constants
    address public constant NATIVE = address(0);
    uint64 public constant EXIT_DELAY = 14 days;
    uint64 public constant EXIT_WINDOW = 7 days;
    uint32 public constant LEAVES = 1024;
    uint256 public constant MAX_TOKENS_PER_ACCOUNT = 32;
    bytes32 public constant WITHDRAW_TAG = keccak256("qcloak/v1/withdraw");
    bytes32 public constant ROTATE_TAG = keccak256("qcloak/v1/rotate");
    bytes32 public constant CANCEL_TAG = keccak256("qcloak/v1/cancel");

    uint8 internal constant _ACTION_WITHDRAW = 1;
    uint8 internal constant _ACTION_ROTATE_OLD = 2;
    uint8 internal constant _ACTION_ROTATE_NEW = 3;
    uint8 internal constant _ACTION_CANCEL = 4;

    uint8 internal constant _STATE_NONE = 0;
    uint8 internal constant _STATE_LOCKED = 1;
    uint8 internal constant _STATE_OPEN = 2;
    uint8 internal constant _STATE_EXPIRED = 3;

    // ---------------------------------------------------------------- immutables
    /// @notice The WOTS+ verifier. Fixed at deployment; never read from the router.
    IWotsVerifier public immutable verifier;
    /// @notice May only call sweepSurplus.
    address public immutable owner;

    /// @dev Pending iff unlockAt != 0.
    struct Exit {
        address to;
        uint64 nonce;
        uint64 unlockAt;
        uint64 expiresAt;
    }

    // ---------------------------------------------------------------- storage
    mapping(address => bytes32) public rootOf;
    mapping(bytes32 => address) public rootOwner;
    mapping(bytes32 => bool) public rootRetired;
    mapping(address => bool) public closed;
    /// @dev Leaf L is bit (L % 256) of word (L / 256); bit 0 is the least significant bit.
    mapping(bytes32 => uint256[4]) internal _used;
    mapping(address => mapping(address => uint256)) public balanceOf;
    mapping(address => address[]) internal _tokensOf;
    mapping(address => mapping(address => uint256)) internal _tokenSlot;
    mapping(address => uint256) public totalHeld;
    mapping(address => Exit) public pendingExit;
    mapping(address => uint64) public exitNonce;

    // ---------------------------------------------------------------- events
    event RootSet(address indexed account, bytes32 indexed root);
    event RootRotated(address indexed account, bytes32 indexed oldRoot, bytes32 indexed newRoot);
    event RootRetired(address indexed account, bytes32 indexed root);
    /// @param action 1 withdraw, 2 rotate-old, 3 rotate-new, 4 cancel
    event KeyUsed(bytes32 indexed root, uint32 leaf, uint8 action);
    event Deposited(address indexed account, address indexed token, uint256 amount);
    event Withdrawn(address indexed account, address indexed token, address to, uint256 amount, uint32 leaf);
    event ExitRequested(address indexed account, uint64 indexed nonce, address to, uint64 unlockAt, uint64 expiresAt);
    event ExitCancelled(address indexed account, uint64 indexed nonce, uint32 leaf, bool wasPending);
    event ExitExecuted(address indexed account, uint64 indexed nonce, address to);
    event ExitTransfer(address indexed account, address indexed token, address to, uint256 amount, bool ok);
    event ClosedClaim(address indexed account, address indexed token, address to, uint256 amount);
    event SurplusSwept(address indexed token, address to, uint256 amount);

    // ---------------------------------------------------------------- errors
    error ZeroRoot();
    error RootAlreadySet();
    error RootUnavailable(bytes32 root);
    error NoRoot();
    error AccountClosed();
    error AccountNotClosed();
    error LeafOutOfRange(uint32 leaf);
    error KeyAlreadyUsed(bytes32 root, uint32 leaf);
    error BadSignature();
    error ZeroAmount();
    error ZeroAddress();
    error InsufficientBalance(uint256 have, uint256 want);
    error NothingReceived();
    error TooManyTokens();
    error NoPendingExit();
    error ExitLocked(uint64 unlockAt);
    error ExitExpired(uint64 expiresAt);
    error NativeTransferFailed();
    error NotOwner();
    error NoSurplus();

    constructor(IWotsVerifier verifier_, address owner_) {
        if (address(verifier_) == address(0) || owner_ == address(0)) revert ZeroAddress();
        verifier = verifier_;
        owner = owner_;
    }

    // ================================================================ roots

    /// @notice Register the caller's first root. A root can be registered by one account, once, ever.
    function setRoot(bytes32 r) external {
        if (r == bytes32(0)) revert ZeroRoot();
        if (closed[msg.sender]) revert AccountClosed();
        if (rootOf[msg.sender] != bytes32(0)) revert RootAlreadySet();
        if (rootOwner[r] != address(0) || rootRetired[r]) revert RootUnavailable(r);

        rootOf[msg.sender] = r;
        rootOwner[r] = msg.sender;
        emit RootSet(msg.sender, r);
    }

    /// @notice Replace the caller's root. Needs a one-time signature from the old tree and one from the new tree,
    ///         both over rotateDigest(account, oldRoot, newRoot). Clears any pending exit.
    function rotateRoot(bytes32 newRoot, uint32 oldLeaf, bytes calldata oldSig, uint32 newLeaf, bytes calldata newSig)
        external
    {
        bytes32 oldRoot = rootOf[msg.sender];
        if (oldRoot == bytes32(0)) revert NoRoot();
        if (newRoot == bytes32(0)) revert ZeroRoot();
        if (rootOwner[newRoot] != address(0) || rootRetired[newRoot]) revert RootUnavailable(newRoot);

        bytes32 d = _rotateDigest(msg.sender, oldRoot, newRoot);
        _consume(oldRoot, oldLeaf, d, oldSig, _ACTION_ROTATE_OLD);
        _consume(newRoot, newLeaf, d, newSig, _ACTION_ROTATE_NEW);

        rootRetired[oldRoot] = true;
        rootOf[msg.sender] = newRoot;
        rootOwner[newRoot] = msg.sender;

        Exit storage e = pendingExit[msg.sender];
        if (e.unlockAt != 0) {
            uint64 nonce = e.nonce;
            delete pendingExit[msg.sender];
            emit ExitCancelled(msg.sender, nonce, oldLeaf, true);
        }
        emit RootRotated(msg.sender, oldRoot, newRoot);
        emit RootRetired(msg.sender, oldRoot);
    }

    // ================================================================ deposits

    /// @notice Deposit an ERC-20. Credits what actually arrived (fee-on-transfer safe). Self-only.
    function deposit(address token, uint256 amount) external nonReentrant {
        if (token == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (rootOf[msg.sender] == bytes32(0)) revert NoRoot();
        if (closed[msg.sender]) revert AccountClosed();

        uint256 before = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        uint256 credited = IERC20(token).balanceOf(address(this)) - before;
        if (credited == 0) revert NothingReceived();

        _credit(msg.sender, token, credited);
    }

    /// @notice Deposit native ETH.
    function depositNative() external payable nonReentrant {
        _depositNative();
    }

    /// @notice Plain ETH transfers are deposits for the sender.
    receive() external payable nonReentrant {
        _depositNative();
    }

    function _depositNative() internal {
        if (msg.value == 0) revert ZeroAmount();
        if (rootOf[msg.sender] == bytes32(0)) revert NoRoot();
        if (closed[msg.sender]) revert AccountClosed();
        _credit(msg.sender, NATIVE, msg.value);
    }

    // ================================================================ withdrawals

    /// @notice Fast withdrawal: wallet + one-time signature over withdrawDigest(account, token, to, amount, leaf).
    function withdraw(address token, address to, uint256 amount, uint32 leaf, bytes calldata sig)
        external
        nonReentrant
    {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        bytes32 root = rootOf[msg.sender];
        if (root == bytes32(0)) revert NoRoot();
        uint256 have = balanceOf[msg.sender][token];
        if (have < amount) revert InsufficientBalance(have, amount);

        bytes32 d = _withdrawDigest(msg.sender, root, token, to, amount, leaf);
        _consume(root, leaf, d, sig, _ACTION_WITHDRAW);

        _debit(msg.sender, token, have, amount);
        _sendOrRevert(token, to, amount);
        emit Withdrawn(msg.sender, token, to, amount, leaf);
    }

    // ================================================================ exits

    /// @notice Wallet-only whole-account exit. Replaces any previous request (new nonce, clock restarts).
    function requestExit(address to) external {
        if (to == address(0)) revert ZeroAddress();
        if (rootOf[msg.sender] == bytes32(0)) revert NoRoot();
        if (closed[msg.sender]) revert AccountClosed();

        uint64 nonce = ++exitNonce[msg.sender];
        uint64 unlockAt = uint64(block.timestamp) + EXIT_DELAY;
        uint64 expiresAt = unlockAt + EXIT_WINDOW;
        pendingExit[msg.sender] = Exit({to: to, nonce: nonce, unlockAt: unlockAt, expiresAt: expiresAt});
        emit ExitRequested(msg.sender, nonce, to, unlockAt, expiresAt);
    }

    /// @notice Cancel an exit with a one-time signature over cancelDigest(account, nonce). Callable by anyone: the
    ///         signature is the authorization. The leaf is burned even if the nonce is stale.
    function cancelExit(address account, uint64 nonce, uint32 leaf, bytes calldata sig) external {
        bytes32 root = rootOf[account];
        if (root == bytes32(0)) revert NoRoot();

        bytes32 d = _cancelDigest(account, root, nonce);
        _consume(root, leaf, d, sig, _ACTION_CANCEL);

        Exit storage e = pendingExit[account];
        bool wasPending = e.unlockAt != 0 && e.nonce == nonce;
        if (wasPending) delete pendingExit[account];
        emit ExitCancelled(account, nonce, leaf, wasPending);
    }

    /// @notice Execute an unlocked exit: closes the account, retires its root and tries to send every token balance
    ///         to the exit recipient. A token that fails to transfer keeps its balance for claimClosed.
    function executeExit() external nonReentrant {
        Exit memory e = pendingExit[msg.sender];
        if (e.unlockAt == 0) revert NoPendingExit();
        if (block.timestamp < e.unlockAt) revert ExitLocked(e.unlockAt);
        if (block.timestamp >= e.expiresAt) revert ExitExpired(e.expiresAt);

        delete pendingExit[msg.sender];
        closed[msg.sender] = true;
        bytes32 root = rootOf[msg.sender];
        rootRetired[root] = true;
        emit RootRetired(msg.sender, root);
        rootOf[msg.sender] = bytes32(0);

        address[] memory tokens = _tokensOf[msg.sender];
        for (uint256 i = 0; i < tokens.length; ++i) {
            address token = tokens[i];
            uint256 amount = balanceOf[msg.sender][token];
            // Effects first; restored below if the transfer fails.
            balanceOf[msg.sender][token] = 0;
            totalHeld[token] -= amount;
            bool ok = _trySend(token, e.to, amount);
            if (ok) {
                _removeToken(msg.sender, token);
            } else {
                balanceOf[msg.sender][token] = amount;
                totalHeld[token] += amount;
            }
            emit ExitTransfer(msg.sender, token, e.to, amount, ok);
        }
        emit ExitExecuted(msg.sender, e.nonce, e.to);
    }

    /// @notice A closed account pulls a balance whose exit transfer failed. Reverts on failure; retry later.
    /// @dev `to != 0` is checked after the tabled checks (spec 7.2) to stop accidental burns.
    function claimClosed(address token, address to) external nonReentrant {
        if (!closed[msg.sender]) revert AccountNotClosed();
        uint256 amount = balanceOf[msg.sender][token];
        if (amount == 0) revert ZeroAmount();
        if (to == address(0)) revert ZeroAddress();

        _debit(msg.sender, token, amount, amount);
        _sendOrRevert(token, to, amount);
        emit ClosedClaim(msg.sender, token, to, amount);
    }

    // ================================================================ owner

    /// @notice Owner sweeps only what the vault holds above the sum of all user balances for `token`.
    /// @dev `to != 0` is checked after the tabled checks (spec 7.2) to stop accidental burns.
    function sweepSurplus(address token, address to) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        uint256 actual = token == NATIVE ? address(this).balance : IERC20(token).balanceOf(address(this));
        uint256 held = totalHeld[token];
        if (actual <= held) revert NoSurplus();
        if (to == address(0)) revert ZeroAddress();
        uint256 surplus = actual - held;

        _sendOrRevert(token, to, surplus);
        emit SurplusSwept(token, to, surplus);
    }

    // ================================================================ views

    function isUsed(bytes32 root, uint32 leaf) external view returns (bool) {
        if (leaf >= LEAVES) return false;
        return (_used[root][leaf >> 8] >> (leaf & 255)) & 1 == 1;
    }

    /// @notice Raw 256-bit word `word` (0..3) of the used-leaf bitmap. Leaf L is bit L % 256 of word L / 256.
    function usedBitmap(bytes32 root, uint256 word) external view returns (uint256) {
        if (word >= 4) return 0;
        return _used[root][word];
    }

    function usedCount(bytes32 root) external view returns (uint256 count) {
        uint256[4] storage words = _used[root];
        for (uint256 i = 0; i < 4; ++i) {
            count += _popcount(words[i]);
        }
    }

    function tokensOf(address account) external view returns (address[] memory) {
        return _tokensOf[account];
    }

    function withdrawDigest(address account, address token, address to, uint256 amount, uint32 leaf)
        external
        view
        returns (bytes32)
    {
        return _withdrawDigest(account, rootOf[account], token, to, amount, leaf);
    }

    function rotateDigest(address account, bytes32 oldRoot, bytes32 newRoot) external view returns (bytes32) {
        return _rotateDigest(account, oldRoot, newRoot);
    }

    function cancelDigest(address account, uint64 nonce) external view returns (bytes32) {
        return _cancelDigest(account, rootOf[account], nonce);
    }

    /// @return state 0 NONE, 1 LOCKED, 2 OPEN, 3 EXPIRED
    /// @return e the stored exit (zero when NONE)
    function exitState(address account) external view returns (uint8 state, Exit memory e) {
        e = pendingExit[account];
        if (e.unlockAt == 0) state = _STATE_NONE;
        else if (block.timestamp < e.unlockAt) state = _STATE_LOCKED;
        else if (block.timestamp < e.expiresAt) state = _STATE_OPEN;
        else state = _STATE_EXPIRED;
    }

    // ================================================================ internals

    /// @dev Marks (root, leaf) used, then verifies. A failed verification reverts, which also undoes the bit.
    function _consume(bytes32 root, uint32 leaf, bytes32 d, bytes calldata sig, uint8 action) internal {
        if (leaf >= LEAVES) revert LeafOutOfRange(leaf);
        uint256 word = leaf >> 8;
        uint256 bit = uint256(1) << (leaf & 255);
        uint256 bits = _used[root][word];
        if (bits & bit != 0) revert KeyAlreadyUsed(root, leaf);
        _used[root][word] = bits | bit;
        if (!verifier.verify(d, root, leaf, sig)) revert BadSignature();
        emit KeyUsed(root, leaf, action);
    }

    function _credit(address account, address token, uint256 amount) internal {
        if (_tokenSlot[account][token] == 0) {
            address[] storage list = _tokensOf[account];
            if (list.length >= MAX_TOKENS_PER_ACCOUNT) revert TooManyTokens();
            list.push(token);
            _tokenSlot[account][token] = list.length;
        }
        balanceOf[account][token] += amount;
        totalHeld[token] += amount;
        emit Deposited(account, token, amount);
    }

    function _debit(address account, address token, uint256 have, uint256 amount) internal {
        uint256 left = have - amount;
        balanceOf[account][token] = left;
        totalHeld[token] -= amount;
        if (left == 0) _removeToken(account, token);
    }

    /// @dev Only called for tokens in the account's set (slot != 0).
    function _removeToken(address account, address token) internal {
        uint256 slot = _tokenSlot[account][token];
        address[] storage list = _tokensOf[account];
        uint256 last = list.length;
        if (slot != last) {
            address moved = list[last - 1];
            list[slot - 1] = moved;
            _tokenSlot[account][moved] = slot;
        }
        list.pop();
        delete _tokenSlot[account][token];
    }

    function _sendOrRevert(address token, address to, uint256 amount) internal {
        if (token == NATIVE) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert NativeTransferFailed();
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
    }

    /// @dev Never reverts. ERC-20: low-level transfer that tolerates tokens returning nothing; copies at most 32
    ///      bytes of return data. Native: call with all gas and no return data copy.
    function _trySend(address token, address to, uint256 amount) internal returns (bool ok) {
        if (token == NATIVE) {
            assembly ("memory-safe") {
                ok := call(gas(), to, amount, 0, 0, 0, 0)
            }
        } else {
            bytes4 selector = IERC20.transfer.selector;
            assembly ("memory-safe") {
                let ptr := mload(0x40)
                mstore(ptr, selector)
                mstore(add(ptr, 0x04), and(to, 0xffffffffffffffffffffffffffffffffffffffff))
                mstore(add(ptr, 0x24), amount)
                ok := call(gas(), token, 0, ptr, 0x44, 0, 0x20)
                if ok {
                    switch returndatasize()
                    case 0 { ok := gt(extcodesize(token), 0) }
                    default { ok := and(gt(returndatasize(), 0x1f), eq(mload(0), 1)) }
                }
            }
        }
    }

    function _withdrawDigest(address account, bytes32 root, address token, address to, uint256 amount, uint32 leaf)
        internal
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(WITHDRAW_TAG, block.chainid, address(this), account, root, token, to, amount, uint256(leaf))
        );
    }

    function _rotateDigest(address account, bytes32 oldRoot, bytes32 newRoot) internal view returns (bytes32) {
        return keccak256(abi.encode(ROTATE_TAG, block.chainid, address(this), account, oldRoot, newRoot));
    }

    function _cancelDigest(address account, bytes32 root, uint64 nonce) internal view returns (bytes32) {
        return keccak256(abi.encode(CANCEL_TAG, block.chainid, address(this), account, root, uint256(nonce)));
    }

    function _popcount(uint256 x) internal pure returns (uint256 c) {
        unchecked {
            while (x != 0) {
                x &= x - 1;
                ++c;
            }
        }
    }
}
