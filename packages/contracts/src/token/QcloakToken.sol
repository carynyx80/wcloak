// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @title QcloakToken
/// @notice $QCLOAK, only used if the owner self launches. Not used on the Pons launch path (the Pons factory deploys
///         its own fixed supply ERC-20); kept for a self launch only.
///         Standard ERC-20 with burn: fixed supply minted once to `recipient`; no owner, no mint, no tax,
///         no blacklist, no pause. The vault never references this token.
contract QcloakToken is ERC20, ERC20Burnable {
    /// @param recipient receives the whole fixed supply (reverts with ERC20InvalidReceiver if zero)
    /// @param supply total supply in token wei (18 decimals)
    constructor(address recipient, uint256 supply) ERC20("Qcloak", "QCLOAK") {
        _mint(recipient, supply);
    }
}
