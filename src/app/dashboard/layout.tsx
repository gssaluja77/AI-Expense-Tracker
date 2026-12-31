import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { TopNav } from "@/components/layout/TopNav";
import { DialogFocus } from "@/components/ui/DialogFocus";
import { BottomNav } from "@/components/layout/BottomNav";
import { MobileTopBar } from "@/components/layout/MobileTopBar";
import { PendingReviewBanner } from "@/components/inbox/PendingReviewBanner";
import { getInboxPulse, scheduleBackgroundSyncIfStale } from "@/lib/gmail/queries";

// Private pages: never in search results.
export const metadata = {
  title: { default: "Overview", template: "%s | TrackFlow" },
  robots: { index: false, follow: false },
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?callbackUrl=/dashboard");
  }

  // Keep Gmail imports fresh: if the last sync is >30 min old, sync after
  // this response is sent (doesn't slow the page down).
  const [pulse] = await Promise.all([
    getInboxPulse(user.appUserId).catch(() => ({ count: 0, syncing: false, version: "" })),
    scheduleBackgroundSyncIfStale(user.appUserId),
  ]);

  return (
    <div className="flex min-h-dvh flex-col">
      {/* First stop for keyboard users: past the menu, straight to the page. */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>
      <DialogFocus />
      <TopNav user={user} pendingReviews={pulse.count} />
      {/* Mobile: lock column to viewport so header + bottom nav stay put while only <main> scrolls. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col max-md:h-dvh max-md:max-h-dvh">
        <MobileTopBar user={user} />
        <main
          id="main"
          tabIndex={-1}
          className="min-h-0 flex-1 overflow-y-auto outline-none overscroll-y-contain px-4 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:overflow-visible md:px-8 md:pb-10 md:pt-8 max-md:pt-[calc(1rem+max(0.75rem,env(safe-area-inset-top,0px))+3.75rem+1px)]"
        >
          <PendingReviewBanner initial={pulse} />
          {children}
        </main>
        <BottomNav pendingReviews={pulse.count} />
      </div>
    </div>
  );
}
