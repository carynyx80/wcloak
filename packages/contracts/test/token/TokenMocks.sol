// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// TEST ONLY: mocks for the $QCLOAK credits / tip jar suites.

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ISwapRouter02} from "../../src/token/adapters/ISwapRouter02.sol";

/// @notice A launched token without `burn()` (forces burnMode 1, the dead address path).
contract NoBurnToken is ERC20 {
    constructor(address to, uint256 supply) ERC20("NoBurn", "NOBURN") {
        _mint(to, supply);
    }
}

/// @notice Minimal WETH9: deposit mints 1:1, ERC-20 otherwise. No withdraw needed by the tip jar.
contract MockWETH is ERC20 {
    constructor() ERC20("Wrapped Ether", "WETH") {}

    function deposit() external payable {
        _mint(msg.sender, msg.value);
    }
}

/// @notice SwapRouter02 stand-in. Pulls `amountIn` of tokenIn from the caller and pays `amountIn * num / den`
///         of tokenOut (from its own inventory) to `recipient`. Behaves like the real router (reverts with
///         "Too little received") unless a misbehaviour mode is set.
contract MockSwapRouter is ISwapRouter02 {
    enum Mode {
        Honest,
        IgnoreMinOut, // pays below amountOutMinimum without reverting
        PayElsewhere, // pays a third party instead of `recipient`
        Reenter, // calls back into the tip jar before paying
        Revert // reverts outright
    }

    uint256 public num = 1000;
    uint256 public den = 1;
    Mode public mode;
    address public elsewhere = address(0xBEEF);
    address public reenterTarget;
    bytes public reenterData;
    bool public reenterOk;
    bytes public reenterRet;

    uint256 public calls;
    ExactInputSingleParams internal _last;
    uint256 public lastMsgValue;

    function setRate(uint256 n, uint256 d) external {
        num = n;
        den = d;
    }

    function setMode(Mode m) external {
        mode = m;
    }

    function setReenter(address target, bytes calldata data) external {
        reenterTarget = target;
        reenterData = data;
    }

    function last() external view returns (ExactInputSingleParams memory) {
        return _last;
    }

    function quote(uint256 amountIn) public view returns (uint256) {
        return amountIn * num / den;
    }

    function exactInputSingle(ExactInputSingleParams calldata p) external payable returns (uint256 amountOut) {
        calls++;
        _last = p;
        lastMsgValue = msg.value;
        if (mode == Mode.Revert) revert("router down");
        IERC20(p.tokenIn).transferFrom(msg.sender, address(this), p.amountIn);
        amountOut = quote(p.amountIn);
        if (mode == Mode.Reenter) {
            (reenterOk, reenterRet) = reenterTarget.call(reenterData);
        }
        if (mode == Mode.Honest || mode == Mode.Reenter) {
            require(amountOut >= p.amountOutMinimum, "Too little received");
        }
        address to = mode == Mode.PayElsewhere ? elsewhere : p.recipient;
        IERC20(p.tokenOut).transfer(to, amountOut);
    }
}
