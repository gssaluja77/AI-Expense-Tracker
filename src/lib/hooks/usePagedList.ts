"use client";

import { useState } from "react";
import { PAGE_SIZE, clampPage, pageCountFor } from "@/lib/utils/paging";

/** Page through a list that is already in the browser. Pair with `<Pager>`. */
export function usePagedList<T>(items: T[]) {
  const [wanted, setPage] = useState(1);
  const page = clampPage(wanted, items.length);
  return {
    visible: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    pager: { page, pageCount: pageCountFor(items.length), total: items.length, onPage: setPage },
  };
}
