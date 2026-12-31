"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, LogOut, Menu } from "lucide-react";
import { signOutAction } from "@/actions/auth";
import { usePendingReviews } from "@/components/layout/usePendingReviews";
import { NAV_ITEMS, isActiveNav } from "@/components/layout/nav-items";
import { ThemePicker } from "@/components/ThemeToggle";
import { BottomSheet, sheetItemClass } from "@/components/ui/BottomSheet";
import { cn } from "@/lib/utils/cn";

const TABS = NAV_ITEMS.filter((i) => i.tab);
const REST = NAV_ITEMS.filter((i) => !i.tab && !i.inAccountMenu);

/** Phone navigation: four main tabs, and "More" for the rest. Settings is under the profile picture. */
export function BottomNav({ pendingReviews }: { pendingReviews: number }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const closeMore = useCallback(() => setMoreOpen(false), []);
  const pending = usePendingReviews(pendingReviews);

  useEffect(() => setMoreOpen(false), [pathname]);

  const tabClass = (active: boolean) =>
    cn(
      "relative flex min-h-[3.5rem] w-full flex-col items-center justify-center gap-1 text-[11px] font-medium leading-none transition active:opacity-60",
      active ? "text-brand-600 dark:text-brand-300" : "text-slate-500 dark:text-slate-400"
    );

  return (
    <>
      <nav
        aria-label="Primary"
        className="safe-area-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur md:hidden dark:border-slate-800 dark:bg-slate-950/95"
      >
        <ul className="mx-auto grid max-w-screen-sm grid-cols-5">
          {TABS.map((item) => {
            const active = isActiveNav(item, pathname);
            const Icon = item.icon;
            const badge = item.href === "/dashboard/inbox" ? pending : 0;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  aria-label={badge ? `${item.label}, ${badge} to review` : undefined}
                  className={tabClass(active)}
                >
                  <span className="relative">
                    <Icon className="h-6 w-6" strokeWidth={active ? 2.25 : 1.75} />
                    {badge ? (
                      <span className="absolute -right-2.5 -top-1.5 flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold leading-none text-white">
                        {badge > 99 ? "99+" : badge}
                      </span>
                    ) : null}
                  </span>
                  {item.shortLabel ?? item.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              className={tabClass(REST.some((i) => isActiveNav(i, pathname)))}
            >
              <Menu className="h-6 w-6" strokeWidth={1.75} />
              More
            </button>
          </li>
        </ul>
      </nav>

      {moreOpen ? (
        <BottomSheet label="More" title={<h2 className="text-lg font-semibold">More</h2>} onClose={closeMore}>
          <ul className="border-t border-slate-100 dark:border-slate-800">
            {REST.map((item) => {
              const Icon = item.icon;
              const active = isActiveNav(item, pathname);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={closeMore}
                    aria-current={active ? "page" : undefined}
                    className={cn(sheetItemClass, active && "text-brand-600 dark:text-brand-300")}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className="flex-1">{item.label}</span>
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-slate-100 px-5 py-4 dark:border-slate-800">
            <ThemePicker />
          </div>
          <form action={signOutAction} className="border-t border-slate-100 dark:border-slate-800">
            <button type="submit" className={cn(sheetItemClass, "text-rose-600 dark:text-rose-400")}>
              <LogOut className="h-5 w-5 shrink-0" />
              Sign out
            </button>
          </form>
        </BottomSheet>
      ) : null}
    </>
  );
}
