import "server-only";
import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { CountingRule } from "@/models/CountingRule";
import {
  planCounting,
  ruleTarget,
  type CountedType,
  type CountingInput,
  type CountingPlan,
  type CountingRuleLike,
} from "@/lib/counting/rules";

export interface CountingRuleItem {
  id: string;
  label: string;
  type: CountedType;
  count: boolean;
}

/** Most recent first, so a newer answer wins over an older one. */
export async function loadCountingRules(appUserId: string): Promise<CountingRuleLike[]> {
  await connectToDatabase();
  return CountingRule.find({ user: new Types.ObjectId(appUserId) })
    .sort({ updatedAt: -1 })
    .select("type key senderOrg count")
    .lean();
}

export async function planFor(appUserId: string, input: CountingInput): Promise<CountingPlan> {
  return planCounting(input, await loadCountingRules(appUserId));
}

/** Remember the answer for this kind of money. Null if there's no name to go by. */
export async function saveCountingRule(
  appUserId: string,
  source: { merchant?: string | null; from?: string | null; type: CountedType },
  count: boolean
): Promise<CountingRuleLike | null> {
  const target = ruleTarget(source);
  if (!target?.key) return null;
  await CountingRule.updateOne(
    { user: new Types.ObjectId(appUserId), type: source.type, key: target.key },
    { $set: { senderOrg: target.senderOrg, count, label: source.merchant!.trim().slice(0, 60) } },
    { upsert: true }
  );
  return { type: source.type, key: target.key, senderOrg: target.senderOrg, count };
}

export async function listCountingRules(appUserId: string): Promise<CountingRuleItem[]> {
  await connectToDatabase();
  const docs = await CountingRule.find({ user: new Types.ObjectId(appUserId) }).sort({ label: 1 }).lean();
  return docs.map((d) => ({ id: String(d._id), label: d.label, type: d.type, count: d.count }));
}
