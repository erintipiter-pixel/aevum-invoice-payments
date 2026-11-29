import { TUSD8_ADDRESS, TUSD8_DECIMALS } from "@aevum-kit/aevum";
import type { Abi, Address } from "viem";
import type { Network } from "./env";
import invoicePaymentsJson from "./abi/InvoicePayments.json";
import checkoutJson from "./abi/Checkout.json";

/**
 * SINGLE SOURCE OF TRUTH for contract / network configuration (Aevum Invoice Payments).
 *
 * Addresses come from env (see web/.env.example):
 *   NEXT_PUBLIC_INVOICE_AEVUM   InvoicePayments on Aevum testnet (chain 44005, RPC https://rpc-test.qday.info)
 *   NEXT_PUBLIC_INVOICE_FORK    InvoicePayments on local fork   (chain 440050, RPC http://127.0.0.1:8555)
 *   NEXT_PUBLIC_INVOICE_LOCAL   InvoicePayments on local anvil  (chain 31337)
 *   NEXT_PUBLIC_CHECKOUT_*      Optional explicit Checkout override per network.
 *
 * PLACEHOLDER: until the contract builder deploys, NEXT_PUBLIC_INVOICE_* are empty
 * and the UI shows a clear "not deployed yet" notice instead of failing silently.
 * The Checkout address is normally DISCOVERED on-chain via InvoicePayments.checkout()
 * (InvoicePayments deploys its own Checkout, merchant = InvoicePayments), so only the
 * InvoicePayments address has to be configured. NEXT_PUBLIC_CHECKOUT_* is only a fallback.
 */
export const TUSD8: Address = TUSD8_ADDRESS;
export const TUSD8_DEC = TUSD8_DECIMALS; // 6
export const TOKEN_NAME = "tUSD8";
export const TOKEN_EIP712 = { name: "tUSD8", version: "2" } as const;

export const AEVUM_TESTNET = { chainId: 44005, rpc: "https://rpc-test.qday.info", explorer: "https://explorer-test.qday.info" } as const;
export const AEVUM_FORK = { chainId: 440050, rpc: "http://127.0.0.1:8555", explorer: "" } as const;

// ABIs live in ONE place: src/lib/abi/*.json (hand-written from the fixed interface;
// the coordinator swaps in the final compiled ABIs without changing call sites).
export const invoicePaymentsAbi = invoicePaymentsJson as unknown as Abi;
export const invoiceCheckoutAbi = checkoutJson as unknown as Abi;

export interface InvoiceNetworkConfig {
  chainId: number;
  rpc: string;
  explorer: string;
  hasExplorer: boolean;
  invoicePayments?: Address;
  /** Explicit Checkout from env, if set. Prefer the on-chain checkout() discovery. */
  checkoutOverride?: Address;
  tusd8: Address;
  tusd8Decimals: number;
}

export function invoiceConfig(net: Network): InvoiceNetworkConfig {
  return {
    chainId: net.chain.id,
    rpc: net.chain.rpcUrls.default.http[0] ?? "",
    explorer: net.hasExplorer ? AEVUM_TESTNET.explorer : "",
    hasExplorer: net.hasExplorer,
    invoicePayments: net.invoicePayments,
    checkoutOverride: net.checkout,
    tusd8: TUSD8,
    tusd8Decimals: TUSD8_DEC,
  };
}

/** Stored invoice statuses (getInvoice().status) */
export const INVOICE_STATUS = ["Unpaid", "Paid", "Refunded"] as const;
/** Public/display statuses (displayStatus()) — adds Expired (derived from deadline). */
export const DISPLAY_STATUS = ["Unpaid", "Paid", "Expired", "Refunded"] as const;
export type DisplayStatus = (typeof DISPLAY_STATUS)[number];

export function displayStatusLabel(v: number | bigint | undefined): DisplayStatus {
  const n = v === undefined ? 0 : Number(v);
  return DISPLAY_STATUS[n] ?? "Unpaid";
}
export function statusPillClass(s: DisplayStatus): string {
  return s === "Paid" ? "good" : s === "Refunded" ? "warn" : s === "Expired" ? "warn" : "warn";
}

/** Local (browser-only) index of invoices created/opened on this device, for the list page. */
const RECENT_KEY = "aevum-invoices:recent";
export function rememberInvoice(id: string) {
  try {
    const list: string[] = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!list.includes(id.toLowerCase())) localStorage.setItem(RECENT_KEY, JSON.stringify([id.toLowerCase(), ...list].slice(0, 50)));
  } catch { /* storage blocked: fine */ }
}
export function recentInvoices(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as string[]; } catch { return []; }
}
