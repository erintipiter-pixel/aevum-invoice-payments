import type { Metadata } from "next";
import { Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { Providers } from "./providers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const interTight = Inter_Tight({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-inter-tight", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Aevum Invoice Payments", template: "%s · Aevum Invoice Payments" },
  description: "On-chain stablecoin invoices in tUSD8 on QDay Aevum testnet — create, pay gaslessly with EIP-3009, settle or refund, verify publicly. By erintipiter, based on the Aevum Starter Kit (MIT, PQA Labs).",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${interTight.variable} ${jetbrains.variable}`}>
      <body>
        <Providers>
          <Header />
          {children}
          <footer className="shell" style={{ paddingTop: 24, paddingBottom: 32, borderTop: "1px solid var(--line)", color: "var(--text-faint)", fontSize: 13, display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
            <span>Aevum Invoice Payments — stablecoin invoices in tUSD8 on QDay Aevum testnet (44005).</span>
            <span>Built by erintipiter · Based on Aevum Starter Kit (MIT, PQA Labs)</span>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
