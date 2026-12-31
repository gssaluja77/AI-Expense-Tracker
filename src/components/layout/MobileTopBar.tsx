"use client";

import Link from "next/link";
import { TrackFlowLogo } from "@/components/brand/TrackFlowLogo";
import { AccountMenu, type AccountUser } from "@/components/layout/AccountMenu";
import { RefreshButton } from "@/components/layout/RefreshButton";
import { ThemeToggle } from "@/components/ThemeToggle";

export function MobileTopBar({ user }: { user: AccountUser }) {
  return (
    <header className="fixed inset-x-0 top-0 z-20 bg-white/95 pt-[max(0.75rem,env(safe-area-inset-top,0px))] backdrop-blur md:hidden dark:bg-slate-950/95">
      <div className="border-b border-slate-200 px-4 py-2 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <Link href="/dashboard" className="flex min-h-10 items-center gap-2">
            <TrackFlowLogo size={30} className="shrink-0" />
            <span className="text-base font-semibold tracking-tight">
              TrackFlow
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <RefreshButton />
            <ThemeToggle className="h-10 w-10" />
            <AccountMenu user={user} />
          </div>
        </div>
      </div>
    </header>
  );
}

