import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import { installPromptScript } from "@/lib/pwa/install-script";
import { ServiceWorkerRegistrar } from "@/components/pwa/ServiceWorkerRegistrar";

export const metadata: Metadata = {
  title: {
    default: SITE_TITLE,
    template: "%s | TrackFlow",
  },
  description: SITE_DESCRIPTION,
  metadataBase: new URL(SITE_URL),
  // The preview card in WhatsApp, X, LinkedIn… Image: opengraph-image.png.
  openGraph: { type: "website", siteName: SITE_NAME, title: SITE_TITLE, description: SITE_DESCRIPTION, locale: "en_IN" },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  manifest: "/manifest.json",
  applicationName: "TrackFlow",
  appleWebApp: {
    capable: true,
    title: "TrackFlow",
    statusBarStyle: "default",
  },
  // Amounts and dates are not phone numbers.
  formatDetection: { telephone: false, date: false, address: false, email: false },
  // Icons come from favicon.ico, icon.svg and apple-icon.png in src/app. Do not
  // set `icons` here: it replaces those files instead of adding to them.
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

// Development only. `next dev` reuses file names for changed code, so a copy
// saved by an older service worker breaks the app ("reading 'call'"), and a
// normal reload gets the same copy again. This is part of the HTML, which is
// never cached, so it still runs then: drop the copies, update, reload once.
const devCacheRepairScript = `
(async function () {
  try {
    if (!('caches' in window) || !('serviceWorker' in navigator)) return;
    var removed = 0;
    for (var name of await caches.keys()) {
      var cache = await caches.open(name);
      for (var req of await cache.keys()) {
        if (new URL(req.url).pathname.startsWith('/_next/') && (await cache.delete(req))) removed++;
      }
    }
    if (!removed) return;
    var reg = await navigator.serviceWorker.getRegistration();
    if (reg) {
      await reg.update().catch(function () {});
      var next = reg.installing || reg.waiting;
      if (next) await new Promise(function (done) {
        next.addEventListener('statechange', function () { if (next.state === 'activated') done(); });
        setTimeout(done, 3000);
      });
    }
    var last = Number(sessionStorage.getItem('dev-cache-repair') || 0);
    if (Date.now() - last < 15000) return;
    sessionStorage.setItem('dev-cache-repair', String(Date.now()));
    location.reload();
  } catch (e) {}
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
        <script dangerouslySetInnerHTML={{ __html: installPromptScript }} />
        {process.env.NODE_ENV === "development" ? (
          <script dangerouslySetInnerHTML={{ __html: devCacheRepairScript }} />
        ) : null}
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
