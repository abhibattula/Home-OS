import type { Metadata } from "next";
import { Bricolage_Grotesque, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";

// Placeholder font wiring per the approved direction (Bricolage Grotesque
// display + Schibsted Grotesk body) — final typography lands with the
// /impeccable pass (M8).
const displayFont = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
});

const bodyFont = Schibsted_Grotesk({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "HomeOS",
  description: "One app for your home and rentals.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={cn("font-sans", displayFont.variable, bodyFont.variable)}
    >
      <body className="antialiased">{children}</body>
    </html>
  );
}
