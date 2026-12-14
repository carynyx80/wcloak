// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IBurnableToken} from "./IBurnableToken.sol";
import {ISwapAdapter} from "./ISwapAdapter.sol";

/// @title QcloakTipJar
/// @notice Optional relay tips in ETH. A keeper may periodically swap a bounded amount of the tipped ETH for $QCLOAK
///         through an immutable venue adapter (ISwapAdapter; UniswapV3Adapter today) and burn everything the swap
///         returned. No function sends ETH anywhere except into that swap; there is no withdraw and no admin
///         besides the keeper role, which can only trigger bounded buybacks or hand itself over. The bounds
///         (keeper only, max per call, min interval, minOut) are enforced here, not trusted to the adapter.
///         The vault never references this contract.
contract QcloakTipJar {
    using SafeERC20 for IBurnableToken;

    uint8 public constant BURN_MODE_BURN = 0;
    uint8 public constant BURN_MODE_DEAD = 1;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    IBurnableToken public immutable token;
    ISwapAdapter public immutable adapter;
    uint256 public immutable maxEthPerBuyback;
    uint64 public immutable minInterval;
    uint8 public immutable burnMode;

    address public keeper;
    uint64 public lastBuybackAt;
    uint256 public totalBurned;

    event Tipped(address indexed from, address indexed forAccount, uint256 amount);
    event BuybackBurned(uint256 ethIn, uint256 tokenOut, uint256 minOut);
    event KeeperSet(address indexed keeper);

    error ZeroAddress();
    error ZeroAmount();
    error NotKeeper();
    error InvalidBurnMode(uint8 burnMode);
    error AmountTooLarge(uint256 ethIn, uint256 maxEthPerBuyback);
    error InsufficientBalance(uint256 ethIn, uint256 balance);
    error TooSoon(uint256 nextAllowedAt);
    error InsufficientOutput(uint256 tokenOut, uint256 minOut);

    /// @param token_ the $QCLOAK token
    /// @param adapter_ venue adapter that swaps ETH for `token` (immutable)
    /// @param keeper_ the only address that may trigger a buyback
    /// @param maxEthPerBuyback_ upper bound on `ethIn` per call (> 0)
    /// @param minInterval_ minimum seconds between buybacks
    /// @param burnMode_ 0 = call `burn(amount)`; 1 = transfer to the dead address (token without `burn`)
    constructor(
        address token_,
        address adapter_,
        address keeper_,
        uint256 maxEthPerBuyback_,
        uint64 minInterval_,
        uint8 burnMode_
    ) {
        if (token_ == address(0) || adapter_ == address(0) || keeper_ == address(0)) {
            revert ZeroAddress();
        }
        if (maxEthPerBuyback_ == 0) revert ZeroAmount();
        if (burnMode_ > BURN_MODE_DEAD) revert InvalidBurnMode(burnMode_);
        token = IBurnableToken(token_);
        adapter = ISwapAdapter(adapter_);
        maxEthPerBuyback = maxEthPerBuyback_;
        minInterval = minInterval_;
        burnMode = burnMode_;
        keeper = keeper_;
        emit KeeperSet(keeper_);
    }

    /// @notice Tip the relay jar, optionally naming the vault account the tip is for (0 = none).
    function tip(address forAccount) external payable {
        _tip(forAccount);
    }

    receive() external payable {
        _tip(address(0));
    }

    function _tip(address forAccount) internal {
        if (msg.value == 0) revert ZeroAmount();
        emit Tipped(msg.sender, forAccount, msg.value);
    }

    /// @notice Keeper only. Sends `ethIn` ETH into the adapter's swap (recipient = this), measures the tokens that
    ///         actually arrived and burns all of them. Reverts if fewer than `minOut` (or zero) tokens arrive,
    ///         whatever the adapter returns.
    function buybackAndBurn(uint256 ethIn, uint256 minOut) external {
        if (msg.sender != keeper) revert NotKeeper();
        if (ethIn == 0) revert ZeroAmount();
        if (ethIn > maxEthPerBuyback) revert AmountTooLarge(ethIn, maxEthPerBuyback);
        if (ethIn > address(this).balance) revert InsufficientBalance(ethIn, address(this).balance);
        uint256 last = lastBuybackAt;
        if (last != 0 && block.timestamp < last + minInterval) revert TooSoon(last + minInterval);
        lastBuybackAt = uint64(block.timestamp);

        uint256 before = token.balanceOf(address(this));
        adapter.swapExactETHForToken{value: ethIn}(address(token), minOut, address(this));
        uint256 out = token.balanceOf(address(this)) - before;
        if (out < minOut || out == 0) revert InsufficientOutput(out, minOut);
        totalBurned += out;
        emit BuybackBurned(ethIn, out, minOut);
        if (burnMode == BURN_MODE_BURN) token.burn(out);
        else token.safeTransfer(DEAD, out);
    }

    /// @notice Keeper only: hand the keeper role to `newKeeper` (non zero).
    function setKeeper(address newKeeper) external {
        if (msg.sender != keeper) revert NotKeeper();
        if (newKeeper == address(0)) revert ZeroAddress();
        keeper = newKeeper;
        emit KeeperSet(newKeeper);
    }
}
