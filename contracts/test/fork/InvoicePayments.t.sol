// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Checkout} from "../../src/Checkout.sol";
import {InvoicePayments} from "../../src/InvoicePayments.sol";
import {Signing} from "../Signing.sol";

interface ITUSD8 is IERC20 {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function authorizationState(address, bytes32) external view returns (bool);
}

/// @notice InvoicePayments against the REAL tUSD8 on a local fork of Aevum testnet.
///         Funding uses forge's `deal` cheatcode (same pattern as AevumFork.t.sol) — fork only,
///         no real funds. Payments use EIP-3009 `payWithAuthorization` signed off-chain and
///         submitted by a relayer, exactly like the kit's fork test.
///         Run with: make test-fork
contract InvoicePaymentsForkTest is Test {
    ITUSD8 constant TUSD8 = ITUSD8(0x456569838f1d43009A91ebA4263147Afd7233483);
    uint256 constant AMOUNT = 5e6; // 5 tUSD8
    uint256 constant FUNDS = 100e6;

    InvoicePayments invoices;
    Checkout checkout;

    address payer;
    uint256 payerKey;
    address other;
    uint256 otherKey;
    address recipient = makeAddr("recipient");
    address relayer = makeAddr("relayer");
    address creator = makeAddr("creator");

    function setUp() public {
        (payer, payerKey) = makeAddrAndKey("payer");
        (other, otherKey) = makeAddrAndKey("other");
        invoices = new InvoicePayments(address(TUSD8));
        checkout = invoices.checkout();
        deal(address(TUSD8), payer, FUNDS);
        deal(address(TUSD8), other, FUNDS);
    }

    // ---------- helpers ----------

    function _create(address designatedPayer, uint256 amount, uint64 deadline) internal returns (bytes32 id) {
        vm.prank(creator);
        id = invoices.createInvoice(designatedPayer, recipient, amount, deadline, "INV-test");
    }

    function _payWithAuth(address from, uint256 fromKey, bytes32 invoiceId, uint256 value, uint256 validBefore)
        internal
    {
        Signing.Auth memory a = Signing.Auth({
            from: from,
            to: address(checkout),
            value: value,
            validAfter: 0,
            validBefore: validBefore,
            nonce: checkout.authorizationNonce(invoiceId)
        });
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(vm, fromKey, TUSD8.DOMAIN_SEPARATOR(), a);
        vm.prank(relayer);
        checkout.payWithAuthorization(invoiceId, from, value, 0, validBefore, v, r, s);
    }

    function _status(bytes32 id) internal view returns (InvoicePayments.Status) {
        return invoices.getInvoice(id).status;
    }

    // ---------- (a) correct payment settles ----------

    function test_a_correctPayment_settlesToRecipient() public {
        uint64 deadline = uint64(block.timestamp + 1 hours);
        bytes32 id = _create(payer, AMOUNT, deadline);
        assertEq(invoices.displayStatus(id), 0); // Unpaid

        _payWithAuth(payer, payerKey, id, AMOUNT, deadline);
        // Funds are held by InvoicePayments (Checkout's merchant), not yet by the recipient.
        assertEq(TUSD8.balanceOf(address(invoices)), AMOUNT);
        assertEq(TUSD8.balanceOf(recipient), 0);

        invoices.settleInvoice(id);

        assertEq(uint8(_status(id)), uint8(InvoicePayments.Status.Paid));
        assertEq(invoices.displayStatus(id), 1); // Paid
        assertEq(TUSD8.balanceOf(recipient), AMOUNT);
        assertEq(TUSD8.balanceOf(address(invoices)), 0);
        assertEq(TUSD8.balanceOf(payer), FUNDS - AMOUNT);
    }

    // ---------- (b) wrong amount: settle reverts, refund returns exact paid amount ----------

    function test_b_wrongAmount_settleReverts_refundReturnsPaidAmount() public {
        uint64 deadline = uint64(block.timestamp + 1 hours);
        bytes32 id = _create(payer, AMOUNT, deadline);
        uint256 wrongAmount = AMOUNT - 1e6;

        _payWithAuth(payer, payerKey, id, wrongAmount, deadline);
        assertEq(TUSD8.balanceOf(address(invoices)), wrongAmount);

        vm.expectRevert(abi.encodeWithSelector(InvoicePayments.AmountMismatch.selector, id));
        invoices.settleInvoice(id);

        invoices.refundInvoice(id);

        assertEq(uint8(_status(id)), uint8(InvoicePayments.Status.Refunded));
        assertEq(invoices.displayStatus(id), 3); // Refunded
        assertEq(TUSD8.balanceOf(payer), FUNDS); // fully restored
        assertEq(TUSD8.balanceOf(address(invoices)), 0);
        assertEq(TUSD8.balanceOf(recipient), 0);
    }

    // ---------- (c) wrong payer: settle reverts, refund goes to the ACTUAL payer ----------

    function test_c_wrongPayer_settleReverts_refundReturnsToActualPayer() public {
        uint64 deadline = uint64(block.timestamp + 1 hours);
        bytes32 id = _create(payer, AMOUNT, deadline);

        // `other` pays an invoice designated for `payer`.
        _payWithAuth(other, otherKey, id, AMOUNT, deadline);
        assertEq(TUSD8.balanceOf(address(invoices)), AMOUNT);

        vm.expectRevert(abi.encodeWithSelector(InvoicePayments.PayerMismatch.selector, id));
        invoices.settleInvoice(id);

        invoices.refundInvoice(id);

        assertEq(uint8(_status(id)), uint8(InvoicePayments.Status.Refunded));
        assertEq(invoices.displayStatus(id), 3); // Refunded
        assertEq(TUSD8.balanceOf(other), FUNDS); // actual payer fully restored
        assertEq(TUSD8.balanceOf(payer), FUNDS); // designated payer untouched
        assertEq(TUSD8.balanceOf(address(invoices)), 0);
        assertEq(TUSD8.balanceOf(recipient), 0);
    }

    // ---------- (d) double payment: Checkout rejects the second payment ----------

    function test_d_doublePayment_secondPaymentRejectedByCheckout() public {
        uint64 deadline = uint64(block.timestamp + 1 hours);
        bytes32 id = _create(payer, AMOUNT, deadline);

        _payWithAuth(payer, payerKey, id, AMOUNT, deadline);
        assertTrue(checkout.isPaid(id));

        // Second payment attempt for the same orderId — Checkout reverts AlreadyPaid before
        // any token movement (its _record runs before the EIP-3009 transfer).
        Signing.Auth memory a = Signing.Auth({
            from: payer,
            to: address(checkout),
            value: AMOUNT,
            validAfter: 0,
            validBefore: deadline,
            nonce: checkout.authorizationNonce(id)
        });
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(vm, payerKey, TUSD8.DOMAIN_SEPARATOR(), a);
        vm.expectRevert(abi.encodeWithSelector(Checkout.AlreadyPaid.selector, id));
        checkout.payWithAuthorization(id, payer, AMOUNT, 0, deadline, v, r, s);

        // Exactly one payment was recorded and held; the invoice still settles cleanly once.
        assertEq(TUSD8.balanceOf(address(invoices)), AMOUNT);
        assertEq(TUSD8.balanceOf(payer), FUNDS - AMOUNT);
        invoices.settleInvoice(id);
        assertEq(uint8(_status(id)), uint8(InvoicePayments.Status.Paid));
        assertEq(TUSD8.balanceOf(recipient), AMOUNT);
        assertEq(TUSD8.balanceOf(address(invoices)), 0);
    }

    // ---------- (e) paid after deadline: settle reverts PaidTooLate, refund returns funds ----------

    function test_e_paidAfterDeadline_settleReverts_refundReturnsFunds() public {
        uint64 deadline = uint64(block.timestamp + 1 hours);
        bytes32 id = _create(payer, AMOUNT, deadline);

        // Warp past the invoice deadline BEFORE paying. The EIP-3009 authorization itself stays
        // valid longer (validBefore is independent of the invoice deadline), so the payment is
        // recorded — but with paidAt > deadline.
        vm.warp(block.timestamp + 2 hours);
        assertEq(invoices.displayStatus(id), 2); // Expired (derived, still stored Unpaid)
        uint256 authValidBefore = block.timestamp + 1 hours;
        _payWithAuth(payer, payerKey, id, AMOUNT, authValidBefore);
        assertEq(checkout.paymentOf(id).paidAt, block.timestamp);
        assertGt(checkout.paymentOf(id).paidAt, deadline);
        assertEq(TUSD8.balanceOf(address(invoices)), AMOUNT);

        vm.expectRevert(abi.encodeWithSelector(InvoicePayments.PaidTooLate.selector, id));
        invoices.settleInvoice(id);

        invoices.refundInvoice(id);

        assertEq(uint8(_status(id)), uint8(InvoicePayments.Status.Refunded));
        assertEq(invoices.displayStatus(id), 3); // Refunded
        assertEq(TUSD8.balanceOf(payer), FUNDS); // fully restored
        assertEq(TUSD8.balanceOf(address(invoices)), 0);
        assertEq(TUSD8.balanceOf(recipient), 0);
    }
}
