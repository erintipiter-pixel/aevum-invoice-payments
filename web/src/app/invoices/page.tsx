"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { isHex } from "viem";
import { recentInvoices, rememberInvoice } from "@/lib/config";
import { short } from "@/lib/order";

export default function InvoicesPage() {
  const router = useRouter(); const [input, setInput] = useState(""); const [recent, setRecent] = useState<string[]>([]); const [err, setErr] = useState("");
  useEffect(() => setRecent(recentInvoices()), []);
  function open(e: React.FormEvent) { e.preventDefault(); const v = input.trim(); if (!(isHex(v) && v.length === 66)) return setErr("Invoice IDs are 32-byte hex (0x + 64 characters)."); rememberInvoice(v); router.push(`/invoices/${v}`); }
  return (
    <main className="shell" style={{ maxWidth: 820 }}>
      <div><p className="eyebrow">Aevum Invoice Payments</p><h1>Invoices</h1><p className="lede">Stablecoin invoices in tUSD8 on Aevum. Create one, share the link, and anyone can verify payment on-chain — no account, no trust required.</p></div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}><Link className="btn big" href="/invoices/new">+ Create invoice</Link></div>
      <section className="card stack"><h2>Open an invoice</h2>
        <form onSubmit={open} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><input className="field" style={{ flex: "1 1 320px" }} placeholder="Paste invoice ID (0x…)" value={input} onChange={(e) => setInput(e.target.value)} /><button className="btn" type="submit">Open</button></form>
        {err && <p className="fine" role="alert">{err}</p>}
        {recent.length > 0 && <><h3>Recent on this device</h3><div className="stack" style={{ gap: 8 }}>{recent.map((id) => <div key={id} style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}><span className="mono">{short(id, 18, 10)}</span><span style={{ display: "flex", gap: 14 }}><Link href={`/invoices/${id}`}>Details</Link><Link href={`/receipts/invoice/${id}`}>Receipt</Link></span></div>)}</div></>}
      </section>
      <section className="grid-2">
        <div className="card"><h2>How it works</h2><ul><li>Creator sets payer, recipient, exact amount, deadline and memo — stored on-chain.</li><li>Payer signs once (EIP-3009, gasless-style) — no approval, signature bound to this invoice only.</li><li>Settle releases funds to the recipient only if payer + amount match exactly.</li><li>Wrong or late payments are refundable to the payer.</li></ul></div>
        <div className="card info"><h2>Trust &amp; safety</h2><ul><li>Exact-amount, designated-payer checks enforced by the contract, not the UI.</li><li>Every status on this site is read live from Aevum — nothing is taken on trust.</li><li>Public receipt page works without a wallet, ready to share or screenshot.</li></ul></div>
      </section>
    </main>
  );
}
