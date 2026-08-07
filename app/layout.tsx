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
  // `apple-mobile-web-app-capable`, which is how an iPhone launches HomeOS
  // standalone from the home screen — the precondition for Web Push on iOS
  // (T063). The manifest at app/manifest.ts says the same thing for everyone
  // else; older Safari only reads the meta tag.
  appleWebApp: { capable: true, title: "HomeOS" },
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
