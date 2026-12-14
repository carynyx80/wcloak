// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title IBurnableToken
/// @notice ERC-20 with OpenZeppelin ERC20Burnable style `burn` / `burnFrom`. If the launched token lacks `burn`,
///         the credits and tip jar contracts are deployed with burnMode 1 and send tokens to the dead address.
interface IBurnableToken is IERC20 {
    function burn(uint256 amount) external;
    function burnFrom(address account, uint256 amount) external;
}
