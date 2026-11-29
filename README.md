# Aevum Invoice Payments

Exact-amount stablecoin invoices on the Aevum testnet (chain 44005), paid in tUSD8
through the official QDay `Checkout` contract — with the price, payer and deadline
enforced on-chain, gasless payment via EIP-3009, and a public receipt for every
settled invoice.

Built for the **Aevum Builder Challenge #1** (track: Invoice Payments) on top of the
official `aevum-starter-kit` (MIT, PQA Labs).

## The problem

The kit's `Checkout` contract deliberately never decides the price: anyone can pay
any amount, from any address, for any `orderId`, and the first payment burns that
`orderId` forever (`AlreadyPaid`). That is a payment primitive, not an invoice.
A real invoice needs a binding: *this* payer owes *this exact amount* to *this
recipient* by *this deadline* — and anything else must not count as payment.

## How it works

`InvoicePayments` deploys its own `Checkout` instance with itself as merchant, and
is the single source of truth for what counts as a paid invoice:

1. **Create** — `createInvoice(payer, recipient, amount, deadline, memo)` records
   the binding on-chain and emits `InvoiceCreated`. The returned `invoiceId` is the
   `orderId` used with Checkout.
2. **Pay** — the designated payer signs an EIP-3009 `receiveWithAuthorization`
   (gasless; nonce = `Checkout.authorizationNonce(invoiceId)`) and anyone relays it
   through `Checkout.payWithAuthorization`. Funds land in `InvoicePayments` (the
   merchant), never directly at the recipient.
3. **Settle** — `settleInvoice(invoiceId)` (permissionless, deterministic) reads
   `Checkout.paymentOf(invoiceId)` and forwards the funds to the bound recipient
   **only if** payer, exact amount and `paidAt <= deadline` all match the binding.
   Emits `InvoiceSettled` — the public on-chain receipt.
4. **Refund** — if a payment exists but does not match the binding (wrong amount,
   wrong payer, or paid after the deadline), `refundInvoice(invoiceId)` returns the
   funds to the *actual* payer. Mismatched money can never reach the recipient and
   can never be kept by the contract.

Invoice status is public: `displayStatus` returns Unpaid / Paid / Expired /
Refunded, and the web app renders a public receipt page per invoice
(`/receipts/invoice/<invoiceId>` — no wallet needed).

## Security model — and its honest limits

- No admin keys, no owner, no upgradeability. `settle`/`refund` are permissionless
  but fully determined by on-chain payment data; nobody can redirect funds — money
  can only go to the bound recipient (on an exact match) or back to the actual
  payer (on any mismatch).
- **Residual weakness (documented, not hidden):** a third party can pay a wrong
  amount directly through Checkout for a live `invoiceId`. That payment can never
  settle to the recipient and is refundable to the payer via `refundInvoice`, but
  it does consume the `orderId` (Checkout rejects a second payment), so the
  creator must issue a fresh invoice for that debt. This is inherited from
  Checkout's one-payment-per-order design.
- tUSD8 is a testnet token with a master minter; token-level trust is out of scope.

## Deployment (Aevum testnet, chain 44005)

- **InvoicePayments:** `0x1969ac9a8d90c79C752DB2301cCedCB0570c208A`
- **Checkout** (merchant = InvoicePayments): `0x24270DAE8bCf125A93d60487D15eCa28B76B9B8b`
- **Deploy tx:** `0x1ff3f13e791b13d6ff266835c6f66f79199de42fc9c71ebbdbb7b6c4a26f885e`
- **tUSD8:** `0x456569838f1d43009A91ebA4263147Afd7233483`
- **Explorer:** https://explorer-test.qday.info
- **Source:** this repository (`contracts/src/InvoicePayments.sol`,
  `contracts/src/Checkout.sol` from the starter kit)

### On-chain demo activity (all settled, status = Paid)

- **Invoice 1** — `0x63cb6a48ebac35ee0b5f5c0e35f8586d1a6e7fd50c57f833e28860fccfd7db53`
  ("Demo invoice 001 - design services", 1 tUSD8, agent wallet → second wallet)
  create `0xcb4b9a4d561618cec7fbb4989dd2058eb466f810b97004dbd1539c11bdfbccb2` ·
  pay `0x7b9cd129b59a3217e26935953039e77afdedd62e36b09e3cb9a3e9a4a2d02fd3` ·
  settle `0x3a0089f5d6cb8e554517dadd42d37270dc09b5c03ea2cd34fb7b4c196f5b0ddb`
- **Invoice 2** — `0x8960f48a3963de0878871f8472771ef21ab7039526c11207c0dc33df9365b16a`
  ("Demo invoice 002 - consulting", 2 tUSD8, second wallet → agent wallet)
  create `0xbf28ec5e6ced75577a1a06b0a481840fb54738f7042f9a47613c10680dd8c2c3` ·
  pay `0x607b9739fc24c5c606b30bb4db8e9ebd8cb8bf6d05325a3e5ed9f05eeb756c8e` ·
  settle `0x3cf6332eac118b1e442ff419aab6bc00654311ed62d903293c38636e031dd014`

Open the web app (below), pick the Aevum testnet network, and paste either invoice
id on the Invoices page — or open its receipt page directly — to see the live
on-chain state and payment proof.

## Run it locally

```bash
git clone --recursive <this repo>   # submodules: forge-std + OpenZeppelin (see .gitmodules)
make install          # submodules + pnpm packages
make check            # forge build + Shanghai check + unit tests + fork tests + typecheck

# Web app against the live testnet deployment:
cp web/.env.example web/.env.local
#   set NEXT_PUBLIC_NETWORKS=aevum
#   set NEXT_PUBLIC_INVOICE_AEVUM=0x1969ac9a8d90c79C752DB2301cCedCB0570c208A
pnpm dev              # http://localhost:3000
```

Local fork flow (chain 440050) is also supported: `make fork`, deploy with
`contracts/script/DeployInvoicePayments.s.sol`, fund payers with `make deal`,
and set `NEXT_PUBLIC_INVOICE_FORK` instead.

## Tests

Fork tests (`contracts/test/fork/InvoicePayments.t.sol`) run against the real
tUSD8 on a fork of Aevum and cover: (a) exact payment settles and forwards funds,
(b) wrong amount cannot settle and refunds, (c) wrong payer cannot settle and
refunds, (d) double payment rejected by Checkout, (e) payment after the deadline
cannot settle and refunds. The kit's original tests also pass
(`make check`: 11 unit, 8 fork).

## License

MIT (starter kit and this project).
