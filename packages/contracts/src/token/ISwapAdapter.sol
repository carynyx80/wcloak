// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title ISwapAdapter
/// @notice Venue adapter used by QcloakTipJar: swaps all of `msg.value` ETH for `token` and sends the output to
///         `recipient`, reverting if fewer than `minOut` tokens are paid out. One adapter per venue (Uniswap V3 now;
///         V4 or a bonding curve later) so the jar never changes.
interface ISwapAdapter {
    function swapExactETHForToken(address token, uint256 minOut, address recipient)
        external
        payable
        returns (uint256 out);
}
