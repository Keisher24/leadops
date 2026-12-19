import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import { cn } from "@/lib/utils";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "LeadOps", template: "%s · LeadOps" },
  description: "Lead qualification and appointment-setting workspace (portfolio demo with synthetic data).",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={cn("font-sans antialiased", GeistSans.variable, GeistMono.variable)}>
      <body className="min-h-dvh bg-background text-foreground">{children}</body>
    </html>
  );
}
