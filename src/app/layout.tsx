import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next, Bungee } from "next/font/google";
import "./globals.css";

const bungee = Bungee({ variable: "--font-bungee", weight: "400", subsets: ["latin"] });
const atkinson = Atkinson_Hyperlegible_Next({ variable: "--font-atkinson", subsets: ["latin"], adjustFontFallback: false });

export const metadata: Metadata = {
  title: "Mooziki: request a song from the DJ",
  description: "Scan the DJ's code, pick a song and see when it's up next. No app, no account.",
};

export const viewport: Viewport = { themeColor: "#2d0d34", viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${bungee.variable} ${atkinson.variable}`}>
      <body className="antialiased">{children}</body>
    </html>
  );
}
