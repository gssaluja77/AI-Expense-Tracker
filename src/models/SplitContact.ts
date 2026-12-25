import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

/**
 * Extra details for a friend expenses are split with. Splits themselves only
 * store a name; this exists once the user adds a phone number for reminders.
 */
export interface ISplitContact extends Document {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  /** Same key as `Transaction.shared.splits.userId` ("contact:asha"). */
  key: string;
  /** Digits with country code, no "+". */
  phone: string;
  createdAt: Date;
  updatedAt: Date;
}

const SplitContactSchema = new Schema<ISplitContact>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    key: { type: String, required: true },
    phone: { type: String, required: true },
  },
  { timestamps: true, collection: "split_contacts" }
);

SplitContactSchema.index({ user: 1, key: 1 }, { unique: true });

export const SplitContact: Model<ISplitContact> =
  mongoose.models.SplitContact || mongoose.model<ISplitContact>("SplitContact", SplitContactSchema);

export default SplitContact;
