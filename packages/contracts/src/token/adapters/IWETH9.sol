// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title IWETH9 (subset)
interface IWETH9 {
    function deposit() external payable;
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}
