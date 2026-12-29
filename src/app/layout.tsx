import type { Metadata, Viewport } from "next";
import { Geist_Mono, Urbanist } from "next/font/google";
import "./globals.css";

const urbanist = Urbanist({ variable: "--font-urbanist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Alumnx Assistant",
  description: "Ask about Alumnx AI Labs programs, or upload your resume to find matching jobs.",
};

export const viewport: Viewport = { themeColor: "#ece4dc", width: "device-width", initialScale: 1 };

const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${urbanist.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        {/* Sets the theme before first paint (no flash). Saved choice wins, else the OS setting. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="sand-bg h-full">{children}</body>
    </html>
  );
}
