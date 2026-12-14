// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MemeUSD} from "../contracts/MemeUSD.sol";
import {DeployMemeUSD} from "../script/DeployMemeUSD.s.sol";

interface Vm {
    function deal(address who, uint256 newBalance) external;
    function prank(address msgSender) external;
    function expectRevert(bytes4 revertData) external;
}

contract MemeUSDFoundryTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    MemeUSD private token;
    address private alice = address(0xA11CE);
    address private bob = address(0xB0B);

    function setUp() public {
        DeployMemeUSD deployer = new DeployMemeUSD();
        token = deployer.run();
        vm.deal(alice, 10_000 ether);
        vm.deal(bob, 10_000 ether);
    }

    function testDeployScriptMetadata() public view {
        require(keccak256(bytes(token.name())) == keccak256(bytes("MemeUSD")), "name mismatch");
        require(keccak256(bytes(token.symbol())) == keccak256(bytes("MUSD")), "symbol mismatch");
        require(token.decimals() == 18, "decimals mismatch");
        require(token.totalSupply() == 0, "initial supply not zero");
    }

    function testPermissionlessMintAndRedeem1To1() public {
        vm.prank(alice);
        uint256 minted = token.mint{value: 1 ether}();
        require(minted == 1 ether, "minted amount mismatch");
        require(token.balanceOf(alice) == 1 ether, "alice balance mismatch");
        require(token.totalBacking() == 1 ether, "backing mismatch");

        vm.prank(bob);
        token.mint{value: 500 ether}();
        require(token.totalSupply() == 501 ether, "total supply mismatch");

        uint256 aliceNativeBefore = alice.balance;
        vm.prank(alice);
        token.withdraw(1 ether);
        require(token.balanceOf(alice) == 0, "alice MUSD should be 0");
        require(alice.balance == aliceNativeBefore + 1 ether, "alice native refund mismatch");
    }

    function testRevertOnZeroMint() public {
        vm.prank(alice);
        vm.expectRevert(MemeUSD.ZeroAmount.selector);
        token.mint{value: 0}();
    }
}
