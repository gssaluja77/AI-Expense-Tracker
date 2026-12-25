/** Rows per page for every list in the dashboard. */
export const PAGE_SIZE = 10;

export function pageCountFor(total: number, pageSize = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** Keeps a page number valid, e.g. after the last item on a page is removed. */
export function clampPage(page: number, total: number, pageSize = PAGE_SIZE): number {
  return Math.min(Math.max(1, Math.floor(page) || 1), pageCountFor(total, pageSize));
}
