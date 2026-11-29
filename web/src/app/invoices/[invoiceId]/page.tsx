"use client";
import { addressUrl, authorizationWindow, checkoutTypedData, txUrl } from "@aevum-kit/aevum";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { formatUnits, parseSignature, type Hash } from "viem";
import { useAccount, useConfig } from "wagmi";
import { readContract, signTypedData, simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useInvoice } from "@/components/useInvoice";
import { useNetwork } from "@/lib/network";
import { explain } from "@/lib/errors";
import { invoiceCheckoutAbi, invoicePaymentsAbi, rememberInvoice, statusPillClass } from "@/lib/config";

export default function InvoiceDetailPage() {
  const params = useParams<{ invoiceId: string }>(); const invoiceId = params.invoiceId;
  const { net } = useNetwork(); const config = useConfig(); const { address, isConnected, chainId } = useAccount(); const onChain = isConnected && chainId === net.chain.id;
  const h = useInvoice(invoiceId); const inv = h.invoice;
  const [busy, setBusy] = useState(""); const [error, setError] = useState<string | null>(null); const [txHash, setTxHash] = useState<Hash | null>(null); const [doneMsg, setDoneMsg] = useState("");
  useEffect(() => { if (h.valid && invoiceId) rememberInvoice(invoiceId); }, [h.valid, invoiceId]);

  if (!h.valid) return <main className="shell"><h1>Invoice not found</h1><p className="lede">That invoice id isn&apos;t valid. Invoice ids are 32-byte hex values (0x + 64 characters).</p></main>;
  const isPayer = Boolean(address && inv && address.toLowerCase() === inv.payer.toLowerCase());
  const canPay = Boolean(inv && h.display === "Unpaid" && !h.hasPayment);
  const canSettle = Boolean(inv && h.hasPayment && h.paymentMatches && inv.status === 0);
  const canRefund = Boolean(inv && h.hasPayment && !h.paymentMatches && inv.status === 0);

  async function run(label: string, fn: () => Promise<Hash>) { setBusy(label); setError(null); setDoneMsg(""); try { const hash = await fn(); setTxHash(hash); const r = await waitForTransactionReceipt(config, { hash, chainId: net.chain.id }); if (r.status !== "success") throw new Error("Transaction reverted on chain."); setDoneMsg(`${label} confirmed in block ${r.blockNumber.toString()}.`); h.refetch(); } catch (e) { setError(explain(e)); } finally { setBusy(""); } }

  async function pay(): Promise<Hash> {
    if (!address || !h.checkoutAddr || !inv || !h.id || !h.cfg.invoicePayments) throw new Error("Connect the designated payer wallet first.");
    // 1) nonce bound to this invoice, from Checkout.authorizationNonce(invoiceId)
    const nonce = await readContract(config, { address: h.checkoutAddr, abi: invoiceCheckoutAbi, functionName: "authorizationNonce", args: [h.id], chainId: net.chain.id });
    const { validAfter, validBefore } = authorizationWindow(600);
    // 2) payer signs EIP-3009 ReceiveWithAuthorization (to = Checkout, domain tUSD8/"2") — kit helper, same pattern as checkout page
    const signature = await signTypedData(config, { account: address, ...checkoutTypedData(net.chain.id, h.cfg.tusd8, { from: address, to: h.checkoutAddr, value: inv.amount, validAfter, validBefore, nonce: nonce as `0x${string}` }) });
    const { v, r, s, yParity } = parseSignature(signature); const vNum = v !== undefined ? Number(v) : 27 + (yParity ?? 0);
    // 3) submit payWithAuthorization directly from the payer wallet (simulate first)
    const { request } = await simulateContract(config, { account: address, address: h.checkoutAddr, abi: invoiceCheckoutAbi, functionName: "payWithAuthorization", args: [h.id, address, inv.amount, validAfter, validBefore, vNum, r, s], chainId: net.chain.id });
    return writeContract(config, request);
  }
  async function act(fnName: "settleInvoice" | "refundInvoice") {
    if (!address || !h.cfg.invoicePayments || !h.id) throw new Error("Connect wallet first.");
    const { request } = await simulateContract(config, { account: address, address: h.cfg.invoicePayments, abi: invoicePaymentsAbi, functionName: fnName, args: [h.id], chainId: net.chain.id });
    return writeContract(config, request);
  }

  return (
    <main className="shell" style={{ maxWidth: 860 }}>
      <div><p className="eyebrow">Invoice · read from {net.chain.name}</p><h1>Invoice {invoiceId.slice(0, 10)}…{invoiceId.slice(-6)}</h1></div>
      {!h.cfg.invoicePayments ? <div className="notice warn"><strong>Contract not configured</strong><span>InvoicePayments is not set for {net.chain.name} yet (NEXT_PUBLIC_INVOICE_* empty — deployment pending).</span></div>
      : h.isLoading ? <p className="empty">Reading invoice from chain…</p>
      : h.isError || !inv ? <div className="notice warn"><strong>Can&apos;t read this invoice</strong><span>It may not exist on {net.chain.name}, or the RPC is busy. <button type="button" className="btn small" onClick={h.refetch}>Try again</button></span></div>
      : <>
        <section className="card stack">
          <div className="check-top" style={{ alignItems: "center" }}><span className={`status-pill ${statusPillClass(h.display)}`}>{h.display}</span><span className="fine">Deadline: {new Date(Number(inv.deadline) * 1000).toLocaleString()}</span></div>
          <div className="receipt-amount">{h.amountText} <small style={{ fontSize: "0.4em", color: "var(--text-muted)" }}>tUSD8</small></div>
          {inv.memo && <p style={{ fontSize: 17 }}>{inv.memo}</p>}
          <dl className="kv">
            <dt>Invoice ID</dt><dd>{invoiceId}</dd><dt>Creator</dt><dd>{inv.creator}</dd><dt>Designated payer</dt><dd>{inv.payer}</dd><dt>Recipient</dt><dd>{inv.recipient}</dd>
            <dt>Amount (raw)</dt><dd>{inv.amount.toString()} · {formatUnits(inv.amount, 6)} tUSD8</dd><dt>Stored status</dt><dd>{inv.status} (0=Unpaid, 1=Paid, 2=Refunded)</dd>
            <dt>InvoicePayments</dt><dd>{h.cfg.invoicePayments}</dd><dt>Checkout</dt><dd>{h.checkoutAddr ?? "—"}</dd><dt>Token</dt><dd>{h.cfg.tusd8}</dd><dt>Chain</dt><dd>{net.chain.name} · {net.chain.id}</dd>
          </dl>
        </section>
        <section className="card stack"><h2>On-chain payment (Checkout.paymentOf)</h2>
          {!h.hasPayment ? <p style={{ color: "var(--text-muted)" }}>No payment recorded yet for this invoice.</p> : <>
            <dl className="kv"><dt>Paid by</dt><dd>{h.payment!.payer}</dd><dt>Paid at</dt><dd>{new Date(Number(h.payment!.paidAt) * 1000).toLocaleString()} (unix {h.payment!.paidAt.toString()})</dd><dt>Paid amount</dt><dd>{formatUnits(h.payment!.amount, 6)} tUSD8</dd><dt>Matches invoice?</dt><dd>{h.paymentMatches ? "Yes — exact payer + exact amount" : "NO — payer or amount differs; do not settle, refund instead"}</dd></dl>
          </>}
        </section>
        {error && <div className="notice bad" role="alert"><strong>Action failed</strong><span>{error}</span></div>}
        {doneMsg && <div className="notice good" role="status"><strong>{doneMsg}</strong>{txHash && h.cfg.hasExplorer && <a href={txUrl(txHash)} target="_blank" rel="noreferrer">View transaction</a>}</div>}
        <section className="card stack"><h2>Actions</h2>
          {!isConnected ? <p className="fine">Connect a wallet to pay, settle or refund. Reading this page needs no wallet.</p>
          : !onChain ? <p className="fine">Switch your wallet to {net.chain.name} ({net.chain.id}) to act.</p> : <>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <button type="button" className="btn big" disabled={!canPay || !isPayer || Boolean(busy)} onClick={() => void run("Payment", pay)}>{busy === "Payment" ? "Check your wallet…" : `Pay ${h.amountText} tUSD8 (sign EIP-3009)`}</button>
              <button type="button" className="btn big secondary" disabled={!canSettle || Boolean(busy)} onClick={() => void run("Settlement", () => act("settleInvoice"))}>{busy === "Settlement" ? "Working…" : "Settle to recipient"}</button>
              <button type="button" className="btn big ghost" disabled={!canRefund || Boolean(busy)} onClick={() => void run("Refund", () => act("refundInvoice"))}>{busy === "Refund" ? "Working…" : "Refund payer"}</button>
            </div>
            <p className="fine">{!isPayer && canPay ? "Only the designated payer can pay this invoice — connect with that address. " : ""}Pay = one EIP-3009 signature + one payWithAuthorization transaction from the payer (signature valid 10 minutes, bound to this invoice via authorizationNonce). Settle is enabled only when the on-chain payment matches payer + amount exactly. Refund is enabled when a payment exists but does not match.</p>
          </>}
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}><Link href={`/receipts/invoice/${invoiceId}`}>Public receipt →</Link><Link href="/invoices/new">Create invoice</Link><Link href="/invoices">All invoices</Link></div>
        </section>
      </>}
      <p className="fine">Aevum Invoice Payments by erintipiter · Status is read live from InvoicePayments.displayStatus() and Checkout.paymentOf() on Aevum — never from a database.</p>
    </main>
  );
}
