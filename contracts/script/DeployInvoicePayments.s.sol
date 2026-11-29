// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {InvoicePayments} from "../src/InvoicePayments.sol";

/// @notice Deploys InvoicePayments (which deploys its own Checkout with merchant = itself).
///   TOKEN (optional env) is the payment token; defaults to the real tUSD8 on Aevum testnet.
///   Works on a local fork with `--unlocked --sender <impersonated address>` and on the real
///   Aevum testnet with a keystore account (`--account <name> --legacy`), run by the coordinator.
///
///   forge script script/DeployInvoicePayments.s.sol --rpc-url <fork> --broadcast --unlocked --sender <addr>
///   TOKEN=0x... forge script script/DeployInvoicePayments.s.sol --rpc-url aevum --broadcast --legacy --account <name>
contract DeployInvoicePayments is Script {
    address constant AEVUM_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    function run() external returns (InvoicePayments invoicePayments) {
        address token = vm.envOr("TOKEN", AEVUM_TUSD8);
        require(token != address(0), "TOKEN is the zero address");
        require(token.code.length > 0, "TOKEN has no code on this chain. Check the RPC / TOKEN env.");

        vm.startBroadcast();
        invoicePayments = new InvoicePayments(token);
        vm.stopBroadcast();

        console.log("chainId          ", block.chainid);
        console.log("token            ", token);
        console.log("InvoicePayments  ", address(invoicePayments));
        console.log("Checkout         ", address(invoicePayments.checkout()));
    }
}
