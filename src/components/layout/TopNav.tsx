"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TrackFlowLogo } from "@/components/brand/TrackFlowLogo";
import { AccountMenu, type AccountUser } from "@/components/layout/AccountMenu";
import { NAV_ITEMS, isActiveNav } from "@/components/layout/nav-items";
import { usePendingReviews } from "@/components/layout/usePendingReviews";
import { ThemeToggle } from "@/components/ThemeToggle";
import { cn } from "@/lib/utils/cn";

const LINKS = NAV_ITEMS.filter((i) => !i.inAccountMenu);

/** Computer and tablet navigation. Its height (4rem) is used in ChatView. */
export function TopNav({ user, pendingReviews }: { user: AccountUser; pendingReviews: number }) {
  const pathname = usePathname();
  const pending = usePendingReviews(pendingReviews);

  return (
    <header className="sticky top-0 z-30 hidden h-16 border-b border-slate-200 bg-white/90 backdrop-blur md:block dark:border-slate-800 dark:bg-slate-950/90">
      {/* Equal outer columns keep the links in the middle of the page. */}
      <div className="mx-auto grid h-full max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 lg:px-8">
        <Link href="/dashboard" aria-label="TrackFlow, go to Overview" className="flex items-center gap-2 justify-self-start">
          <TrackFlowLogo size={34} className="shrink-0" />
          <span className="hidden text-lg font-semibold tracking-tight lg:inline">TrackFlow</span>
        </Link>

        <nav aria-label="Primary">
          <ul className="flex items-center gap-0.5 lg:gap-1">
            {LINKS.map((item) => {
              const active = isActiveNav(item, pathname);
              const badge = item.href === "/dashboard/inbox" ? pending : 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-2 text-[13px] font-medium transition lg:px-3.5 lg:text-sm",
                      active
                        ? "bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-100"
                    )}
                  >
                    {item.label}
                    {badge ? (
                      <span className="flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold leading-none text-slate-950">
                        {badge > 99 ? "99+" : badge}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex items-center gap-2 justify-self-end">
          <ThemeToggle />
          <AccountMenu user={user} />
        </div>
      </div>
    </header>
  );
}
