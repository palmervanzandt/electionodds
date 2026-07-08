import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ElectionOdds — 2026 House & Senate Dashboard",
  description: "2026 U.S. House & Senate prediction market odds powered by Kalshi",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-[#0d1117] text-white antialiased min-h-screen">{children}</body>
    </html>
  );
}
