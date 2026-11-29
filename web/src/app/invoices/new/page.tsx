"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { decodeEventLog, isAddress, parseUnits, type Hash, type Hex } from "viem";
import { useAccount, useConfig } from "wagmi";
import { simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useNetwork } from "@/lib/network";
import { explain } from "@/lib/errors";
import { invoiceConfig, invoicePaymentsAbi, rememberInvoice } from "@/lib/config";

const inputStyle: React.CSSProperties = { width: "100%" };
const labelStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 6, fontWeight: 600, fontSize: 14 };

export default function NewInvoicePage() {
  const { net } = useNetwork(); const cfg = invoiceConfig(net); const config = useConfig(); const router = useRouter();
  const { address, isConnected, chainId } = useAccount(); const onChain = isConnected && chainId === net.chain.id;
  const [payer, setPayer] = useState(""); const [recipient, setRecipient] = useState(""); const [amount, setAmount] = useState("");
  const [deadline, setDeadline] = useState(""); const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: Hex; hash: Hash } | null>(null);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    if (!cfg.invoicePayments) return setError("InvoicePayments is not configured for this network yet (NEXT_PUBLIC_INVOICE_* is empty — deployment pending).");
    if (!isAddress(payer.trim())) return setError("Payer address is not a valid address.");
    if (!isAddress(recipient.trim())) return setError("Recipient address is not a valid address.");
    let amt: bigint; try { amt = parseUnits(amount.trim(), cfg.tusd8Decimals); } catch { return setError("Amount is not a valid number."); }
    if (amt <= 0n) return setError("Amount must be more than zero.");
    const dl = deadline ? Math.floor(new Date(deadline).getTime() / 1000) : 0;
    if (!dl || dl <= Math.floor(Date.now() / 1000)) return setError("Deadline must be in the future.");
    if (!address) return setError("Connect your wallet first.");
    setBusy(true);
    try {
      const args = [payer.trim() as Hex, recipient.trim() as Hex, amt, BigInt(dl), memo.trim()] as const;
      const { request } = await simulateContract(config, { account: address, address: cfg.invoicePayments, abi: invoicePaymentsAbi, functionName: "createInvoice", args, chainId: net.chain.id });
      const hash = await writeContract(config, request);
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
      if (receipt.status !== "success") throw new Error("Transaction reverted on chain.");
      let id: Hex | null = null;
      for (const log of receipt.logs) { try { const d = decodeEventLog({ abi: invoicePaymentsAbi, data: log.data, topics: log.topics }); if (d.eventName === "InvoiceCreated") { id = (d.args as unknown as { invoiceId: Hex }).invoiceId; break; } } catch { /* not our event */ } }
      if (!id) throw new Error("InvoiceCreated event not found in the receipt — check the transaction on the explorer.");
      rememberInvoice(id); setCreated({ id, hash });
    } catch (err) { setError(explain(err)); } finally { setBusy(false); }
  }

  return (
    <main className="shell" style={{ maxWidth: 820 }}>
      <div><p className="eyebrow">Aevum Invoice Payments · New</p><h1>Create an invoice</h1>
      <p className="lede">Create an on-chain invoice in tUSD8 on {net.chain.name} (chain {net.chain.id}). The designated payer pays gaslessly with an EIP-3009 signature; funds settle to the recipient only when the payment matches exactly.</p></div>
      {!cfg.invoicePayments && <div className="notice warn" role="status"><strong>Contract not deployed yet on this network</strong><span>Set <code>NEXT_PUBLIC_INVOICE_{net.key.toUpperCase()}</code> in <code>web/.env.local</code> after deployment. The form below is ready and validated.</span></div>}
      {created ? (
        <section className="card stack"><span className="status-pill good">Invoice created</span>
          <dl className="kv"><dt>Invoice ID</dt><dd>{created.id}</dd><dt>Transaction</dt><dd>{created.hash}</dd></dl>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}><Link className="btn" href={`/invoices/${created.id}`}>Open invoice</Link><Link className="btn secondary" href={`/receipts/invoice/${created.id}`}>Public receipt</Link><button type="button" className="btn ghost" onClick={() => { setCreated(null); }}>Create another</button></div>
        </section>
      ) : (
        <form className="card stack" onSubmit={onCreate}>
          <label style={labelStyle}>Designated payer address<input className="field" style={inputStyle} placeholder="0x… (who must pay)" value={payer} onChange={(e) => setPayer(e.target.value)} required /></label>
          <label style={labelStyle}>Recipient address<input className="field" style={inputStyle} placeholder="0x… (who receives on settle)" value={recipient} onChange={(e) => setRecipient(e.target.value)} required /></label>
          <div className="row" style={{ gap: 16 }}>
            <label style={{ ...labelStyle, flex: "1 1 200px" }}>Amount (tUSD8)<input className="field" style={inputStyle} placeholder="25.00" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
            <label style={{ ...labelStyle, flex: "1 1 200px" }}>Deadline<input className="field" style={inputStyle} type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} required /></label>
          </div>
          <label style={labelStyle}>Memo<input className="field" style={inputStyle} placeholder="e.g. Design work — November" value={memo} onChange={(e) => setMemo(e.target.value)} /></label>
          <dl className="kv" style={{ fontSize: 13 }}><dt>Creator</dt><dd>{address ?? "connect wallet"}</dd><dt>InvoicePayments</dt><dd>{cfg.invoicePayments ?? "not configured yet"}</dd><dt>Token</dt><dd>{cfg.tusd8} · {cfg.tusd8Decimals} decimals</dd><dt>Network</dt><dd>{net.chain.name} · {net.chain.id} · {cfg.rpc}</dd></dl>
          {error && <div className="notice bad" role="alert"><strong>Could not create invoice</strong><span>{error}</span></div>}
          <button type="submit" className="btn big block" disabled={busy || !onChain}>{busy ? "Check your wallet…" : !isConnected ? "Connect a wallet to create" : !onChain ? "Switch network to create" : "Create invoice on-chain"}</button>
          <p className="fine">Safety: only the designated payer&apos;s exact-amount payment can settle this invoice. A wrong or late payment can be refunded to the payer — funds never go to the wrong recipient. Created by erintipiter · Aevum Invoice Payments.</p>
        </form>
      )}
      <p className="fine">Tip: share the invoice link with the payer. Anyone can verify status on the public receipt page — no wallet needed.</p>
    </main>
  );
}
