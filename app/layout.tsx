import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { ThemeSync } from "@/components/marketing-theme";
import { FormValidation } from "@/components/form-validation";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Coliconstruct | Task Manager",
  description:
    "Plan your work, organize tasks, and follow your team's progress.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script id="theme-before-paint" dangerouslySetInnerHTML={{ __html: `(()=>{let theme="light";try{const saved=localStorage.getItem("coliconstruct-theme");theme=saved==="dark"||(saved==="system"&&matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light"}catch{}document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme})()` }} />
      </head>
      {/* Grammar extensions can add body attributes before React hydrates. */}
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <ThemeSync />
        <FormValidation />
        {children}
      </body>
    </html>
  );
}
