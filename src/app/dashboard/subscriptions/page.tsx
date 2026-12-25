import { requireUser } from "@/lib/auth/session";
import { getSubscriptions } from "@/lib/subscriptions/queries";
import { detectSubscriptions } from "@/lib/subscriptions/detect";
import { SubscriptionsView } from "@/components/subscriptions/SubscriptionsView";

export const metadata = { title: "Subscriptions" };
export const dynamic = "force-dynamic";

export default async function SubscriptionsPage() {
  const user = await requireUser();
  // Detection is deterministic and cheap; running it here keeps the list in
  // step with manual entries without needing a background job.
  await detectSubscriptions(user.appUserId, user.baseCurrency).catch((err) =>
    console.error("[subscriptions] detection failed", err)
  );
  const summary = await getSubscriptions(user.appUserId);
  return <SubscriptionsView summary={summary} baseCurrency={user.baseCurrency} />;
}
