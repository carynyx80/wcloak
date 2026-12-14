// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IBurnableToken} from "./IBurnableToken.sol";

/// @title QcloakCredits
/// @notice Prepaid service credits paid in $QCLOAK. Every token paid is burned in the same call (burnMode 0:
///         `burn()`; burnMode 1: sent to 0x...dEaD), so the contract never holds a balance. No refunds, no
///         withdraw. Products: 1 = EXIT_WATCH, 2 = RELAY_PRIORITY, 3 = SCAN_WATCH_SLOT; one unit = 30 days.
///         The vault never references this contract.
contract QcloakCredits {
    using SafeERC20 for IBurnableToken;

    uint64 public constant UNIT = 30 days;
    uint8 public constant EXIT_WATCH = 1;
    uint8 public constant RELAY_PRIORITY = 2;
    uint8 public constant SCAN_WATCH_SLOT = 3;
    uint8 public constant BURN_MODE_BURN = 0;
    uint8 public constant BURN_MODE_DEAD = 1;
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    IBurnableToken public immutable token;
    uint8 public immutable burnMode;

    address public owner;
    address public pendingOwner;
    uint256 public totalBurned;

    mapping(uint8 => uint256) internal _price;
    mapping(address => mapping(uint8 => uint64)) internal _paidUntil;

    event PriceSet(uint8 indexed product, uint256 pricePerUnit);
    event CreditsPurchased(
        address indexed buyer,
        address indexed beneficiary,
        uint8 indexed product,
        uint32 units,
        uint256 amount,
        uint64 validFrom,
        uint64 validUntil
    );
    event OwnerTransferStarted(address indexed to);
    event OwnerTransferred(address indexed from, address indexed to);

    error UnknownProduct(uint8 product);
    error ProductDisabled(uint8 product);
    error ZeroUnits();
    error ZeroAddress();
    error NotOwner();
    error NotPendingOwner();
    error InvalidBurnMode(uint8 burnMode);

    /// @param token_ the $QCLOAK token (immutable)
    /// @param owner_ may set prices (multisig in production)
    /// @param burnMode_ 0 = call `burn(amount)`; 1 = transfer to the dead address (token without `burn`)
    constructor(address token_, address owner_, uint8 burnMode_) {
        if (token_ == address(0) || owner_ == address(0)) revert ZeroAddress();
        if (burnMode_ > BURN_MODE_DEAD) revert InvalidBurnMode(burnMode_);
        token = IBurnableToken(token_);
        burnMode = burnMode_;
        owner = owner_;
        emit OwnerTransferred(address(0), owner_);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier knownProduct(uint8 product) {
        if (product == 0 || product > SCAN_WATCH_SLOT) revert UnknownProduct(product);
        _;
    }

    /// @notice Price per unit in token wei. 0 means the product is disabled.
    function priceOf(uint8 product) external view returns (uint256) {
        return _price[product];
    }

    /// @notice Owner only. `pricePerUnit = 0` disables the product.
    function setPrice(uint8 product, uint256 pricePerUnit) external onlyOwner knownProduct(product) {
        _price[product] = pricePerUnit;
        emit PriceSet(product, pricePerUnit);
    }

    /// @notice Pays `priceOf(product) * units` from the caller (needs an ERC-20 approval), burns it and extends the
    ///         beneficiary's entitlement: validFrom = max(now, paidUntil), paidUntil = validFrom + units * UNIT.
    ///         Anyone may buy for any beneficiary.
    function buy(uint8 product, uint32 units, address beneficiary)
        external
        knownProduct(product)
        returns (uint64 validUntil)
    {
        uint256 price = _price[product];
        if (price == 0) revert ProductDisabled(product);
        if (units == 0) revert ZeroUnits();
        if (beneficiary == address(0)) revert ZeroAddress();

        uint256 amount = price * units;
        uint64 current = _paidUntil[beneficiary][product];
        uint64 validFrom = current > block.timestamp ? current : uint64(block.timestamp);
        validUntil = validFrom + uint64(units) * UNIT;

        _paidUntil[beneficiary][product] = validUntil;
        totalBurned += amount;
        emit CreditsPurchased(msg.sender, beneficiary, product, units, amount, validFrom, validUntil);

        token.safeTransferFrom(msg.sender, address(this), amount);
        if (burnMode == BURN_MODE_BURN) token.burn(amount);
        else token.safeTransfer(DEAD, amount);
    }

    /// @notice Entitlement end. Active iff `block.timestamp < paidUntil(account, product)`.
    function paidUntil(address account, uint8 product) external view returns (uint64) {
        return _paidUntil[account][product];
    }

    /// @notice Owner only; step one of two. `to = 0` cancels a pending transfer.
    function transferOwnership(address to) external onlyOwner {
        pendingOwner = to;
        emit OwnerTransferStarted(to);
    }

    /// @notice Pending owner only; step two of two.
    function acceptOwnership() external {
        address to = pendingOwner;
        if (msg.sender != to || to == address(0)) revert NotPendingOwner();
        address from = owner;
        owner = to;
        pendingOwner = address(0);
        emit OwnerTransferred(from, to);
    }
}
