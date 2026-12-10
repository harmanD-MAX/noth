import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { BackupSync } from "@/features/backup/BackupSync";
import { SwRegister } from "@/components/SwRegister";
import { AuthProvider } from "@/features/auth/AuthContext";
import { ThemeProvider } from "@/features/theme/ThemeProvider";
import { ClickSparkLayer, ImageGuard, SpotlightLayer } from "@/components/fx";

const sans = Geist({ variable: "--font-geist", subsets: ["latin"], display: "swap" });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });
const serif = Instrument_Serif({ variable: "--font-instrument", subsets: ["latin"], weight: "400", style: ["normal", "italic"], display: "swap" });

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
  themeColor: "#182032",
  colorScheme: "light dark",
};

const THEME_INIT = `try{var t=localStorage.getItem("noth.theme");document.documentElement.dataset.theme=t==="light"?"light":"dark";if(sessionStorage.getItem("noth.intro")==="1"||matchMedia("(prefers-reduced-motion:reduce)").matches)document.documentElement.dataset.intro="seen"}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${serif.variable}`} suppressHydrationWarning>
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
            <SpotlightLayer />
            <ClickSparkLayer />
            <ImageGuard />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
