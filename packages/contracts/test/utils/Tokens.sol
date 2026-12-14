// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// TEST ONLY: adversarial and edge-case tokens / recipients for the vault suites.

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockERC20 is ERC20 {
    constructor(string memory n) ERC20(n, n) {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @notice Charges `feeBps` on every transfer (burned). feeBps = 10000 means nothing arrives.
contract FeeOnTransferToken is ERC20 {
    uint256 public feeBps;

    constructor(uint256 feeBps_) ERC20("FEE", "FEE") {
        feeBps = feeBps_;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 fee = value * feeBps / 10000;
            super._update(from, address(0), fee);
            super._update(from, to, value - fee);
        } else {
            super._update(from, to, value);
        }
    }
}

/// @notice USDT-style: transfer / transferFrom return nothing.
contract NoReturnToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address s, uint256 a) external {
        allowance[msg.sender][s] = a;
    }

    function transfer(address to, uint256 a) external {
        require(balanceOf[msg.sender] >= a, "bal");
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
    }

    function transferFrom(address from, address to, uint256 a) external {
        require(allowance[from][msg.sender] >= a, "allow");
        require(balanceOf[from] >= a, "bal");
        allowance[from][msg.sender] -= a;
        balanceOf[from] -= a;
        balanceOf[to] += a;
    }
}

/// @notice Transfers out of the holder can be switched to revert, or to return false.
contract BrokenToken is ERC20 {
    bool public revertOnTransfer;
    bool public returnFalse;

    constructor() ERC20("BRK", "BRK") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setMode(bool revert_, bool false_) external {
        revertOnTransfer = revert_;
        returnFalse = false_;
    }

    function transfer(address to, uint256 value) public override returns (bool) {
        require(!revertOnTransfer, "BrokenToken: transfer disabled");
        if (returnFalse) return false;
        return super.transfer(to, value);
    }
}

/// @notice Calls back into a target with arbitrary calldata from inside transfer / transferFrom.
contract ReentrantToken is ERC20 {
    address public target;
    bytes public payload;
    bool public lastOk;
    bytes public lastRet;

    constructor() ERC20("RE", "RE") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(address target_, bytes calldata payload_) external {
        target = target_;
        payload = payload_;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (target != address(0) && from != address(0) && to != address(0)) {
            address t = target;
            target = address(0);
            (lastOk, lastRet) = t.call(payload);
        }
    }
}

/// @notice ETH recipient that re-enters a target on receive.
contract ReentrantReceiver {
    address public target;
    bytes public payload;
    bool public lastOk;
    bytes public lastRet;

    function arm(address target_, bytes calldata payload_) external {
        target = target_;
        payload = payload_;
    }

    function exec(address to, uint256 value, bytes calldata data) external returns (bytes memory) {
        (bool ok, bytes memory ret) = to.call{value: value}(data);
        if (!ok) {
            assembly {
                revert(add(ret, 0x20), mload(ret))
            }
        }
        return ret;
    }

    receive() external payable {
        if (target != address(0)) {
            address t = target;
            target = address(0);
            (lastOk, lastRet) = t.call(payload);
        }
    }
}

contract RejectingReceiver {
    receive() external payable {
        revert("no ETH");
    }
}

/// @notice Forces ETH into a contract without calling it (selfdestruct in the constructor).
contract ForceSend {
    constructor(address payable to) payable {
        selfdestruct(to);
    }
}
