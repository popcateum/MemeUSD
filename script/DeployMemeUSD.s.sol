// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MemeUSD} from "../contracts/MemeUSD.sol";

interface Vm {
    function startBroadcast() external;
    function stopBroadcast() external;
}

/**
 * @title DeployMemeUSD
 * @notice Foundry deployment script for MemeUSD (MUSD).
 *         Can be run via `npm run deploy:foundry` or directly with `npx forge script`:
 *         npx forge script script/DeployMemeUSD.s.sol:DeployMemeUSD --rpc-url <RPC_URL> --private-key <KEY> --broadcast
 */
contract DeployMemeUSD {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    event DeployedMemeUSD(address indexed contractAddress, string name, string symbol, uint8 decimals);

    function run() external returns (MemeUSD token) {
        vm.startBroadcast();
        token = new MemeUSD();
        vm.stopBroadcast();

        require(keccak256(bytes(token.name())) == keccak256(bytes("MemeUSD")), "Invalid token name");
        require(keccak256(bytes(token.symbol())) == keccak256(bytes("MUSD")), "Invalid token symbol");
        require(token.decimals() == 18, "Invalid token decimals");

        emit DeployedMemeUSD(address(token), token.name(), token.symbol(), token.decimals());
    }
}
