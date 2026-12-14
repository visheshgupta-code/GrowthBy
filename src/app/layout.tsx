import type { Metadata } from "next";
import { brandName } from "@/brand";
import "./terminal.css";

export const metadata: Metadata = {
  title: brandName + " | India Valuation Workbench",
  description:
    "Point-in-time equity research and reverse discounted cash flow.",
};
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
