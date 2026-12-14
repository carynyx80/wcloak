// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ISwapAdapter} from "../ISwapAdapter.sol";
import {ISwapRouter02} from "./ISwapRouter02.sol";
import {IWETH9} from "./IWETH9.sol";

/// @title UniswapV3Adapter
/// @notice ISwapAdapter for a Uniswap V3 WETH/token pool: wraps `msg.value` into WETH and calls SwapRouter02
///         `exactInputSingle` (WETH -> token, fee tier `poolFee`, recipient as given, no price limit).
///         Stateless and permissionless: it keeps no balance between calls and has no owner. WETH, router and fee
///         tier are immutable.
contract UniswapV3Adapter is ISwapAdapter {
    using SafeERC20 for IERC20;

    IWETH9 public immutable weth;
    ISwapRouter02 public immutable swapRouter;
    uint24 public immutable poolFee;

    error ZeroAddress();
    error ZeroAmount();

    constructor(address weth_, address swapRouter_, uint24 poolFee_) {
        if (weth_ == address(0) || swapRouter_ == address(0)) revert ZeroAddress();
        weth = IWETH9(weth_);
        swapRouter = ISwapRouter02(swapRouter_);
        poolFee = poolFee_;
    }

    /// @inheritdoc ISwapAdapter
    function swapExactETHForToken(address token, uint256 minOut, address recipient)
        external
        payable
        returns (uint256 out)
    {
        if (msg.value == 0) revert ZeroAmount();
        if (token == address(0) || recipient == address(0)) revert ZeroAddress();
        weth.deposit{value: msg.value}();
        IERC20(address(weth)).forceApprove(address(swapRouter), msg.value);
        out = swapRouter.exactInputSingle(
            ISwapRouter02.ExactInputSingleParams({
                tokenIn: address(weth),
                tokenOut: token,
                fee: poolFee,
                recipient: recipient,
                amountIn: msg.value,
                amountOutMinimum: minOut,
                sqrtPriceLimitX96: 0
            })
        );
        IERC20(address(weth)).forceApprove(address(swapRouter), 0);
    }
}
