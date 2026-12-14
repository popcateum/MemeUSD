// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title MemeUSD (MUSD)
 * @notice Permissionless 1:1 native-token-backed ERC20 meme dollar.
 *         - Name: MemeUSD
 *         - Symbol: MUSD
 *         - Decimals: 18
 *         - Max Supply: Unlimited
 *         - Mint rule: Deposit 1 native token (1e18 wei) -> Mint 1 MUSD (1e18 units)
 *         - Redeem rule: Burn 1 MUSD (1e18 units) -> Withdraw 1 native token (1e18 wei)
 */
contract MemeUSD is ERC20, ERC20Permit, ReentrancyGuard {
    error ZeroAmount();
    error ZeroAddress();
    error NativeTransferFailed();

    event Minted(address indexed payer, address indexed recipient, uint256 amount);
    event Redeemed(address indexed burner, address indexed recipient, uint256 amount);

    constructor() ERC20("MemeUSD", "MUSD") ERC20Permit("MemeUSD") {}

    /**
     * @notice Deposit native token and mint an equal 1:1 amount of MUSD to caller.
     */
    function mint() external payable returns (uint256 amount) {
        return _mintWithNative(msg.sender);
    }

    /**
     * @notice Alias for WETH/WPOP-style interfaces: deposit native token to mint MUSD 1:1.
     */
    function deposit() external payable returns (uint256 amount) {
        return _mintWithNative(msg.sender);
    }

    /**
     * @notice Deposit native token and mint an equal 1:1 amount of MUSD to `recipient`.
     */
    function mintTo(address recipient) external payable returns (uint256 amount) {
        if (recipient == address(0)) revert ZeroAddress();
        return _mintWithNative(recipient);
    }

    /**
     * @notice Burn `amount` of caller's MUSD and return `amount` of native token 1:1.
     */
    function withdraw(uint256 amount) external nonReentrant {
        _redeemTo(payable(msg.sender), amount);
    }

    /**
     * @notice Burn `amount` of caller's MUSD and send `amount` of native token 1:1 to `recipient`.
     */
    function withdrawTo(address payable recipient, uint256 amount) external nonReentrant {
        if (recipient == address(0)) revert ZeroAddress();
        _redeemTo(recipient, amount);
    }

    /**
     * @notice Total native token backing currently held by the contract.
     */
    function totalBacking() external view returns (uint256) {
        return address(this).balance;
    }

    /**
     * @notice Sending native token directly to the contract mints MUSD 1:1 to the sender.
     */
    receive() external payable {
        _mintWithNative(msg.sender);
    }

    function _mintWithNative(address recipient) internal returns (uint256 amount) {
        amount = msg.value;
        if (amount == 0) revert ZeroAmount();

        _mint(recipient, amount);
        emit Minted(msg.sender, recipient, amount);
    }

    function _redeemTo(address payable recipient, uint256 amount) internal {
        if (amount == 0) revert ZeroAmount();

        _burn(msg.sender, amount);
        emit Redeemed(msg.sender, recipient, amount);

        (bool ok, ) = recipient.call{value: amount}("");
        if (!ok) revert NativeTransferFailed();
    }
}
