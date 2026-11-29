"use client";
import { formatUnits, isHex, type Address, type Hex } from "viem";
import { useReadContract, useReadContracts } from "wagmi";
import { useNetwork } from "@/lib/network";
import { displayStatusLabel, invoiceCheckoutAbi, invoiceConfig, invoicePaymentsAbi } from "@/lib/config";

export interface InvoiceData {
  creator: Address; payer: Address; recipient: Address; amount: bigint; deadline: bigint; memo: string; status: number;
}

/** Reads InvoicePayments.checkout(), getInvoice(), displayStatus() and Checkout.paymentOf() for one invoice. Works without a wallet (public reads). */
export function useInvoice(invoiceId: string | undefined) {
  const { net } = useNetwork();
  const cfg = invoiceConfig(net);
  const valid = Boolean(invoiceId && isHex(invoiceId) && invoiceId.length === 66);
  const id = valid ? (invoiceId as Hex) : undefined;
  const addr = cfg.invoicePayments;

  const checkoutQ = useReadContract({ address: addr, abi: invoicePaymentsAbi, functionName: "checkout", chainId: net.chain.id, query: { enabled: Boolean(addr) } });
  const checkoutAddr = (checkoutQ.data as Address | undefined) ?? cfg.checkoutOverride;

  const reads = useReadContracts({
    contracts: addr && id ? [
      { address: addr, abi: invoicePaymentsAbi, functionName: "getInvoice", args: [id], chainId: net.chain.id },
      { address: addr, abi: invoicePaymentsAbi, functionName: "displayStatus", args: [id], chainId: net.chain.id },
    ] : [],
    query: { enabled: Boolean(addr && id) },
  });
  const raw = reads.data?.[0]?.result as unknown as
    | { creator: Address; payer: Address; recipient: Address; amount: bigint; deadline: bigint; memo: string; status: number }
    | [Address, Address, Address, bigint, bigint, string, number]
    | undefined;
  // viem decodes struct returns as a named-key object (not a positional array) — handle both shapes.
  const invoice: InvoiceData | undefined = !raw ? undefined
    : Array.isArray(raw)
      ? { creator: raw[0], payer: raw[1], recipient: raw[2], amount: raw[3], deadline: raw[4], memo: raw[5], status: Number(raw[6]) }
      : { creator: raw.creator, payer: raw.payer, recipient: raw.recipient, amount: raw.amount, deadline: raw.deadline, memo: raw.memo, status: Number(raw.status) };
  const display = displayStatusLabel(reads.data?.[1]?.result as number | undefined);

  const paymentQ = useReadContract({ address: checkoutAddr, abi: invoiceCheckoutAbi, functionName: "paymentOf", args: id ? [id] : undefined, chainId: net.chain.id, query: { enabled: Boolean(checkoutAddr && id) } });
  const praw = paymentQ.data as unknown;
  const payment: { payer: Address; paidAt: bigint; amount: bigint } | undefined = !praw ? undefined
    : Array.isArray(praw) ? { payer: praw[0] as Address, paidAt: praw[1] as bigint, amount: praw[2] as bigint }
    : { payer: (praw as { payer: Address }).payer, paidAt: (praw as { paidAt: bigint }).paidAt, amount: (praw as { amount: bigint }).amount };
  const hasPayment = Boolean(payment && payment.payer !== "0x0000000000000000000000000000000000000000" && payment.amount > 0n);
  const paymentMatches = Boolean(invoice && hasPayment && payment!.amount === invoice.amount && payment!.payer.toLowerCase() === invoice.payer.toLowerCase());

  return { net, cfg, valid, id, invoicePayments: addr, checkoutAddr, invoice, display, payment, hasPayment, paymentMatches,
    isLoading: reads.isLoading || checkoutQ.isLoading, isError: reads.isError, refetch: () => { void reads.refetch(); void paymentQ.refetch(); void checkoutQ.refetch(); },
    amountText: invoice ? formatUnits(invoice.amount, cfg.tusd8Decimals) : "—" };
}
