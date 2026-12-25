import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { ServiceWorkerRegistrar } from "@/components/pwa/ServiceWorkerRegistrar";

export const metadata: Metadata = {
  title: {
    default: "TrackFlow",
    template: "%s | TrackFlow",
  },
  description:
    "TrackFlow — AI-powered expense tracker with NLP entry, receipt OCR, subscription detection, and RAG chat.",
  manifest: "/manifest.json",
  applicationName: "TrackFlow",
  appleWebApp: {
    capable: true,
    title: "TrackFlow",
    statusBarStyle: "default",
  },
  // Favicon is resolved automatically from src/app/icon.svg (Next.js file convention).
};

export const viewport: Viewport = {
  // Keep in sync with Tailwind's overridden slate-950 (#0b1220) and the
  // --background HSL value in globals.css so the phone status bar matches
  // the app chrome edge-to-edge.
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b1220" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
};

// Injected into <head> so the theme class is set BEFORE React hydration,
// preventing the classic "flash of wrong theme" on first paint.
// Follows the device setting unless the user explicitly chose light or dark.
const themeInitScript = `
(function () {
  try {
    var stored = localStorage.getItem('trackflow-theme');
    var theme = stored === 'light' || stored === 'dark'
      ? stored
      : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.style.colorScheme = theme;
  } catch (e) {
    document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = 'dark';
  }
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className="dark"
      style={{ colorScheme: "dark" }}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body
        className="min-h-dvh bg-white text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-200"
        suppressHydrationWarning
      >
        <ThemeProvider>{children}</ThemeProvider>
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
