"use client";
import { addressUrl } from "@aevum-kit/aevum";
import Link from "next/link";
import { useParams } from "next/navigation";
import { formatUnits } from "viem";
import { useInvoice } from "@/components/useInvoice";
import { statusPillClass } from "@/lib/config";

/** Public receipt for one invoice — read-only, no wallet needed. This is the page judges screenshot. */
export default function InvoiceReceiptPage() {
  const params = useParams<{ invoiceId: string }>(); const invoiceId = params.invoiceId; const h = useInvoice(invoiceId); const inv = h.invoice;
  if (!h.valid) return <main className="shell" style={{ maxWidth: 760 }}><h1>Receipt not found</h1><p className="lede">That invoice id isn&apos;t valid (0x + 64 hex characters).</p></main>;
  return (
    <main className="shell" style={{ maxWidth: 760 }}>
      <div><p className="eyebrow">Public receipt · Aevum Invoice Payments · {h.net.chain.name} (chain {h.net.chain.id})</p><h1>Invoice receipt</h1><p className="lede">Verified live from the chain. No wallet, no account, no trust required.</p></div>
      {!h.cfg.invoicePayments ? <div className="notice warn"><strong>Contract not configured yet</strong><span>InvoicePayments deployment for this network is pending.</span></div>
      : h.isLoading ? <p className="empty">Reading from chain…</p>
      : !inv ? <div className="notice warn"><strong>Invoice not found on-chain</strong><span>Check the network (header switcher) and the invoice id.</span></div>
      : <section className="card stack">
          <div className="check-top" style={{ alignItems: "center" }}><span className={`status-pill ${statusPillClass(h.display)}`}>{h.display}</span><span className="fine">{h.hasPayment && h.payment ? `Paid ${new Date(Number(h.payment.paidAt) * 1000).toLocaleString()}` : `Deadline ${new Date(Number(inv.deadline) * 1000).toLocaleString()}`}</span></div>
          <div className="receipt-amount">{h.amountText} <small style={{ fontSize: "0.4em", color: "var(--text-muted)" }}>tUSD8</small></div>
          {inv.memo && <p style={{ fontSize: 17 }}>{inv.memo}</p>}
          <dl className="kv">
            <dt>Invoice ID</dt><dd>{invoiceId}</dd><dt>Creator</dt><dd>{inv.creator}</dd><dt>Designated payer</dt><dd>{inv.payer}</dd><dt>Recipient</dt><dd>{inv.recipient}</dd>
            <dt>Deadline</dt><dd>{new Date(Number(inv.deadline) * 1000).toLocaleString()}</dd>
            <dt>Payment proof</dt><dd>{h.hasPayment ? `Paid by ${h.payment!.payer} · ${formatUnits(h.payment!.amount, 6)} tUSD8 · ${new Date(Number(h.payment!.paidAt) * 1000).toLocaleString()} · matches invoice: ${h.paymentMatches ? "yes (exact payer + amount)" : "NO"}` : "No payment recorded yet (Checkout.paymentOf)"}</dd>
            <dt>InvoicePayments</dt><dd>{h.cfg.hasExplorer ? <a href={addressUrl(h.cfg.invoicePayments!)} target="_blank" rel="noreferrer">{h.cfg.invoicePayments}</a> : h.cfg.invoicePayments}</dd>
            <dt>Checkout</dt><dd>{h.checkoutAddr ?? "—"}</dd><dt>Token</dt><dd>{h.cfg.tusd8} · tUSD8 · 6 decimals</dd>
          </dl>
          <p className="fine">Source of truth: InvoicePayments.getInvoice() + displayStatus() and Checkout.paymentOf() read directly from Aevum at view time.</p>
        </section>}
      <p className="fine">Aevum Invoice Payments by erintipiter · <Link href={`/invoices/${invoiceId}`}>Invoice details &amp; actions</Link> · <Link href="/invoices/new">Create an invoice</Link></p>
    </main>
  );
}
