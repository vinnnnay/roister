import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "roister. — Lead Qualification & Data Cleaning",
  description:
    "Scalable ICP-driven lead qualification, email verification, and name cleaning pipeline.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f7f8fa] text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
