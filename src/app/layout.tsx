import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { BackupSync } from "@/features/backup/BackupSync";
import { SwRegister } from "@/components/SwRegister";
import { AuthProvider } from "@/features/auth/AuthContext";
import { ThemeProvider } from "@/features/theme/ThemeProvider";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Noth — your trip, all in one place", template: "%s · Noth" },
  description: "Plan, compare true costs, book and travel offline. Fast Google sign-in, no recovery codes.",
  applicationName: "Noth",
  appleWebApp: { capable: true, title: "Noth", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f6f9fc",
  colorScheme: "light",
};

const THEME_INIT = `try{var t=localStorage.getItem("noth.theme");if(!t&&matchMedia("(prefers-color-scheme:dark)").matches)t="dark";document.documentElement.dataset.theme=t==="dark"?"dark":"light"}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
        <link rel="preconnect" href="https://upload.wikimedia.org" crossOrigin="" />
        <link rel="dns-prefetch" href="https://upload.wikimedia.org" />
      </head>
      <body>
        <ThemeProvider>
          <AuthProvider>
            {children}
            <BackupSync />
            <SwRegister />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
