import { requireUser } from "@/lib/auth/session";
import { getContactPhones, getSplitsSummary } from "@/lib/splits/queries";
import { SplitsView } from "@/components/splits/SplitsView";

export const metadata = { title: "Splits" };
export const dynamic = "force-dynamic";

export default async function SplitsPage() {
  const user = await requireUser();
  const [summary, phones] = await Promise.all([
    getSplitsSummary(user.appUserId),
    getContactPhones(user.appUserId),
  ]);
  return <SplitsView summary={summary} baseCurrency={user.baseCurrency} phones={phones} upiId={user.upiId} />;
}
