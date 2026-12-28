import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Geist } from "next/font/google";
import { environmentOf } from "@/lib/settings";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "COSIT: the CRM for your job search",
    template: "%s · COSIT",
  },
  description:
    "Manage staffing vendors, recruiters, end clients, submissions, interviews and offers in one place. Built for IT consultants.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page is made per request, because its scripts carry a one-time code (src/proxy.ts).
  await connection();
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-slate-50 text-slate-900">
        {environmentOf(process.env) === "test" ? (
          <p className="bg-amber-200 px-4 py-1 text-center text-xs font-medium text-amber-950">Test version. Do not enter real data.</p>
        ) : null}
        {children}
      </body>
    </html>
  );
}
