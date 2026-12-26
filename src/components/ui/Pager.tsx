import Link from "next/link";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { cn } from "@/lib/utils/cn";

type PagerProps = {
  page: number;
  pageCount: number;
  total: number;
  className?: string;
} & (
  | { /** Page lives in the URL. */ hrefFor: (page: number) => string; onPage?: never }
  | { /** Page lives in component state. */ onPage: (page: number) => void; hrefFor?: never }
);

/** Shared pagination bar. Renders nothing when everything fits on one page. */
export function Pager({ page, pageCount, total, className, hrefFor, onPage }: PagerProps) {
  if (pageCount <= 1) return null;

  const step = (target: number, label: string, disabled: boolean, children: React.ReactNode) => {
    const base = "inline-flex items-center min-h-10 gap-1 rounded-lg border px-2.5 py-1.5 font-medium sm:min-h-0 sm:px-3 transition";
    const enabled =
      "border-slate-200 text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 dark:border-slate-700 dark:text-slate-200 dark:hover:border-brand-800 dark:hover:bg-brand-950/40 dark:hover:text-brand-200";
    if (disabled) {
      return (
        <span
          role="link"
          aria-label={label}
          aria-disabled="true"
          className={cn(base, "cursor-not-allowed border-slate-200 text-slate-400 dark:border-slate-800 dark:text-slate-600")}
        >
          {children}
        </span>
      );
    }
    return hrefFor ? (
      <Link href={hrefFor(target)} aria-label={label} className={cn(base, enabled)}>
        {children}
      </Link>
    ) : (
      <button type="button" onClick={() => onPage(target)} aria-label={label} className={cn(base, enabled)}>
        {children}
      </button>
    );
  };

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm sm:px-4 sm:py-3 dark:border-slate-800 dark:bg-slate-900",
        className
      )}
    >
      <p className="whitespace-nowrap text-slate-500 dark:text-slate-400" aria-live="polite">
        Page <span className="font-semibold text-slate-800 dark:text-slate-200">{page}</span> of{" "}
        <span className="font-semibold text-slate-800 dark:text-slate-200">{pageCount}</span>
        <span className="hidden sm:inline"> · {total.toLocaleString()} total</span>
      </p>
      <div className="flex items-center gap-1.5">
        {step(1, "First page", page <= 1, <ChevronsLeft className="h-4 w-4" />)}
        {step(
          page - 1,
          "Previous page",
          page <= 1,
          <>
            <ChevronLeft className="h-4 w-4" />
            <span className="hidden md:inline">Previous</span>
          </>
        )}
        {step(
          page + 1,
          "Next page",
          page >= pageCount,
          <>
            <span className="hidden md:inline">Next</span>
            <ChevronRight className="h-4 w-4" />
          </>
        )}
        {step(pageCount, "Last page", page >= pageCount, <ChevronsRight className="h-4 w-4" />)}
      </div>
    </nav>
  );
}
