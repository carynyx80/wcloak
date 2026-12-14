// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title ISwapRouter02 (subset)
/// @notice Uniswap V3 SwapRouter02 `exactInputSingle`. SwapRouter02's params struct has no deadline field
///         (unlike the original SwapRouter).
interface ISwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}
