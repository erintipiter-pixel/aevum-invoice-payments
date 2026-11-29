// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Checkout} from "./Checkout.sol";

/// @title InvoicePayments
/// @notice Invoice-bound stablecoin payments on top of the starter-kit {Checkout}.
/// @dev Security model:
///      The raw {Checkout} contract deliberately does NOT validate price or payer: it accepts
///      any payment for any `orderId`, records `{payer, paidAt, amount}`, and forwards the funds
///      to its merchant. This contract is the layer that enforces the invoice binding.
///      It deploys its own {Checkout} in its constructor with `merchant == address(this)`, so
///      every payment for an invoice id first lands HERE, never directly with the recipient.
///
///      An invoice binds exactly three things: the designated `payer`, the exact `amount`, and
///      the `deadline` (compared against the payment's `paidAt` timestamp). Only when a recorded
///      payment matches all three does {settleInvoice} forward the funds to the invoice
///      `recipient`. Funds from a non-matching payment (wrong payer, wrong amount, or paid too
///      late) can NEVER be forwarded to the recipient: the only exit for them is
///      {refundInvoice}, which returns the actually-paid amount to the ACTUAL payer recorded by
///      Checkout — not to the designated payer, and never to the recipient or the creator.
///      A fully matching payment cannot be refunded; it must be settled. Each invoice reaches a
///      final state (`Paid` or `Refunded`) exactly once.
contract InvoicePayments {
    using SafeERC20 for IERC20;

    enum Status {
        Unpaid,
        Paid,
        Refunded
    }

    struct Invoice {
        address creator;
        address payer;
        address recipient;
        uint256 amount;
        uint64 deadline;
        string memo;
        Status status;
    }

    /// @notice The ERC-20 token all invoices are denominated in (tUSD8 on Aevum testnet).
    IERC20 public immutable token;

    /// @notice The dedicated {Checkout} owned by this contract; its merchant is this contract.
    Checkout public immutable checkout;

    /// @notice Number of invoices created so far; also the nonce inside each invoice id.
    uint256 public invoiceCount;

    mapping(bytes32 invoiceId => Invoice) private _invoices;

    event InvoiceCreated(
        bytes32 indexed invoiceId, address payer, address recipient, uint256 amount, uint64 deadline, string memo
    );
    event InvoiceSettled(bytes32 indexed invoiceId, address recipient, uint256 amount);
    event InvoiceRefunded(bytes32 indexed invoiceId, address payer, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error InvalidDeadline();
    error AlreadyFinal(bytes32 invoiceId);
    error NotPaid(bytes32 invoiceId);
    error PayerMismatch(bytes32 invoiceId);
    error AmountMismatch(bytes32 invoiceId);
    error PaidTooLate(bytes32 invoiceId);
    error PaymentMatchesInvoice(bytes32 invoiceId);

    /// @param token_ The token invoices are paid in. The {Checkout} is deployed here with
    ///        `merchant = address(this)` so payments are held by this contract until the
    ///        invoice binding has been verified (settle) or rejected (refund).
    constructor(address token_) {
        if (token_ == address(0)) revert ZeroAddress();
        token = IERC20(token_);
        checkout = new Checkout(IERC20(token_), address(this));
    }

    /// @notice Create an invoice binding a designated payer, an exact amount, and a deadline.
    /// @dev The invoice id is `keccak256(abi.encode(address(this), invoiceCount++))`: unique per
    ///      contract and unpredictable enough that a payer cannot pre-pay a future invoice id
    ///      before it exists in any meaningful way (a pre-payment would still have to match the
    ///      payer, amount, and deadline checks at settle time to ever reach the recipient).
    /// @return invoiceId The id the payer must use as the Checkout `orderId`.
    function createInvoice(address payer, address recipient, uint256 amount, uint64 deadline, string calldata memo)
        external
        returns (bytes32 invoiceId)
    {
        if (payer == address(0) || recipient == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (deadline <= block.timestamp) revert InvalidDeadline();

        invoiceId = keccak256(abi.encode(address(this), invoiceCount++));
        _invoices[invoiceId] = Invoice({
            creator: msg.sender,
            payer: payer,
            recipient: recipient,
            amount: amount,
            deadline: deadline,
            memo: memo,
            status: Status.Unpaid
        });
        emit InvoiceCreated(invoiceId, payer, recipient, amount, deadline, memo);
    }

    /// @notice Settle an invoice whose recorded Checkout payment matches it exactly.
    /// @dev Reverts with a specific error per failed condition: {NotPaid} when no payment was
    ///      recorded, {PayerMismatch} when someone other than the designated payer paid,
    ///      {AmountMismatch} when the paid amount differs from the invoice amount, and
    ///      {PaidTooLate} when the payment's `paidAt` is after the invoice deadline.
    ///      On success the exact invoice amount is forwarded to the recipient. Because the
    ///      payment amount was verified equal to the invoice amount, this contract's balance
    ///      returns to what it was before the payment.
    function settleInvoice(bytes32 invoiceId) external {
        Invoice storage invoice = _invoices[invoiceId];
        if (invoice.status != Status.Unpaid) revert AlreadyFinal(invoiceId);

        Checkout.Payment memory payment = checkout.paymentOf(invoiceId);
        if (payment.amount == 0) revert NotPaid(invoiceId);
        if (payment.payer != invoice.payer) revert PayerMismatch(invoiceId);
        if (payment.amount != invoice.amount) revert AmountMismatch(invoiceId);
        if (payment.paidAt > invoice.deadline) revert PaidTooLate(invoiceId);

        invoice.status = Status.Paid;
        token.safeTransfer(invoice.recipient, invoice.amount);
        emit InvoiceSettled(invoiceId, invoice.recipient, invoice.amount);
    }

    /// @notice Refund a non-matching payment back to its actual payer.
    /// @dev Only callable while the invoice is `Unpaid` and a payment exists that fails at
    ///      least one binding check (wrong payer, wrong amount, or paid too late). The refund
    ///      always goes to `payment.payer` — the address that actually paid — for
    ///      `payment.amount` — the amount actually paid — regardless of what the invoice says.
    ///      A fully matching payment reverts with {PaymentMatchesInvoice}: it must be settled,
    ///      not refunded, so a creator/recipient can never divert a valid payment.
    function refundInvoice(bytes32 invoiceId) external {
        Invoice storage invoice = _invoices[invoiceId];
        if (invoice.status != Status.Unpaid) revert AlreadyFinal(invoiceId);

        Checkout.Payment memory payment = checkout.paymentOf(invoiceId);
        if (payment.amount == 0) revert NotPaid(invoiceId);
        bool matches = payment.payer == invoice.payer && payment.amount == invoice.amount
            && payment.paidAt <= invoice.deadline;
        if (matches) revert PaymentMatchesInvoice(invoiceId);

        invoice.status = Status.Refunded;
        token.safeTransfer(payment.payer, payment.amount);
        emit InvoiceRefunded(invoiceId, payment.payer, payment.amount);
    }

    /// @notice The full stored invoice for `invoiceId`.
    function getInvoice(bytes32 invoiceId) external view returns (Invoice memory) {
        return _invoices[invoiceId];
    }

    /// @notice Display status for UIs: 0=Unpaid, 1=Paid, 2=Expired, 3=Refunded.
    /// @dev "Expired" is a derived state, never stored: an invoice still `Unpaid` whose
    ///      deadline has passed. Note a payment made before the deadline can still be settled
    ///      after it (the check is on `paidAt`, not on the settle time); a payment made after
    ///      the deadline can only be refunded.
    function displayStatus(bytes32 invoiceId) external view returns (uint8) {
        Invoice storage invoice = _invoices[invoiceId];
        if (invoice.status == Status.Paid) return 1;
        if (invoice.status == Status.Refunded) return 3;
        if (block.timestamp > invoice.deadline) return 2;
        return 0;
    }
}
