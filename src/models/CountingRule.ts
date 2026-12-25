import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

/**
 * The user's answer to "should money like this count?", remembered for later
 * entries. See lib/counting/rules.ts.
 */
export interface ICountingRule extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  type: "expense" | "income";
  key: string;
  senderOrg?: string | null;
  count: boolean;
  /** Name shown in Settings. */
  label: string;
  createdAt: Date;
  updatedAt: Date;
}

const CountingRuleSchema = new Schema<ICountingRule>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["expense", "income"], required: true },
    key: { type: String, required: true },
    senderOrg: { type: String, default: null },
    count: { type: Boolean, required: true },
    label: { type: String, required: true },
  },
  { timestamps: true, collection: "counting_rules" }
);

CountingRuleSchema.index({ user: 1, type: 1, key: 1 }, { unique: true });

export const CountingRule: Model<ICountingRule> =
  mongoose.models.CountingRule || mongoose.model<ICountingRule>("CountingRule", CountingRuleSchema);

export default CountingRule;
