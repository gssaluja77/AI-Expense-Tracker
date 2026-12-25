import "server-only";
import { cacheKey, invalidateByPattern, invalidateCache } from "@/lib/cache/redis";
import {
  DEFAULT_CURRENCY,
  isSupportedCurrency,
  type SupportedCurrencyCode,
} from "@/lib/constants/currencies";
import { convertAmount } from "@/lib/fx/rates";

/**
 * Shared persistence helpers for anything that writes transactions
 * (Server Actions, Gmail sync, cron jobs). Kept out of `"use server"`
 * files so they are never exposed as client-callable actions.
 */

export async function invalidateUserDashboardCaches(appUserId: string): Promise<void> {
  await Promise.all([
    invalidateCache(cacheKey.dashboard(appUserId)),
    invalidateByPattern(cacheKey.userScope(appUserId)),
  ]).catch(() => {
    /* non-fatal */
  });
}

/**
 * Resolve the base-currency amount + the FX rate captured for this
 * transaction. Falls back to 1:1 if either side is somehow unsupported,
 * so a save never fails purely because of currency metadata.
 */
export async function resolveBaseAmount(
  amount: number,
  currency: string,
  baseCurrency: string
): Promise<{ baseAmount: number; exchangeRate: number; baseCurrency: SupportedCurrencyCode }> {
  const safeBase: SupportedCurrencyCode = isSupportedCurrency(baseCurrency)
    ? baseCurrency
    : DEFAULT_CURRENCY;
  if (!isSupportedCurrency(currency) || currency === safeBase) {
    return { baseAmount: amount, exchangeRate: 1, baseCurrency: safeBase };
  }
  const { amount: converted, rate } = await convertAmount(amount, currency, safeBase);
  return { baseAmount: converted, exchangeRate: rate, baseCurrency: safeBase };
}
